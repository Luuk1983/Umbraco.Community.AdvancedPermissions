import { describe, expect, it } from 'vitest';
import { scopeStateFromEntries } from './scope-dialog-state.js';

const FULL = { isVirtualRoot: false, nodeApplicable: true, descApplicable: true };

describe('scopeStateFromEntries', () => {
  it('reads nothing stored as inherit on both sides', () => {
    expect(scopeStateFromEntries([], FULL)).toEqual({
      nodeState: 'inherit', descState: 'inherit', sameAsNode: true, nodeOverride: false, descOverride: false,
    });
  });

  it('reads both sides of a split cell', () => {
    const entries = [
      { state: 'Allow' as const, scope: 'ThisNodeOnly' as const, isPriorityOverride: true },
      { state: 'Deny' as const, scope: 'DescendantsOnly' as const, isPriorityOverride: false },
    ];
    expect(scopeStateFromEntries(entries, FULL)).toEqual({
      nodeState: 'allow', descState: 'deny', sameAsNode: false, nodeOverride: true, descOverride: false,
    });
  });

  it('reads the default row as a single choice', () => {
    const entries = [{ state: 'Deny' as const, scope: 'ThisNodeAndDescendants' as const, isPriorityOverride: true }];
    expect(scopeStateFromEntries(entries, { ...FULL, isVirtualRoot: true })).toEqual({
      nodeState: 'deny', descState: 'inherit', sameAsNode: true, nodeOverride: true, descOverride: false,
    });
  });

  it('reads the descendants side into the single choice when only that side applies', () => {
    const entries = [{ state: 'Allow' as const, scope: 'DescendantsOnly' as const, isPriorityOverride: true }];
    expect(scopeStateFromEntries(entries, { ...FULL, nodeApplicable: false })).toEqual({
      nodeState: 'allow', descState: 'inherit', sameAsNode: true, nodeOverride: true, descOverride: false,
    });
  });

  it('reads the node side into the single choice when only that side applies', () => {
    const entries = [{ state: 'Deny' as const, scope: 'ThisNodeOnly' as const, isPriorityOverride: false }];
    expect(scopeStateFromEntries(entries, { ...FULL, descApplicable: false })).toEqual({
      nodeState: 'deny', descState: 'inherit', sameAsNode: true, nodeOverride: false, descOverride: false,
    });
  });
});
