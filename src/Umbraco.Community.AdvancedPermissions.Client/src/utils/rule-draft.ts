import type { CellEntry } from '../live/conflict.js';
import { cellsEqual } from '../live/conflict.js';
import { acceptStored, canApply, keepMine, observeStored, openCell, type OpenCell } from '../live/open-cell.js';
import type { PendingVerbEntries } from './compose-entries.js';
import {
  entriesFromScopeState,
  isSingleChoice,
  scopeStateFromEntries,
  type ScopeLayout,
  type ScopeState,
  type TriState,
} from './scope-dialog-state.js';

/** What the sidebar is opened with for one permission. */
export interface DraftSeed {
  /** The permission. */
  verb: string;
  /** Which sides it has on this node. */
  layout: ScopeLayout;
  /** What the grid shows: the unsaved edit, or else what is stored. */
  current: ReadonlyArray<CellEntry>;
  /** What is stored. Undefined for a flagged cell, whose baseline is frozen and so is not what is stored now. */
  stored: ReadonlyArray<CellEntry> | undefined;
  /** Whether the grid holds an unsaved edit for it. */
  pending: boolean;
}

/** One permission in the sidebar. */
export interface DraftCell {
  /** Which sides it has. */
  layout: ScopeLayout;
  /** What is chosen now. */
  choice: ScopeState;
  /** Whether anything was chosen here since the sidebar opened. */
  touched: boolean;
  /** Whether the grid held an unsaved edit for it when the sidebar opened. */
  pending: boolean;
  /** Where it stands towards what is stored. */
  open: OpenCell;
}

/** Everything the sidebar holds, by permission. Immutable: every function here returns a new one. */
export type RuleDraft = ReadonlyMap<string, DraftCell>;

/** A permission that was changed in the sidebar. */
export interface RuleChange {
  /** The permission. */
  verb: string;
  /** The entries that were chosen; empty for no rule. */
  entries: PendingVerbEntries;
  /** What was last known to be stored, or undefined when that was not known. */
  stored: ReadonlyArray<CellEntry> | undefined;
}

/**
 * Starts a draft. A permission that applies neither to the node nor to what is below it is left out.
 * @param seeds The permissions of the node.
 * @returns The draft.
 */
export function createDraft(seeds: ReadonlyArray<DraftSeed>): RuleDraft {
  return new Map(
    seeds
      .filter(({ layout }) => layout.isVirtualRoot || layout.nodeApplicable || layout.descApplicable)
      .map(({ verb, layout, current, stored, pending }) => [
        verb,
        { layout, choice: scopeStateFromEntries(current, layout), touched: false, pending, open: openCell(stored) },
      ]),
  );
}

/**
 * Replaces one permission in a draft.
 * @param draft The draft.
 * @param verb The permission.
 * @param change Works out the new cell, or returns the same one when nothing changes.
 * @returns The new draft, or the same one.
 */
function update(draft: RuleDraft, verb: string, change: (cell: DraftCell) => DraftCell): RuleDraft {
  const cell = draft.get(verb);
  if (!cell) return draft;
  const next = change(cell);
  return next === cell ? draft : new Map(draft).set(verb, next);
}

/**
 * Takes over a choice, tidied up: no override without a rule. Whether what is below follows the node is a
 * choice of its own. Two sides that merely happen to be equal stay apart, or a later choice for the node
 * would silently change the other one too.
 * @param cell The cell.
 * @param choice The fields that change.
 * @returns The touched cell.
 */
function choose(cell: DraftCell, choice: Partial<ScopeState>): DraftCell {
  const next = { ...cell.choice, ...choice };
  if (next.nodeState === 'inherit') next.nodeOverride = false;
  if (isSingleChoice(cell.layout)) {
    next.descState = 'inherit';
    next.sameAsNode = true;
  }
  if (next.descState === 'inherit') next.descOverride = false;
  return { ...cell, choice: next, touched: true };
}

/**
 * Chooses for the node itself, or the only choice where there is one. What is below follows if it did.
 * @param draft The draft.
 * @param verb The permission.
 * @param state The choice.
 * @returns The new draft.
 */
export function chooseNode(draft: RuleDraft, verb: string, state: TriState): RuleDraft {
  return update(draft, verb, (cell) => {
    const nodeOverride = state !== 'inherit' && cell.choice.nodeOverride;
    return choose(cell, {
      nodeState: state,
      nodeOverride,
      ...(cell.choice.sameAsNode ? { descState: state, descOverride: nodeOverride } : {}),
    });
  });
}

/**
 * Chooses something of its own for what is below the node. A choice that so far followed the node starts without
 * a priority override; one that had its own keeps it when Allow becomes Deny, like the choice for the node.
 * @param draft The draft.
 * @param verb The permission.
 * @param state The choice.
 * @returns The new draft.
 */
export function chooseDesc(draft: RuleDraft, verb: string, state: TriState): RuleDraft {
  return update(draft, verb, (cell) =>
    choose(cell, {
      sameAsNode: false,
      descState: state,
      descOverride: !cell.choice.sameAsNode && state !== 'inherit' && cell.choice.descOverride,
    }));
}

/**
 * Lets what is below the node follow it again.
 * @param draft The draft.
 * @param verb The permission.
 * @returns The new draft, or the same one when it already did.
 */
export function followNode(draft: RuleDraft, verb: string): RuleDraft {
  return update(draft, verb, (cell) => {
    const { sameAsNode, nodeState, nodeOverride } = cell.choice;
    return sameAsNode ? cell : choose(cell, { sameAsNode: true, descState: nodeState, descOverride: nodeOverride });
  });
}

/**
 * Switches the priority override of the node, and of what is below it if that follows. Does nothing
 * without a choice to attach it to.
 * @param draft The draft.
 * @param verb The permission.
 * @returns The new draft.
 */
export function toggleNodeOverride(draft: RuleDraft, verb: string): RuleDraft {
  return update(draft, verb, (cell) => {
    if (cell.choice.nodeState === 'inherit') return cell;
    const nodeOverride = !cell.choice.nodeOverride;
    return choose(cell, { nodeOverride, ...(cell.choice.sameAsNode ? { descOverride: nodeOverride } : {}) });
  });
}

/**
 * Switches the priority override of what is below the node only. Does nothing without a choice to attach
 * it to.
 * @param draft The draft.
 * @param verb The permission.
 * @returns The new draft.
 */
export function toggleDescOverride(draft: RuleDraft, verb: string): RuleDraft {
  return update(draft, verb, (cell) =>
    (cell.choice.descState === 'inherit' ? cell : choose(cell, { sameAsNode: false, descOverride: !cell.choice.descOverride })));
}

/**
 * Whether nothing is chosen for a permission.
 * @param cell The cell.
 * @returns `true` when it has no rule.
 */
export function isUnset(cell: DraftCell): boolean {
  return entriesFromScopeState(cell.choice, cell.layout).length === 0;
}

/**
 * Takes every choice away.
 * @param draft The draft.
 * @returns The new draft.
 */
export function clearDraft(draft: RuleDraft): RuleDraft {
  return new Map(
    [...draft].map(([verb, cell]) => [
      verb,
      isUnset(cell) ? cell : choose(cell, { nodeState: 'inherit', descState: 'inherit', sameAsNode: true }),
    ]),
  );
}

/**
 * Takes in a fresh read of the node.
 *
 * A permission nobody did anything with here follows what is stored, like the grid does. One with a choice
 * of the user's own, made here or before, asks for a decision; see `observeStored`.
 * @param draft The draft.
 * @param stored What is stored now, by permission. A permission that is missing was not read.
 * @returns The new draft, or the same one when the read brought nothing new.
 */
export function observeDraft(draft: RuleDraft, stored: ReadonlyMap<string, ReadonlyArray<CellEntry>>): RuleDraft {
  let next = draft;
  for (const [verb, theirs] of stored) {
    next = update(next, verb, (cell) => {
      if (cell.touched || cell.pending) {
        const open = observeStored(cell.open, theirs);
        return open === cell.open ? cell : { ...cell, open };
      }
      if (cell.open.stored !== undefined && cellsEqual(cell.open.stored, theirs)) return cell;
      return { ...cell, choice: scopeStateFromEntries(theirs, cell.layout), open: openCell(theirs) };
    });
  }
  return next;
}

/**
 * Settles a change by somebody else by taking over what is stored. It can still be changed.
 * @param draft The draft.
 * @param verb The permission.
 * @returns The new draft.
 */
export function useStoredValue(draft: RuleDraft, verb: string): RuleDraft {
  return update(draft, verb, (cell) => ({
    ...cell,
    choice: scopeStateFromEntries(cell.open.stored ?? [], cell.layout),
    touched: true,
    open: acceptStored(cell.open),
  }));
}

/**
 * Settles a change by somebody else by keeping the user's own choice, knowing what it replaces.
 * @param draft The draft.
 * @param verb The permission.
 * @returns The new draft.
 */
export function keepOwnChoice(draft: RuleDraft, verb: string): RuleDraft {
  return update(draft, verb, (cell) => ({ ...cell, open: keepMine(cell.open) }));
}

/**
 * Whether the draft may be applied: not while a change by somebody else waits for a decision.
 * @param draft The draft.
 * @returns `true` when it may.
 */
export function canApplyDraft(draft: RuleDraft): boolean {
  return [...draft.values()].every((cell) => canApply(cell.open));
}

/**
 * Whether anything was chosen since the sidebar opened.
 * @param draft The draft.
 * @returns `true` when closing would lose something.
 */
export function isDraftTouched(draft: RuleDraft): boolean {
  return [...draft.values()].some((cell) => cell.touched);
}

/**
 * Whether no permission has a rule.
 * @param draft The draft.
 * @returns `true` when there is nothing to take away.
 */
export function isDraftEmpty(draft: RuleDraft): boolean {
  return [...draft.values()].every(isUnset);
}

/**
 * The permissions that were changed here. An unsaved edit that was only looked at is not among them.
 * @param draft The draft.
 * @returns The changes.
 */
export function draftChanges(draft: RuleDraft): RuleChange[] {
  return [...draft]
    .filter(([, cell]) => cell.touched)
    .map(([verb, cell]) => ({
      verb,
      entries: entriesFromScopeState(cell.choice, cell.layout),
      stored: cell.open.stored,
    }));
}
