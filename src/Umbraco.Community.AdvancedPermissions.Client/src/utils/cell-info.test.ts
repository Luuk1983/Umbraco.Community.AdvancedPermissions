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
});
