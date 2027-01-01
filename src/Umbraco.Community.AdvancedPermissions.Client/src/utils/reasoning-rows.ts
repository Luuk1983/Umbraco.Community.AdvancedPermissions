import { DEFAULT_BEHAVIOUR_KEY, type DocTypePathEntry } from '../models/doc-type-permission.models.js';
import type { EffectivePermission, PermissionEntry, ReasoningStep } from '../models/permission.models.js';

/** The permission a create rule is stored under. */
const CREATE_VERB = 'Umb.Document.CreateOfType';

/** One line of the explanation: what one rule sets on a page. */
export interface ReasoningRoleEntries {
  /** The alias of the user group. */
  role: string;
  /** The entries of the rule. */
  entries: PermissionEntry[];
  /**
   * The document type the rule is limited to. Absent for a rule for every type. In the create menu it is the other
   * way around, as the server reports it: the fixed key for the default behaviour, and absent for a rule for a type.
   */
  contentTypeKey?: string;
}

/** What the lines are built from. */
export interface ReasoningInput {
  /** The general entries on the path to the page, of every user group. */
  general: ReadonlyArray<PermissionEntry>;
  /** The entries of rules for the page's own document type on that path. */
  forType: ReadonlyArray<PermissionEntry>;
  /** That document type, or null when the page has none. */
  contentTypeKey: string | null;
  /** The page that is explained. */
  targetKey: string;
  /** The user groups that have a say for the subject. */
  roles: ReadonlySet<string>;
}

/** The explanation of one permission on one page. */
export interface ReasoningRows {
  /** The lines per page on the path. */
  byNode: Map<string, ReasoningRoleEntries[]>;
  /**
   * Whether rules disagree, so that it is worth pointing out which one decided: rules on one page, or on any page
   * of the path when one of them is for one page type.
   */
  showStars: boolean;
}

/**
 * Whether an entry reaches the page, seen from where it is set.
 * @param entry The entry.
 * @param targetKey The page.
 * @returns `true` when it does.
 */
function reaches(entry: PermissionEntry, targetKey: string): boolean {
  return entry.nodeKey === targetKey ? entry.scope !== 'DescendantsOnly' : entry.scope !== 'ThisNodeOnly';
}

/**
 * Whether different rules on one page disagree. A single rule that says something else for the page than for what
 * is below it does not disagree with itself.
 * @param rows The lines of the page.
 * @returns `true` when one allows and another denies.
 */
function disagree(rows: ReadonlyArray<ReasoningRoleEntries>): boolean {
  const says = (state: 'Allow' | 'Deny'): boolean => rows.some((row) => row.entries.some((e) => e.state === state));
  return rows.length > 1 && says('Allow') && says('Deny');
}

/**
 * Groups entries in lines: per page on the path, one for every rule that reaches the page.
 * @param rules The entries with the key their lines get, in the order the lines of a page have.
 * @param targetKey The page that is explained.
 * @param roles The user groups that have a say.
 * @returns The lines per page.
 */
function linesPerPage(
  rules: ReadonlyArray<readonly [entries: ReadonlyArray<PermissionEntry>, typeKey: string | null]>,
  targetKey: string,
  roles: ReadonlySet<string>,
): Map<string, ReasoningRoleEntries[]> {
  const byNode = new Map<string, ReasoningRoleEntries[]>();
  for (const [entries, typeKey] of rules) {
    for (const entry of entries) {
      if (!roles.has(entry.roleAlias) || !reaches(entry, targetKey)) continue;

      const rows = byNode.get(entry.nodeKey) ?? [];
      byNode.set(entry.nodeKey, rows);
      const row = rows.find((r) => r.role === entry.roleAlias && (r.contentTypeKey ?? null) === typeKey);
      if (row) row.entries.push(entry);
      else rows.push({ role: entry.roleAlias, entries: [entry], ...(typeKey === null ? {} : { contentTypeKey: typeKey }) });
    }
  }
  return byNode;
}

/**
 * Works out the lines of the explanation: per page on the path, one for every rule that reaches the page. A user
 * group can have two rules on a page, a general one and one for the page's document type. The latter comes first,
 * because it goes first.
 * @param input What is known.
 * @returns The lines.
 */
export function buildReasoningRows({ general, forType, contentTypeKey, targetKey, roles }: ReasoningInput): ReasoningRows {
  const byNode = linesPerPage(
    [...(contentTypeKey === null ? [] : [[forType, contentTypeKey] as const]), [general, null]], targetKey, roles);

  const showStars = [...byNode.values()].some(disagree) || (hasTypeRule(byNode) && disagree([...byNode.values()].flat()));
  return { byNode, showStars };
}

/** What the lines about the create menu are built from. */
export interface CreateReasoningInput {
  /** The rules for the document type and the default behaviours on the path to the page, of every user group. */
  entries: ReadonlyArray<DocTypePathEntry>;
  /** The page that is explained. */
  targetKey: string;
  /** The user groups that have a say for the subject. */
  roles: ReadonlySet<string>;
}

/**
 * The same for whether a document type is in the create menu of a page. The rule for the type comes before the
 * default behaviour of the same user group, because it goes first.
 *
 * Which line decided is pointed out as soon as a rule for the type and a default behaviour disagree, wherever they
 * are. Without a default behaviour that is only needed for rules on one page.
 * @param input What is known.
 * @returns The lines.
 */
export function buildCreateReasoningRows({ entries, targetKey, roles }: CreateReasoningInput): ReasoningRows {
  const create = entries.filter((entry) => entry.verb === CREATE_VERB);
  const isDefault = (entry: DocTypePathEntry): boolean => entry.contentTypeKey.toLowerCase() === DEFAULT_BEHAVIOUR_KEY;
  const byNode = linesPerPage(
    [[create.filter((entry) => !isDefault(entry)), null], [create.filter(isDefault), DEFAULT_BEHAVIOUR_KEY]], targetKey, roles);

  const all = [...byNode.values()].flat();
  const hasBoth = new Set(all.map((row) => row.contentTypeKey)).size > 1;
  return { byNode, showStars: [...byNode.values()].some(disagree) || (hasBoth && disagree(all)) };
}

/**
 * Whether a rule for one page type is among the lines, so that the others have to be named as rules for all page
 * types. Not in the explanation of the create menu, where the default behaviour is the one that is named.
 * @param byNode The lines per page on the path.
 * @returns `true` when there is one.
 */
export function hasTypeRule(byNode: ReadonlyMap<string, ReadonlyArray<ReasoningRoleEntries>>): boolean {
  return [...byNode.values()].some((rows) =>
    rows.some((row) => row.contentTypeKey !== undefined && row.contentTypeKey !== DEFAULT_BEHAVIOUR_KEY));
}

/**
 * Whether a line is the rule that decided the result.
 * @param row The line.
 * @param nodeKey The page it is on.
 * @param step The deciding step, as the server reports it first.
 * @returns `true` when it is.
 */
export function isDeterminingRow(
  row: ReasoningRoleEntries,
  nodeKey: string,
  step: Pick<ReasoningStep, 'contributingRole' | 'sourceNodeKey' | 'contentTypeKey'> | undefined,
): boolean {
  return step !== undefined
    && step.contributingRole === row.role
    && step.sourceNodeKey === nodeKey
    && (step.contentTypeKey ?? null) === (row.contentTypeKey ?? null);
}

/**
 * The denies that would have won without the priority override, so the ones it made a difference for. The override
 * can only turn a Deny into an Allow. A Deny that would have given way to the rule for a page type anyway is not
 * among them.
 * @param effective The resolved permission.
 * @returns The denies. Empty when the override did not change the result.
 */
export function decisiveDenies(effective: EffectivePermission | null): ReasoningStep[] {
  if (!effective?.wasPriorityOverrideActive || !effective.isAllowed) return [];

  return (effective.suppressedReasoning ?? []).filter((denied) =>
    denied.state === 'Deny'
    && !(effective.gaveWayReasoning ?? []).some((step) =>
      step.contributingRole === denied.contributingRole
      && step.sourceNodeKey === denied.sourceNodeKey
      && (step.contentTypeKey ?? null) === (denied.contentTypeKey ?? null)));
}
