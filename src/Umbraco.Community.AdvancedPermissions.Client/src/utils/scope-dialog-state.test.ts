import { describe, expect, it } from 'vitest';
import { entriesFromScopeState, scopeStateFromEntries, type ScopeLayout } from './scope-dialog-state.js';
import type { PendingVerbEntries } from './compose-entries.js';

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

describe('entriesFromScopeState', () => {
  /** Every value one side can have: no rule, or Allow or Deny with or without a priority override. */
  const SIDES = [
    undefined,
    ...(['Allow', 'Deny'] as const).flatMap((state) => [
      { state, isPriorityOverride: false },
      { state, isPriorityOverride: true },
    ]),
  ];

  const LAYOUTS: Record<string, ScopeLayout> = {
    'the default row': { ...FULL, isVirtualRoot: true },
    'a cell with both sides': FULL,
    'a cell with only the node side': { ...FULL, descApplicable: false },
    'a cell with only the descendants side': { ...FULL, nodeApplicable: false },
  };

  /** The entries stored for a single choice in a layout. */
  const single = (layout: ScopeLayout, side: (typeof SIDES)[number]): PendingVerbEntries => {
    if (!side) return [];
    if (layout.isVirtualRoot) return [{ ...side, scope: 'ThisNodeAndDescendants' }];
    return [{ ...side, scope: layout.descApplicable ? 'DescendantsOnly' : 'ThisNodeOnly' }];
  };

  for (const [name, layout] of Object.entries(LAYOUTS)) {
    it(`stores what was read, for ${name}`, () => {
      const cells = layout === FULL
        ? SIDES.flatMap((node) => SIDES.map((desc): PendingVerbEntries => {
            if (node && desc && node.state === desc.state && node.isPriorityOverride === desc.isPriorityOverride) {
              return [{ ...node, scope: 'ThisNodeAndDescendants' }];
            }
            return [
              ...(node ? [{ ...node, scope: 'ThisNodeOnly' as const }] : []),
              ...(desc ? [{ ...desc, scope: 'DescendantsOnly' as const }] : []),
            ];
          }))
        : SIDES.map((side) => single(layout, side));

      for (const entries of cells) {
        expect(entriesFromScopeState(scopeStateFromEntries(entries, layout), layout)).toEqual(entries);
      }
    });
  }

  it('never stores a priority override without a choice', () => {
    const nothing = { nodeState: 'inherit', descState: 'inherit', nodeOverride: true, descOverride: true } as const;
    for (const layout of Object.values(LAYOUTS)) {
      expect(entriesFromScopeState({ ...nothing, sameAsNode: false }, layout)).toEqual([]);
      expect(entriesFromScopeState({ ...nothing, sameAsNode: true }, layout)).toEqual([]);
    }
  });
});
