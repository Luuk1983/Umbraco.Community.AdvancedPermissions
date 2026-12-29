import { describe, expect, it } from 'vitest';
import { describeScopeState } from './describe-scope-state.js';
import type { ScopeLayout, ScopeState } from './scope-dialog-state.js';

/** Stands in for the localization: shows which term was used and with what. */
const term = (key: string, ...args: unknown[]): string => [key, ...args].join(':');

const FULL: ScopeLayout = { isVirtualRoot: false, nodeApplicable: true, descApplicable: true };
const DEFAULT_ROW: ScopeLayout = { ...FULL, isVirtualRoot: true };
const LEAF: ScopeLayout = { ...FULL, descApplicable: false };

const state = (changes: Partial<ScopeState>): ScopeState => ({
  nodeState: 'inherit', descState: 'inherit', sameAsNode: true, nodeOverride: false, descOverride: false, ...changes,
});
const say = (changes: Partial<ScopeState>, layout = FULL): string => describeScopeState(state(changes), layout, term);

describe('describeScopeState', () => {
  it('describes a cell with both sides', () => {
    expect(say({})).toBe('uap_previewBothInherit');
    expect(say({ nodeState: 'allow' })).toBe('uap_previewUniform:uap_allow');
    expect(say({ nodeState: 'deny', descState: 'deny', sameAsNode: false })).toBe('uap_previewUniform:uap_deny');
    expect(say({ nodeState: 'allow', sameAsNode: false })).toBe('uap_previewNodeOnly:uap_allow');
    expect(say({ descState: 'deny', sameAsNode: false })).toBe('uap_previewDescOnly:uap_deny');
    expect(say({ nodeState: 'allow', descState: 'deny', sameAsNode: false })).toBe('uap_previewSplit:uap_allow:uap_deny');
  });

  it('names the sides that have a priority override', () => {
    expect(say({ nodeState: 'allow', nodeOverride: true })).toBe('uap_previewUniform:uap_allow uap_previewPriorityBoth');
    expect(say({ nodeState: 'allow', sameAsNode: false, nodeOverride: true }))
      .toBe('uap_previewNodeOnly:uap_allow uap_previewPriorityNode');
    expect(say({ descState: 'allow', sameAsNode: false, descOverride: true }))
      .toBe('uap_previewDescOnly:uap_allow uap_previewPriorityDesc');
    // Equal states with different overrides are two rules, not one.
    expect(say({ nodeState: 'allow', descState: 'allow', sameAsNode: false, nodeOverride: true }))
      .toBe('uap_previewSplit:uap_allow:uap_allow uap_previewPriorityNode');
  });

  it('ignores a priority override on a side without a rule', () => {
    expect(say({ nodeOverride: true, descOverride: true, sameAsNode: false })).toBe('uap_previewBothInherit');
  });

  it('describes the default row', () => {
    expect(say({}, DEFAULT_ROW)).toBe('uap_previewVirtualInherit');
    expect(say({ nodeState: 'deny' }, DEFAULT_ROW)).toBe('uap_previewVirtualSet:uap_deny');
    expect(say({ nodeState: 'deny', nodeOverride: true }, DEFAULT_ROW))
      .toBe('uap_previewVirtualSet:uap_deny uap_previewPriorityBoth');
  });

  it('describes a choice that only counts below the node', () => {
    const below = { ...FULL, nodeApplicable: false };
    expect(say({}, below)).toBe('uap_previewBothInherit');
    expect(say({ nodeState: 'allow' }, below)).toBe('uap_previewDescOnly:uap_allow');
  });

  it('describes a choice on an item without anything below it', () => {
    expect(say({}, LEAF)).toBe('uap_previewBothInherit');
    expect(say({ nodeState: 'allow' }, LEAF)).toBe('uap_previewNodeOnly:uap_allow');
  });
});
