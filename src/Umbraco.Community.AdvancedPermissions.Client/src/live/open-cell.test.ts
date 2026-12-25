import { describe, expect, it } from 'vitest';
import { acceptStored, canApply, judgeApply, keepMine, observeStored, openCell } from './open-cell.js';
import type { CellEntry } from './conflict.js';

/**
 * Builds one cell entry.
 * @param state Allow or Deny.
 * @param scope How far the entry reaches.
 * @returns The entry.
 */
function entry(state: 'Allow' | 'Deny', scope: CellEntry['scope'] = 'ThisNodeAndDescendants'): CellEntry {
  return { state, scope, isPriorityOverride: false };
}

const EMPTY: CellEntry[] = [];
const ALLOW = [entry('Allow')];
const DENY = [entry('Deny')];

describe('the open cell', () => {
  it('starts out current, so applying works as it always did', () => {
    const cell = openCell(EMPTY);
    expect(cell.status).toBe('current');
    expect(canApply(cell)).toBe(true);
  });

  it('stays as it is when a refresh brings back the value it already knows', () => {
    const cell = openCell(DENY);
    expect(observeStored(cell, [entry('Deny')])).toBe(cell);
  });

  it('ignores the order entries come back in', () => {
    const a = [entry('Allow', 'ThisNodeOnly'), entry('Deny', 'DescendantsOnly')];
    const cell = openCell(a);
    expect(observeStored(cell, [...a].reverse())).toBe(cell);
  });

  it('locks applying when the stored value moves', () => {
    const cell = observeStored(openCell(EMPTY), DENY);
    expect(cell).toEqual({ stored: DENY, status: 'changed' });
    expect(canApply(cell)).toBe(false);
  });

  it('keeps asking when the stored value moves back to what it was', () => {
    const cell = observeStored(observeStored(openCell(EMPTY), DENY), EMPTY);
    expect(cell).toEqual({ stored: EMPTY, status: 'changed' });
  });

  it('keeps asking when a later refresh brings nothing new', () => {
    const changed = observeStored(openCell(EMPTY), DENY);
    expect(observeStored(changed, DENY)).toBe(changed);
  });

  it('unlocks applying once the user takes the stored value', () => {
    const cell = acceptStored(observeStored(openCell(EMPTY), DENY));
    expect(cell).toEqual({ stored: DENY, status: 'current' });
    expect(canApply(cell)).toBe(true);
  });

  it('unlocks applying once the user keeps their own choice, and remembers that they did', () => {
    const cell = keepMine(observeStored(openCell(EMPTY), DENY));
    expect(cell).toEqual({ stored: DENY, status: 'keeping' });
    expect(canApply(cell)).toBe(true);
  });

  it('asks again when the stored value moves after either decision', () => {
    const changed = observeStored(openCell(EMPTY), DENY);
    expect(observeStored(keepMine(changed), ALLOW)).toEqual({ stored: ALLOW, status: 'changed' });
    expect(observeStored(acceptStored(changed), ALLOW)).toEqual({ stored: ALLOW, status: 'changed' });
  });

  it('keeps the decision when a later refresh brings nothing new', () => {
    const keeping = keepMine(observeStored(openCell(EMPTY), DENY));
    expect(observeStored(keeping, DENY)).toBe(keeping);
  });

  it('adopts the first read without a warning when the stored value was unknown', () => {
    // A cell flagged before the dialog opened: its baseline is frozen, so what is stored now is not
    // known, and the first read says nothing about whether it changed since.
    const cell = observeStored(openCell(undefined), DENY);
    expect(cell).toEqual({ stored: DENY, status: 'current' });
    expect(observeStored(cell, ALLOW).status).toBe('changed');
  });
});

describe('judgeApply', () => {
  it('records a value that differs from what is stored', () => {
    expect(judgeApply({ applied: ALLOW, baseline: DENY, stored: DENY, flagged: false })).toBe('record');
  });

  it('drops a value equal to what is stored', () => {
    expect(judgeApply({ applied: DENY, baseline: DENY, stored: DENY, flagged: false })).toBe('drop');
  });

  it('judges by the value the editor holds when the dialog reports none', () => {
    expect(judgeApply({ applied: DENY, baseline: DENY, stored: undefined, flagged: false })).toBe('drop');
    expect(judgeApply({ applied: ALLOW, baseline: DENY, stored: undefined, flagged: false })).toBe('record');
  });

  it('resolves a flagged cell when the applied value is what is stored now', () => {
    expect(judgeApply({ applied: DENY, baseline: EMPTY, stored: DENY, flagged: true })).toBe('resolve');
  });

  it('records the frozen baseline value on a flagged cell, because that overwrites the other change', () => {
    expect(judgeApply({ applied: EMPTY, baseline: EMPTY, stored: DENY, flagged: true })).toBe('record');
    expect(judgeApply({ applied: EMPTY, baseline: EMPTY, stored: undefined, flagged: true })).toBe('record');
  });
});
