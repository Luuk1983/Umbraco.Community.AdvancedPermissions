import { describe, expect, it } from 'vitest';
import type { CellEntry } from '../live/conflict.js';
import type { ScopeLayout } from './scope-dialog-state.js';
import {
  canApplyDraft, chooseDesc, chooseNode, clearDraft, createDraft, draftChanges, followNode, isDraftEmpty,
  isDraftTouched, keepOwnChoice, observeDraft, toggleDescOverride, toggleNodeOverride, useStoredValue, type DraftSeed, type RuleDraft,
} from './rule-draft.js';

const FULL: ScopeLayout = { isVirtualRoot: false, nodeApplicable: true, descApplicable: true };
const V = 'Update';

const e = (state: 'Allow' | 'Deny', scope: CellEntry['scope'] = 'ThisNodeAndDescendants', isPriorityOverride = false): CellEntry =>
  ({ state, scope, isPriorityOverride });

/** A draft with one permission, stored as given and without an unsaved edit unless said otherwise. */
const draft = (stored: CellEntry[] = [], changes: Partial<DraftSeed> = {}): RuleDraft =>
  createDraft([{ verb: V, layout: FULL, current: stored, stored, pending: false, ...changes }]);

/** What applying would store for the one permission. */
const applied = (d: RuleDraft): readonly CellEntry[] | undefined => draftChanges(d).find((c) => c.verb === V)?.entries;

describe('choosing', () => {
  it('lets the pages below follow the page', () => {
    expect(applied(chooseNode(draft(), V, 'allow'))).toEqual([e('Allow')]);
  });

  it('stops following once something else is chosen below', () => {
    let d = chooseNode(draft(), V, 'allow');
    d = chooseDesc(d, V, 'inherit');
    expect(applied(d)).toEqual([e('Allow', 'ThisNodeOnly')]);
    d = chooseNode(d, V, 'deny');
    expect(applied(d)).toEqual([e('Deny', 'ThisNodeOnly')]);
  });

  it('keeps a choice below apart when it happens to equal the page, until it is told to follow', () => {
    let d = chooseDesc(draft([e('Deny', 'ThisNodeOnly')]), V, 'deny');
    // Stored as one rule, because that is what it is.
    expect(applied(d)).toEqual([e('Deny')]);
    expect(d.get(V)!.choice.sameAsNode).toBe(false);
    expect(applied(chooseNode(d, V, 'allow'))).toEqual([e('Allow', 'ThisNodeOnly'), e('Deny', 'DescendantsOnly')]);

    d = followNode(d, V);
    expect(d.get(V)!.choice.sameAsNode).toBe(true);
    expect(applied(chooseNode(d, V, 'allow'))).toEqual([e('Allow')]);
  });

  it('takes over the page, override included, when it is told to follow', () => {
    const d = draft([e('Allow', 'ThisNodeOnly', true), e('Deny', 'DescendantsOnly')]);
    expect(applied(followNode(d, V))).toEqual([e('Allow', 'ThisNodeAndDescendants', true)]);
    expect(applied(followNode(draft([e('Deny', 'DescendantsOnly')]), V))).toEqual([]);
  });

  it('is not touched by following what it already follows', () => {
    const d = draft([e('Allow')]);
    expect(followNode(d, V)).toBe(d);
  });

  it('keeps a priority override per side', () => {
    const d = toggleDescOverride(draft([e('Allow')]), V);
    expect(applied(d)).toEqual([e('Allow', 'ThisNodeOnly'), e('Allow', 'DescendantsOnly', true)]);
    expect(applied(toggleDescOverride(d, V))).toEqual([e('Allow')]);
  });

  it('lets the priority override below follow too', () => {
    expect(applied(toggleNodeOverride(draft([e('Allow')]), V))).toEqual([e('Allow', 'ThisNodeAndDescendants', true)]);
  });

  it('keeps an override on the page when the pages below get their own choice', () => {
    const d = chooseDesc(draft([e('Allow', 'ThisNodeAndDescendants', true)]), V, 'deny');
    expect(applied(d)).toEqual([e('Allow', 'ThisNodeOnly', true), e('Deny', 'DescendantsOnly')]);
  });

  it('keeps the override below when Allow there becomes Deny, as it does for the page itself', () => {
    const d = chooseDesc(draft([e('Deny', 'ThisNodeOnly'), e('Allow', 'DescendantsOnly', true)]), V, 'deny');
    expect(applied(d)).toEqual([e('Deny', 'ThisNodeOnly'), e('Deny', 'DescendantsOnly', true)]);
  });

  it('drops the override below with the choice it belonged to', () => {
    const cleared = chooseDesc(draft([e('Allow', 'DescendantsOnly', true)]), V, 'inherit');
    expect(applied(chooseDesc(cleared, V, 'deny'))).toEqual([e('Deny', 'DescendantsOnly')]);
  });

  it('has no priority override without a choice', () => {
    const untouched = draft();
    expect(toggleNodeOverride(untouched, V)).toBe(untouched);
    expect(toggleDescOverride(untouched, V)).toBe(untouched);

    const cleared = chooseNode(draft([e('Allow', 'ThisNodeAndDescendants', true)]), V, 'inherit');
    expect(applied(cleared)).toEqual([]);
    expect(applied(chooseNode(cleared, V, 'allow'))).toEqual([e('Allow')]);
  });

  it('stores the one choice of the default row, a folder and an element with the right scope', () => {
    const only = (layout: ScopeLayout) => applied(chooseNode(draft([], { layout }), V, 'deny'));
    expect(only({ ...FULL, isVirtualRoot: true })).toEqual([e('Deny')]);
    expect(only({ ...FULL, nodeApplicable: false })).toEqual([e('Deny', 'DescendantsOnly')]);
    expect(only({ ...FULL, descApplicable: false })).toEqual([e('Deny', 'ThisNodeOnly')]);
  });

  it('leaves out a permission that applies nowhere', () => {
    expect(draft([], { layout: { ...FULL, nodeApplicable: false, descApplicable: false } }).size).toBe(0);
  });

  it('never changes the draft it was given', () => {
    const before = draft();
    chooseNode(before, V, 'allow');
    expect(isDraftTouched(before)).toBe(false);
  });
});

describe('what applying changes', () => {
  const two = createDraft([
    { verb: 'Read', layout: FULL, current: [e('Allow')], stored: [], pending: true },
    { verb: V, layout: FULL, current: [], stored: [], pending: false },
  ]);

  it('is only what was touched here, not an unsaved edit that was there already', () => {
    expect(isDraftTouched(two)).toBe(false);
    expect(draftChanges(two)).toEqual([]);
    expect(draftChanges(chooseNode(two, V, 'deny'))).toEqual([{ verb: V, entries: [e('Deny')], stored: [] }]);
  });

  it('is everything that was set after clearing', () => {
    expect(isDraftEmpty(two)).toBe(false);
    const cleared = clearDraft(two);
    expect(isDraftEmpty(cleared)).toBe(true);
    expect(clearDraft(draft([e('Deny', 'DescendantsOnly')])).get(V)!.choice.sameAsNode).toBe(true);
    expect(draftChanges(cleared)).toEqual([{ verb: 'Read', entries: [], stored: [] }]);
  });
});

describe('somebody else changing a permission meanwhile', () => {
  const theirs = new Map([[V, [e('Deny')]]]);

  it('is taken over where nothing was done here', () => {
    const d = observeDraft(draft([e('Allow')]), theirs);
    expect(d.get(V)!.choice.nodeState).toBe('deny');
    expect(canApplyDraft(d)).toBe(true);
    expect(isDraftTouched(d)).toBe(false);
  });

  it('asks for a decision where something was chosen here', () => {
    const d = observeDraft(chooseNode(draft(), V, 'allow'), theirs);
    expect(d.get(V)!.choice.nodeState).toBe('allow');
    expect(d.get(V)!.open.status).toBe('changed');
    expect(canApplyDraft(d)).toBe(false);
  });

  it('asks for a decision on an unsaved edit, even when it was not touched here', () => {
    const d = observeDraft(draft([], { current: [e('Allow')], pending: true }), theirs);
    expect(d.get(V)!.choice.nodeState).toBe('allow');
    expect(canApplyDraft(d)).toBe(false);
  });

  it('can be settled by using what is stored', () => {
    const d = useStoredValue(observeDraft(chooseNode(draft(), V, 'allow'), theirs), V);
    expect(canApplyDraft(d)).toBe(true);
    expect(draftChanges(d)).toEqual([{ verb: V, entries: [e('Deny')], stored: [e('Deny')] }]);
  });

  it('can be settled by keeping the choice made here', () => {
    const d = keepOwnChoice(observeDraft(chooseNode(draft(), V, 'allow'), theirs), V);
    expect(d.get(V)!.open.status).toBe('keeping');
    expect(canApplyDraft(d)).toBe(true);
    expect(draftChanges(d)).toEqual([{ verb: V, entries: [e('Allow')], stored: [e('Deny')] }]);
  });

  it('is no news for a flagged cell, whose stored value was not known yet', () => {
    const flagged = draft([], { current: [e('Allow')], stored: undefined, pending: true });
    const d = observeDraft(flagged, theirs);
    expect(d.get(V)!.open).toEqual({ stored: [e('Deny')], status: 'current' });
    expect(canApplyDraft(d)).toBe(true);
  });

  it('changes nothing when the read brings nothing new', () => {
    const d = chooseNode(draft([e('Allow')]), V, 'deny');
    expect(observeDraft(d, new Map([[V, [e('Allow')]]]))).toBe(d);
    expect(observeDraft(d, new Map())).toBe(d);
  });
});
