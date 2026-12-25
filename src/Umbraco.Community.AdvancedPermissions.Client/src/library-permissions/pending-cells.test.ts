import { describe, expect, it } from 'vitest';
import type { CellEntry } from '../live/conflict.js';
import { staleRefreshVerbs } from './pending-cells.js';

/**
 * Builds a cell entry.
 * @param state Allow or Deny.
 * @param scope How far the entry reaches.
 * @param isPriorityOverride Whether the entry is a priority override.
 * @returns The entry.
 */
function entry(
  state: CellEntry['state'],
  scope: CellEntry['scope'] = 'ThisNodeAndDescendants',
  isPriorityOverride = false,
): CellEntry {
  return { state, scope, isPriorityOverride };
}

describe('staleRefreshVerbs', () => {
  const VERB = 'Umb.Element.Read';
  const cells = (entries: CellEntry[]): Map<string, ReadonlyArray<CellEntry>> => new Map([[VERB, entries]]);
  const noFlags = new Set<string>();

  it('marks a pending entry equal to the baseline as stale once the server has moved', () => {
    // The user "applied" what was already stored; a colleague then changed it. Adopting the
    // colleague's value while keeping this entry would send the old value back under a fresh stamp.
    const result = staleRefreshVerbs({
      base: cells([entry('Allow')]),
      pending: cells([entry('Allow')]),
      theirs: cells([entry('Deny')]),
      flagged: noFlags,
    });

    expect(result).toEqual([VERB]);
  });

  it('keeps a real edit that the server has not touched', () => {
    const result = staleRefreshVerbs({
      base: cells([entry('Allow')]),
      pending: cells([entry('Deny')]),
      theirs: cells([entry('Allow')]),
      flagged: noFlags,
    });

    expect(result).toEqual([]);
  });

  it('keeps a real edit the server has also moved, because that is a conflict for the user to resolve', () => {
    const result = staleRefreshVerbs({
      base: cells([entry('Allow')]),
      pending: cells([entry('Deny')]),
      theirs: cells([entry('Allow', 'ThisNodeOnly')]),
      flagged: new Set([VERB]),
    });

    expect(result).toEqual([]);
  });

  it('never drops a flagged verb, whatever the verdict would have been', () => {
    const result = staleRefreshVerbs({
      base: cells([entry('Allow')]),
      pending: cells([entry('Allow')]),
      theirs: cells([entry('Deny')]),
      flagged: new Set([VERB]),
    });

    expect(result).toEqual([]);
  });

  it('leaves an equal pending entry alone while the server has not moved', () => {
    // Nothing to reconcile yet; judgeApply stops such an entry being recorded in the first place.
    const result = staleRefreshVerbs({
      base: cells([entry('Allow')]),
      pending: cells([entry('Allow')]),
      theirs: cells([entry('Allow')]),
      flagged: noFlags,
    });

    expect(result).toEqual([]);
  });
});
