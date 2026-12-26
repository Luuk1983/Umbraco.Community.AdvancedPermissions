import type { PermissionScope, PermissionState } from '../models/permission.models.js';
import { composeEntries, type PendingVerbEntries } from './compose-entries.js';
import { decomposeEntries } from './decompose-entries.js';

/** Tri-state choice on one side of the scope dialog. */
export type TriState = 'inherit' | 'allow' | 'deny';

/** Everything a person can set in the scope dialog. */
export interface ScopeState {
  /** The choice for the node itself, or the only choice in a single-choice layout. */
  nodeState: TriState;
  /** The choice for the descendants. Only meaningful when `sameAsNode` is false. */
  descState: TriState;
  /** Whether the descendants follow the node. */
  sameAsNode: boolean;
  /** Whether the node side is a priority override. */
  nodeOverride: boolean;
  /** Whether the descendants side is a priority override. */
  descOverride: boolean;
}

/** Which sides of the dialog the cell has. */
export interface ScopeLayout {
  /** Whether the cell belongs to the default row, which has a single choice. */
  isVirtualRoot: boolean;
  /** Whether the node side can be set. */
  nodeApplicable: boolean;
  /** Whether the descendants side can be set. */
  descApplicable: boolean;
}

/**
 * Works out what the scope dialog shows for a set of stored entries.
 *
 * In a single-choice layout the one choice lives on the node side, whichever side it is stored for.
 * @param entries The cell's entries.
 * @param layout Which sides the cell has.
 * @returns The dialog state.
 */
export function scopeStateFromEntries(
  entries: ReadonlyArray<{ state: PermissionState; scope: PermissionScope; isPriorityOverride: boolean }>,
  { isVirtualRoot, nodeApplicable, descApplicable }: ScopeLayout,
): ScopeState {
  const single = (nodeState: TriState, nodeOverride: boolean): ScopeState => ({
    nodeState, descState: 'inherit', sameAsNode: true, nodeOverride, descOverride: false,
  });

  if (isVirtualRoot) {
    const first = entries[0];
    return single(first ? (first.state === 'Allow' ? 'allow' : 'deny') : 'inherit', first?.isPriorityOverride === true);
  }

  const d = decomposeEntries(entries);
  if (!nodeApplicable) return single(d.descState, d.descIsPriorityOverride);
  if (!descApplicable) return single(d.nodeState, d.nodeIsPriorityOverride);
  return {
    nodeState: d.nodeState,
    descState: d.descState,
    sameAsNode: d.sameAsNode,
    nodeOverride: d.nodeIsPriorityOverride,
    descOverride: d.descIsPriorityOverride,
  };
}

/**
 * The scope a single choice is stored with: the default row covers everything, an item without
 * anything below it only itself, and a choice that does not apply to the node only what is below it.
 * @param layout Which sides the cell has.
 * @returns The scope.
 */
function singleScope({ isVirtualRoot, descApplicable }: ScopeLayout): PermissionScope {
  if (isVirtualRoot) return 'ThisNodeAndDescendants';
  return descApplicable ? 'DescendantsOnly' : 'ThisNodeOnly';
}

/**
 * Whether a cell has one choice rather than one for the node and one for what is below it.
 * @param layout Which sides the cell has.
 * @returns `true` for a single choice.
 */
export function isSingleChoice({ isVirtualRoot, nodeApplicable, descApplicable }: ScopeLayout): boolean {
  return isVirtualRoot || !nodeApplicable || !descApplicable;
}

/**
 * Works out what to store for what a person chose; the inverse of {@link scopeStateFromEntries}.
 *
 * A priority override only means something on a side with a rule, so it is dropped on any other.
 * @param state The dialog state.
 * @param layout Which sides the cell has.
 * @returns The entries; empty for "inherit".
 */
export function entriesFromScopeState(state: ScopeState, layout: ScopeLayout): PendingVerbEntries {
  const { nodeState, descState, sameAsNode } = state;
  const nodeOverride = nodeState !== 'inherit' && state.nodeOverride;

  if (isSingleChoice(layout)) {
    if (nodeState === 'inherit') return [];
    return [{ state: nodeState === 'allow' ? 'Allow' : 'Deny', scope: singleScope(layout), isPriorityOverride: nodeOverride }];
  }

  const descOverride = !sameAsNode && descState !== 'inherit' && state.descOverride;
  return composeEntries(nodeState, descState, sameAsNode, nodeOverride, descOverride);
}
