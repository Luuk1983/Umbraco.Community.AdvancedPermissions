import { describe, expect, it } from 'vitest';
import type { CellEntry } from '../live/conflict.js';
import { chooseNode, clearDraft, keepOwnChoice, type DraftSeed } from './rule-draft.js';
import {
  addRule, areRulesTouched, canApplyRules, createRules, observeRules, rulesChanges, updateRule, waitsForDecision, type RulesDraft,
} from './rules-draft.js';
import type { ScopeLayout } from './scope-dialog-state.js';

const PAGE: ScopeLayout = { isVirtualRoot: false, nodeApplicable: true, descApplicable: true };
const TYPE: ScopeLayout = { isVirtualRoot: false, nodeApplicable: false, descApplicable: true };
const V = 'Update';

const below = (state: 'Allow' | 'Deny'): CellEntry => ({ state, scope: 'DescendantsOnly', isPriorityOverride: false });

const seed = (layout: ScopeLayout, stored: CellEntry[] = []): DraftSeed[] =>
  [{ verb: V, layout, current: stored, stored, pending: false }];

/** A page with a general rule and one for News item, stored as given. */
const page = (newsItem: CellEntry[] = [below('Allow')]): RulesDraft =>
  createRules([{ target: 'news', seeds: seed(PAGE) }, { target: 'news~item', seeds: seed(TYPE, newsItem) }]);

const stored = (rules: Record<string, CellEntry[]>): Map<string, Map<string, CellEntry[]>> =>
  new Map(Object.entries({ news: [], ...rules }).map(([target, entries]) => [target, new Map([[V, entries]])]));

/** What is chosen for the permission in a rule. */
const choice = (rules: RulesDraft, target: string): string | undefined => rules.get(target)?.get(V)?.choice.nodeState;

describe('adding a rule', () => {
  it('starts with nothing set, and is no change until something is chosen', () => {
    const rules = addRule(page(), 'news~blog', seed(TYPE));

    expect(choice(rules, 'news~blog')).toBe('inherit');
    expect(rulesChanges(rules)).toEqual([]);
    expect(areRulesTouched(rules)).toBe(false);
  });

  it('leaves a rule that is there already alone', () => {
    const rules = page();
    expect(addRule(rules, 'news~item', seed(TYPE))).toBe(rules);
  });

  it('gives a change once something is chosen, stored for the pages below', () => {
    const rules = updateRule(addRule(page(), 'news~blog', seed(TYPE)), 'news~blog', (d) => chooseNode(d, V, 'deny'));

    expect(rulesChanges(rules)).toEqual([
      { target: 'news~blog', changes: [{ verb: V, entries: [below('Deny')], stored: [] }] },
    ]);
  });
});

describe('changing', () => {
  it('changes one rule and leaves the others', () => {
    const rules = updateRule(page(), 'news', (d) => chooseNode(d, V, 'deny'));

    expect(choice(rules, 'news')).toBe('deny');
    expect(choice(rules, 'news~item')).toBe('allow');
    expect(rulesChanges(rules).map((r) => r.target)).toEqual(['news']);
  });

  it('gives the same object when nothing changed', () => {
    const rules = page();
    expect(updateRule(rules, 'news', (d) => d)).toBe(rules);
    expect(updateRule(rules, 'unknown', clearDraft)).toBe(rules);
  });

  it('removes a stored rule by leaving no entries', () => {
    const rules = updateRule(page(), 'news~item', clearDraft);
    expect(rulesChanges(rules)).toEqual([
      { target: 'news~item', changes: [{ verb: V, entries: [], stored: [below('Allow')] }] },
    ]);
  });

  it('counts as touched whichever rule it was', () => {
    expect(areRulesTouched(page())).toBe(false);
    expect(areRulesTouched(updateRule(page(), 'news~item', (d) => chooseNode(d, V, 'deny')))).toBe(true);
  });
});

describe('a fresh read', () => {
  it('changes nothing when nothing changed', () => {
    const rules = page();
    expect(observeRules(rules, stored({ 'news~item': [below('Allow')] }))).toBe(rules);
  });

  it('takes over a change to a rule nobody touched here', () => {
    expect(choice(observeRules(page(), stored({ 'news~item': [below('Deny')] })), 'news~item')).toBe('deny');
  });

  it('shows a rule a colleague removed as not set', () => {
    const rules = observeRules(page(), stored({}));
    expect(choice(rules, 'news~item')).toBe('inherit');
    expect(canApplyRules(rules)).toBe(true);
  });

  it('asks for a decision when a colleague removed a rule that was changed here', () => {
    const rules = observeRules(updateRule(page(), 'news~item', (d) => chooseNode(d, V, 'deny')), stored({}));

    expect(choice(rules, 'news~item')).toBe('deny');
    expect(canApplyRules(rules)).toBe(false);
    expect(waitsForDecision(rules, 'news~item')).toBe(true);
    expect(waitsForDecision(rules, 'news')).toBe(false);
    expect(canApplyRules(updateRule(rules, 'news~item', (d) => keepOwnChoice(d, V)))).toBe(true);
  });

  it('asks for a decision when a colleague made the same new rule', () => {
    const mine = updateRule(addRule(page(), 'news~blog', seed(TYPE)), 'news~blog', (d) => chooseNode(d, V, 'deny'));
    const rules = observeRules(mine, stored({ 'news~item': [below('Allow')], 'news~blog': [below('Allow')] }));
    expect(waitsForDecision(rules, 'news~blog')).toBe(true);
  });

  it('leaves a rule it does not know to whoever can name it', () => {
    const rules = page();
    expect(observeRules(rules, stored({ 'news~item': [below('Allow')], 'news~blog': [below('Allow')] }))).toBe(rules);
  });
});
