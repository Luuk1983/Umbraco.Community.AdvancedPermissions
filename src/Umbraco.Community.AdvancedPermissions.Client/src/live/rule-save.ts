import type {
  PermissionEntry,
  PermissionScope,
  PermissionState,
  SaveRule,
  SaveRuleConflict,
} from '../models/permission.models.js';
import { VIRTUAL_ROOT_NODE_KEY } from '../models/permission.models.js';
import type { PendingVerbEntries } from '../utils/compose-entries.js';
import { parseTargetKey, targetKey } from '../utils/rule-targets.js';
import type { CellEntry } from './conflict.js';
import { flattenReconciled } from './flatten-reconciled.js';
import { withoutVerbs } from './pending-changes.js';
import { reconcileNode } from './reconcile.js';
import { planSaveConflicts, type SaveConflictNode } from './save-conflicts.js';
import { expectedStampFor } from './stamp.js';

/*
 * What the Content Permissions Editor does with its rules around a save and a refresh. Everything goes per
 * target (see `rule-targets`): the general rule of a page and its rules for a document type each have their own
 * entries, stamp, unsaved changes and flags, and what happens to one never touches another.
 */

/** The local key the virtual root carries in an editor; the API knows it as {@link VIRTUAL_ROOT_NODE_KEY}. */
export const VIRTUAL_ROOT_LOCAL_KEY = 'virtual-root';

/** What is stored for one rule, or what an editor holds of it: the entries and the stamp they were read under. */
export interface StoredRule {
  /** The entries, with the ordinary permissions. */
  entries: PermissionEntry[];
  /** The stamp that describes exactly those entries. */
  stamp: string;
}

/** Unsaved changes: target → (permission → entries). No entries means that the permission is taken away. */
export type PendingRules = Map<string, Map<string, PendingVerbEntries>>;

/** Finds what an editor holds of a rule. */
type FindRule = (target: string) => StoredRule | null;

/**
 * The key the server knows a page by.
 * @param nodeKey The local key.
 * @returns The same key, but for the virtual root.
 */
export function apiKeyOf(nodeKey: string): string {
  return nodeKey === VIRTUAL_ROOT_LOCAL_KEY ? VIRTUAL_ROOT_NODE_KEY : nodeKey;
}

/**
 * The key an editor knows a page by; the inverse of {@link apiKeyOf}.
 * @param nodeKey The key as the server gives it.
 * @returns The local key.
 */
export function localKeyOf(nodeKey: string): string {
  return nodeKey === VIRTUAL_ROOT_NODE_KEY ? VIRTUAL_ROOT_LOCAL_KEY : nodeKey;
}

/**
 * Reduces the stored entries of one permission to the fields a comparison cares about.
 * @param entries The entries of the rule.
 * @param verb The permission.
 * @returns The cell's entries.
 */
export function cellOf(entries: ReadonlyArray<PermissionEntry>, verb: string): CellEntry[] {
  return entries
    .filter((e) => e.verb === verb)
    .map((e) => ({ state: e.state, scope: e.scope, isPriorityOverride: e.isPriorityOverride }));
}

/**
 * Reduces the entries of a rule to one cell per permission.
 * @param entries The entries.
 * @param verbs The permissions the editor shows.
 * @param extraVerbs Permissions to include beyond those, so that an unsaved one is never skipped.
 * @returns A cell for every permission, empty where nothing is stored.
 */
function cellsOf(
  entries: ReadonlyArray<PermissionEntry>,
  verbs: ReadonlyArray<string>,
  extraVerbs: Iterable<string> = [],
): Map<string, CellEntry[]> {
  return new Map([...new Set([...verbs, ...extraVerbs])].map((verb) => [verb, cellOf(entries, verb)]));
}

/**
 * The permissions of one rule that are flagged.
 * @param flags The flagged cells, `target|permission`.
 * @param target What the rule is about.
 * @returns The permissions.
 */
function flaggedVerbs(flags: ReadonlySet<string>, target: string): Set<string> {
  const prefix = `${target}|`;
  return new Set([...flags].filter((cell) => cell.startsWith(prefix)).map((cell) => cell.slice(prefix.length)));
}

/**
 * Builds the request of a save: for each rule with unsaved changes its complete new entry list.
 *
 * It starts from what is stored and puts the unsaved changes on top, because the server replaces the whole rule
 * and a request with only the changed permissions would remove the others.
 * @param pending The unsaved changes.
 * @param find Finds what the editor holds of a rule.
 * @param roleAlias The user group.
 * @returns One item per rule the editor can still find, each under its own stamp.
 */
export function buildSaveRules(
  pending: ReadonlyMap<string, ReadonlyMap<string, PendingVerbEntries>>,
  find: FindRule,
  roleAlias: string,
): SaveRule[] {
  const rules: SaveRule[] = [];

  for (const [target, changes] of pending) {
    const rule = find(target);
    if (!rule) continue;

    const byVerb = new Map<string, Array<{ verb: string; state: PermissionState; scope: PermissionScope; isPriorityOverride: boolean }>>();
    for (const { verb, state, scope, isPriorityOverride } of rule.entries) {
      byVerb.set(verb, [...(byVerb.get(verb) ?? []), { verb, state, scope, isPriorityOverride }]);
    }
    for (const [verb, entries] of changes) {
      byVerb.set(verb, entries.map(({ state, scope, isPriorityOverride }) => ({ verb, state, scope, isPriorityOverride })));
    }

    const { nodeKey, contentTypeKey } = parseTargetKey(target);
    rules.push({
      nodeKey: apiKeyOf(nodeKey),
      roleAlias,
      contentTypeKey,
      entries: [...byVerb.values()].flat(),
      // Empty only for a stamp the read could not supply because the response carried no ETag, so there is
      // genuinely nothing to compare against. A rule that isn't stored yet has the stamp of an empty set.
      expectedStamp: expectedStampFor(rule.stamp),
    });
  }

  return rules;
}

/** One permission of a refused rule that both the user and somebody else changed. */
export interface ContestedCell {
  /** What the rule is about. */
  target: string;
  /** The permission. */
  verb: string;
  /** What is stored now. */
  stored: PermissionEntry[];
  /** What the user wants. */
  mine: PendingVerbEntries;
}

/** What a refused save comes down to. */
export interface Refusal {
  /**
   * `retry` when nothing is contested and the save should go again, `dialog` when the user has to decide,
   * `stalled` when the refusal carried nothing new to retry with.
   */
  outcome: 'retry' | 'dialog' | 'stalled';
  /** What to update in the refused rules, whatever the outcome. */
  rules: Map<string, Partial<StoredRule>>;
  /** The unsaved changes, without the ones that only repeated what was loaded. */
  pending: PendingRules;
  /** The flagged cells, with the contested ones added. */
  flags: Set<string>;
  /**
   * What the server reported for each contested rule. "Overwrite anyway" saves again under exactly these
   * stamps, so that a write that lands after the question leads to a second question.
   */
  snapshots: Map<string, StoredRule>;
  /** What to ask about. */
  contested: ContestedCell[];
}

/** What {@link absorbRefusal} works from. */
export interface RefusalInput {
  /** The refused rules. */
  conflicts: ReadonlyArray<SaveRuleConflict>;
  /** Finds what the editor holds of a rule. */
  find: FindRule;
  /** The unsaved changes. */
  pending: PendingRules;
  /** The cells that are flagged already. */
  flags: ReadonlySet<string>;
  /** The permissions the editor shows. */
  verbs: ReadonlyArray<string>;
  /** The user group. */
  roleAlias: string;
}

/**
 * Decides what a refused save means. See `planSaveConflicts` for the rules.
 *
 * Every refused rule is compared permission by permission with the same `reconcileNode` a live event uses: the
 * loaded values are the baseline, the refusal's `currentEntries` are the server's. Only what both sides changed
 * is contested.
 *
 * The entries of every refused rule advance to the stored values for each permission that is not flagged, and
 * the stamp advances for a rule with nothing flagged. A flagged permission keeps its old baseline and its rule
 * the old stamp, so that a plain save of it is refused again. The others have to advance because a save
 * rebuilds the whole rule from its entries plus the unsaved changes.
 * @param input The refusal, and what the editor holds.
 * @returns What to do.
 */
export function absorbRefusal({ conflicts, find, pending, flags, verbs, roleAlias }: RefusalInput): Refusal {
  const inputs: SaveConflictNode[] = [];
  const conflictByTarget = new Map<string, SaveRuleConflict>();

  for (const conflict of conflicts) {
    const target = targetKey(localKeyOf(conflict.nodeKey), conflict.contentTypeKey ?? null);
    const rule = find(target);
    if (!rule) continue;

    const mine = pending.get(target);
    conflictByTarget.set(target, conflict);
    inputs.push({
      key: target,
      base: cellsOf(rule.entries, verbs, mine?.keys()),
      pending: mine,
      theirs: cellsOf(conflict.currentEntries, verbs, mine?.keys()),
      flagged: flaggedVerbs(flags, target),
      heldStamp: rule.stamp,
      currentStamp: conflict.currentStamp,
    });
  }

  const plan = planSaveConflicts(inputs);
  const result: Refusal = {
    outcome: plan.retry ? 'retry' : plan.stalled ? 'stalled' : 'dialog',
    rules: new Map(),
    pending,
    flags: new Set(flags),
    snapshots: new Map(),
    contested: [],
  };

  for (const planned of plan.nodes) {
    const { key: target } = planned;
    const conflict = conflictByTarget.get(target)!;
    result.rules.set(target, {
      entries: flattenReconciled(conflict.nodeKey, roleAlias, planned.nextBase, conflict.currentEntries),
      ...(planned.adoptedStamp !== undefined ? { stamp: planned.adoptedStamp } : {}),
    });
    if (planned.stalePendingVerbs.length > 0) {
      result.pending = withoutVerbs(result.pending, target, planned.stalePendingVerbs);
    }
    if (planned.conflictedVerbs.length === 0) continue;

    result.snapshots.set(target, { entries: conflict.currentEntries, stamp: planned.currentStamp });
    for (const verb of planned.conflictedVerbs) {
      result.flags.add(`${target}|${verb}`);
      const mine = result.pending.get(target)?.get(verb);
      if (mine) result.contested.push({ target, verb, stored: conflict.currentEntries.filter((e) => e.verb === verb), mine });
    }
  }

  return result;
}

/**
 * Takes the flags off rules, after the user confirmed to overwrite what is stored for them.
 * @param flags The flagged cells.
 * @param targets The rules.
 * @returns The flags of every other rule.
 */
export function clearFlagsOf(flags: ReadonlySet<string>, targets: Iterable<string>): Set<string> {
  const cleared = new Set(targets);
  return new Set([...flags].filter((cell) => !cleared.has(cell.split('|')[0]!)));
}

/** What {@link reconcileRule} compares. */
export interface ReconcileRuleInput {
  /** What the rule is about. */
  target: string;
  /** The entries the editor holds, from before this read. */
  held: ReadonlyArray<PermissionEntry>;
  /** What is stored now. */
  stored: StoredRule;
  /** The unsaved changes to this rule. */
  pending: ReadonlyMap<string, PendingVerbEntries> | undefined;
  /** The flagged cells of every rule. */
  flags: ReadonlySet<string>;
  /** The permissions the editor shows. */
  verbs: ReadonlyArray<string>;
  /** The user group. */
  roleAlias: string;
}

/** What a read means for one rule. */
export interface ReconciledRule {
  /**
   * What to hold from now on. Without a stamp when a permission is flagged: adopting the server's would let the
   * next save pass the concurrency check on a value nobody has agreed to overwrite.
   */
  update: Partial<StoredRule>;
  /** The permissions that are flagged now, the ones from before included. */
  conflictedVerbs: string[];
  /** The permissions whose unsaved entry only repeats what was loaded, and has to go. */
  stalePendingVerbs: string[];
}

/**
 * Compares one rule an editor holds with what is stored for it now, and takes over what is not in dispute.
 * @param input What to compare.
 * @returns What to do with it.
 */
export function reconcileRule({ target, held, stored, pending, flags, verbs, roleAlias }: ReconcileRuleInput): ReconciledRule {
  const result = reconcileNode({
    base: cellsOf(held, verbs),
    pending,
    theirs: cellsOf(stored.entries, verbs),
    conflicted: flaggedVerbs(flags, target),
  });
  // Rebuilt from the comparison: a flagged permission keeps the entries from before this read, which is what the
  // next one needs to compare with, and the others take the fresh ones.
  const entries = flattenReconciled(apiKeyOf(parseTargetKey(target).nodeKey), roleAlias, result.nextBase, stored.entries);
  return {
    update: result.adoptStamp ? { entries, stamp: stored.stamp } : { entries },
    conflictedVerbs: result.conflictedVerbs,
    stalePendingVerbs: result.stalePendingVerbs,
  };
}
