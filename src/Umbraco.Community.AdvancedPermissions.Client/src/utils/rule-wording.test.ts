import { describe, expect, it } from 'vitest';
import en from '../localization/en.js';
import { describeScopeState } from './describe-scope-state.js';
import { wordedFor, type RuleSurface } from './rule-wording.js';
import type { ScopeLayout, ScopeState } from './scope-dialog-state.js';

const texts = en.uap as Record<string, unknown>;

/** Looks up the English text, as the backoffice would. */
const term = (key: string, ...args: unknown[]): string => {
  const text = texts[key.replace(/^uap_/, '')];
  if (typeof text === 'function') return (text as (...a: unknown[]) => string)(...args);
  return String(text).replace(/%(\d)%/g, (_, i: string) => String(args[Number(i)]));
};

const FULL: ScopeLayout = { isVirtualRoot: false, nodeApplicable: true, descApplicable: true };
const say = (surface: RuleSurface, changes: Partial<ScopeState>, layout = FULL): string =>
  describeScopeState(
    { nodeState: 'inherit', descState: 'inherit', sameAsNode: true, nodeOverride: false, descOverride: false, ...changes },
    layout,
    wordedFor(surface, term),
  );

describe('wordedFor', () => {
  it('says what a rule does in the words of the columns of a page', () => {
    expect(say('page', {})).toBe('No rule here. This page and the pages below it follow the pages above.');
    expect(say('page', { nodeState: 'allow' })).toBe('Allow on this page and on the pages below it.');
    expect(say('page', { nodeState: 'deny', sameAsNode: false })).toBe('Deny on this page only. The pages below it don’t get this rule.');
    expect(say('page', { descState: 'deny', sameAsNode: false })).toBe('Deny on the pages below. This page itself has no rule.');
    expect(say('page', { nodeState: 'allow', descState: 'deny', sameAsNode: false })).toBe('Allow on this page. Deny on the pages below it.');
  });

  it('says on which side a priority override counts', () => {
    expect(say('page', { nodeState: 'allow', nodeOverride: true }))
      .toBe('Allow on this page and on the pages below it. Goes before the user’s other groups.');
    expect(say('page', { nodeState: 'allow', descState: 'deny', sameAsNode: false, descOverride: true }))
      .toBe('Allow on this page. Deny on the pages below it. On the pages below, this goes before the user’s other groups.');
  });

  it('speaks of folders and items in the Library', () => {
    expect(say('folder', { nodeState: 'allow' })).toBe('Allow on this folder and on the items inside it.');
    expect(say('item', { nodeState: 'deny' }, { ...FULL, descApplicable: false })).toBe('Deny on this item.');
    expect(say('item', {}, { ...FULL, descApplicable: false })).toBe('No rule here. This item follows the folders above it.');
  });

  it('only names the choice for a rule for one page type, which has nothing here and below', () => {
    const below = { ...FULL, nodeApplicable: false };
    for (const layout of [below, { ...below, isVirtualRoot: true }]) {
      expect(say('type', {}, layout)).toBe('Not set');
      expect(say('type', { nodeState: 'deny' }, layout)).toBe('Deny');
      expect(say('type', { nodeState: 'allow', nodeOverride: true }, layout)).toBe('Allow (Priority override)');
    }
  });

  it('never speaks of nodes or descendants', () => {
    const states: Partial<ScopeState>[] = (['inherit', 'allow', 'deny'] as const).flatMap((nodeState) =>
      (['inherit', 'allow', 'deny'] as const).flatMap((descState) =>
        [true, false].map((nodeOverride) => ({ nodeState, descState, sameAsNode: false, nodeOverride, descOverride: !nodeOverride }))));
    for (const surface of ['page', 'folder', 'item'] as const) {
      const layout = surface === 'item' ? { ...FULL, descApplicable: false } : FULL;
      for (const s of states) expect(say(surface, s, layout)).not.toMatch(/node|descendant|undefined/i);
    }
  });
});
