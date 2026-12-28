import type { PermissionState, PermissionScope } from '../models/permission.models.js';
import { decomposeEntries } from './decompose-entries.js';
import { entriesFromScopeState, isSingleChoice, type ScopeLayout, type ScopeState } from './scope-dialog-state.js';

/**
 * Visual layout description for a permission cell.
 *
 * - `split=false` → render one uniform block with class `nodeClass`.
 * - `split=true` → render two halves: left=`nodeClass`, right=`descClass`.
 *
 * `nodeOverride`/`descOverride` mark each side as priority-override. When set, that side is
 * themed gold (the allow/deny colour is replaced; the ✓/✗ icon still conveys the state).
 */
export interface CellInfo {
  split: boolean;
  nodeClass: 'allow' | 'deny' | 'inherit';
  descClass: 'allow' | 'deny' | 'inherit';
  nodeOverride?: boolean;
  descOverride?: boolean;
  /**
   * Marks the node (left) half as "not applicable" — rendered as a hatched N/A half. Used by the
   * library editor for element-only verbs on a folder, where the verb can't be set on the folder
   * itself but still applies to the items inside (the descendants half).
   */
  nodeNa?: boolean;
  /** Marks the descendants (right) half as "not applicable" — the mirror of {@link nodeNa}. */
  descNa?: boolean;
}

/**
 * Computes the cell rendering shape for a set of stored entries.
 *
 * @param entries The stored entries (after filtering to the relevant verb).
 * @returns A `CellInfo` describing whether to render uniform or split, which classes to use,
 *          and which side(s) carry the priority-override flag.
 */
export function getCellInfo(
  entries: ReadonlyArray<{ state: PermissionState; scope: PermissionScope; isPriorityOverride?: boolean }>,
): CellInfo {
  if (entries.length === 0) {
    return { split: false, nodeClass: 'inherit', descClass: 'inherit' };
  }

  const d = decomposeEntries(entries);

  if (d.sameAsNode) {
    return {
      split: false,
      nodeClass: d.nodeState,
      descClass: d.nodeState,
      nodeOverride: d.nodeIsPriorityOverride,
      descOverride: d.nodeIsPriorityOverride,
    };
  }

  return {
    split: true,
    nodeClass: d.nodeState,
    descClass: d.descState,
    nodeOverride: d.nodeIsPriorityOverride,
    descOverride: d.descIsPriorityOverride,
  };
}

/**
 * Computes the cell rendering shape for a choice that is not stored yet, so that a dialog can show what
 * the grid is going to show.
 * @param state The choice.
 * @param layout Which sides the cell has.
 * @returns The shape.
 */
export function scopeStateInfo(state: ScopeState, layout: ScopeLayout): CellInfo {
  if (layout.isVirtualRoot || !isSingleChoice(layout)) return getCellInfo(entriesFromScopeState(state, layout));

  const { nodeState } = state;
  const override = nodeState !== 'inherit' && state.nodeOverride;
  return layout.nodeApplicable
    ? { split: false, nodeClass: nodeState, descClass: nodeState, nodeOverride: override, descOverride: override }
    : { split: true, nodeNa: true, nodeClass: 'inherit', descClass: nodeState, descOverride: override };
}
