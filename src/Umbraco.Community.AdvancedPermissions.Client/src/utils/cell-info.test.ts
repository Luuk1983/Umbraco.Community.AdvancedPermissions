import { describe, expect, it } from 'vitest';
import { getCellInfo, scopeStateInfo } from './cell-info.js';
import { entriesFromScopeState, type ScopeLayout, type ScopeState, type TriState } from './scope-dialog-state.js';

const FULL: ScopeLayout = { isVirtualRoot: false, nodeApplicable: true, descApplicable: true };
const state = (changes: Partial<ScopeState>): ScopeState => ({
  nodeState: 'inherit', descState: 'inherit', sameAsNode: true, nodeOverride: false, descOverride: false, ...changes,
});

describe('scopeStateInfo', () => {
  it('draws a choice exactly as the grid draws what gets stored for it', () => {
    const all: TriState[] = ['inherit', 'allow', 'deny'];
    for (const layout of [FULL, { ...FULL, isVirtualRoot: true }]) {
      for (const nodeState of all) for (const descState of all) for (const sameAsNode of [true, false]) {
        for (const nodeOverride of [true, false]) for (const descOverride of [true, false]) {
          const choice = state({ nodeState, descState, sameAsNode, nodeOverride, descOverride });
          expect(scopeStateInfo(choice, layout)).toEqual(getCellInfo(entriesFromScopeState(choice, layout)));
        }
      }
    }
  });

  it('is one block for an item, which has nothing inside it', () => {
    const info = scopeStateInfo(state({ nodeState: 'deny', nodeOverride: true }), { ...FULL, descApplicable: false });
    expect(info).toMatchObject({ split: false, nodeClass: 'deny', nodeOverride: true });
  });

  it('marks the folder itself as not applicable where only the items inside count', () => {
    const info = scopeStateInfo(state({ nodeState: 'allow' }), { ...FULL, nodeApplicable: false });
    expect(info).toMatchObject({ split: true, nodeNa: true, descClass: 'allow', descOverride: false });
    expect(scopeStateInfo(state({}), { ...FULL, nodeApplicable: false })).toMatchObject({ nodeNa: true, descClass: 'inherit' });
  });
});
