import { describe, expect, it } from 'vitest';
import type { CreateRule, DocTypePermissionEntry } from '../models/doc-type-permission.models.js';
import type { PermissionScope, PermissionState } from '../models/permission.models.js';
import type { TypeRule } from '../utils/rule-targets.js';
import { newTypeRule, targetKey } from '../utils/rule-targets.js';
import { chooseNode, createDraft, toggleNodeOverride, type RuleDraft } from '../utils/rule-draft.js';
import {
  CREATE_VERB,
  DEFAULT_BEHAVIOUR_KEY,
  clearCreateDraft,
  hasNothingSet,
  isDefaultBehaviour,
  rowsOfPage,
  shownEntries,
  storedEntries,
  toSaveNode,
  toTypeRule,
} from './create-rules.js';

const SITE = 'virtual-root';

const stored = (
  state: PermissionState,
  changes: Partial<DocTypePermissionEntry> = {},
): DocTypePermissionEntry => ({
  id: `${state}-id`,
  nodeKey: 'news',
  contentTypeKey: 'blog',
  roleAlias: 'writers',
  verb: CREATE_VERB,
  state,
  scope: 'ThisNodeAndDescendants',
  isPriorityOverride: false,
  ...changes,
});

const fromServer = (changes: Partial<CreateRule> = {}): CreateRule => ({
  nodeKey: 'news',
  contentTypeKey: 'blog',
  name: 'Blogpost',
  icon: 'icon-calendar',
  entries: [stored('Deny')],
  stamp: 'read',
  ...changes,
});

const defaultRule = (nodeKey: string, entries: DocTypePermissionEntry[] = []): TypeRule =>
  toTypeRule(fromServer({ contentTypeKey: DEFAULT_BEHAVIOUR_KEY, name: null, icon: null, entries }), nodeKey);

const typeRule = (nodeKey: string, name: string, changes: Partial<TypeRule> = {}): TypeRule => ({
  ...newTypeRule(nodeKey, { key: name.toLowerCase(), name, icon: null }),
  entries: [stored('Deny')],
  ...changes,
});

const cell = (state: PermissionState, isPriorityOverride = false, scope: PermissionScope = 'ThisNodeAndDescendants') =>
  ({ state, scope, isPriorityOverride });

const noWork = (): boolean => false;

describe('isDefaultBehaviour', () => {
  it('knows the key in any casing, and no other', () => {
    expect(isDefaultBehaviour(DEFAULT_BEHAVIOUR_KEY)).toBe(true);
    expect(isDefaultBehaviour(DEFAULT_BEHAVIOUR_KEY.toUpperCase())).toBe(true);
    expect(isDefaultBehaviour('blog')).toBe(false);
  });

  it('is the key the server stores, in every version', () => {
    expect(DEFAULT_BEHAVIOUR_KEY).toBe('0fd77936-05ca-496e-b91b-b24a64e06952');
  });
});

describe('toTypeRule', () => {
  it('names what the rule is about, and keeps the rest as it was read', () => {
    expect(toTypeRule(fromServer(), 'news')).toEqual({
      target: targetKey('news', 'blog'),
      nodeKey: 'news',
      contentTypeKey: 'blog',
      name: 'Blogpost',
      icon: 'icon-calendar',
      entries: [stored('Deny')],
      stamp: 'read',
    });
  });

  it('gives the default behaviour an empty name', () => {
    expect(defaultRule('news', [stored('Deny')])).toMatchObject({ name: '', icon: null, entries: [stored('Deny')] });
  });

  it('reads a stored plain Allow for the whole site as nothing, and keeps the stamp as it came', () => {
    expect(defaultRule(SITE, [stored('Allow')])).toMatchObject({ entries: [], stamp: 'read' });
  });

  it('keeps an Allow that does something: with an override, on a page, or for a page type', () => {
    const flagged = stored('Allow', { isPriorityOverride: true });
    expect(defaultRule(SITE, [flagged]).entries).toEqual([flagged]);
    expect(defaultRule('news', [stored('Allow')]).entries).toEqual([stored('Allow')]);
    expect(toTypeRule(fromServer({ entries: [stored('Allow')] }), SITE).entries).toEqual([stored('Allow')]);
  });

  it('keeps what another package stored next to a plain Allow', () => {
    const other = stored('Allow', { verb: 'Another.Package.Verb' });
    expect(defaultRule(SITE, [stored('Allow'), other]).entries).toEqual([other]);
  });
});

describe('shownEntries and storedEntries', () => {
  const site = defaultRule(SITE);

  it('show the default behaviour of the whole site as Allow when nothing is stored', () => {
    expect(shownEntries(site, true, [])).toEqual([cell('Allow')]);
  });

  it('store that Allow as nothing, because it does the same', () => {
    expect(storedEntries(site, true, [cell('Allow')])).toEqual([]);
  });

  it('leave a Deny and an Allow with a priority override as they are', () => {
    for (const entries of [[cell('Deny')], [cell('Allow', true)], [cell('Deny', true)]]) {
      expect(shownEntries(site, true, entries)).toEqual(entries);
      expect(storedEntries(site, true, entries)).toEqual(entries);
    }
  });

  it('change nothing on a page, nor for a page type', () => {
    for (const [rule, isWholeSite] of [[defaultRule('news'), false], [typeRule(SITE, 'Blogpost'), true]] as const) {
      for (const entries of [[], [cell('Allow')]]) {
        expect(shownEntries(rule, isWholeSite, entries)).toEqual(entries);
        expect(storedEntries(rule, isWholeSite, entries)).toEqual(entries);
      }
    }
  });
});

describe('rowsOfPage', () => {
  const names = (rows: ReadonlyArray<TypeRule>): string[] => rows.map((rule) => rule.name);
  const types = (count: number): TypeRule[] =>
    Array.from({ length: count }, (_, i) => typeRule('news', `Type ${String.fromCharCode(65 + i)}`)).reverse();

  it('shows the default behaviour first, then the page types by name', () => {
    const rules = [typeRule('news', 'News item'), typeRule('news', 'blogpost'), typeRule('home', 'Article'), defaultRule('news', [stored('Deny')])];

    expect(rowsOfPage(rules, 'news', false, noWork)).toEqual({ rows: [rules[3], rules[1], rules[0]], more: 0 });
  });

  it('leaves out what has nothing set, unless the user is working on it', () => {
    const empty = typeRule('news', 'Blogpost', { entries: [] });
    const rules = [defaultRule('news'), empty];

    expect(rowsOfPage(rules, 'news', false, noWork).rows).toEqual([]);
    expect(rowsOfPage(rules, 'news', false, () => true).rows).toEqual(rules);
    expect(rowsOfPage(rules, 'news', false, (target) => target === empty.target).rows).toEqual([empty]);
  });

  it('shows up to seven page types, and folds from eight', () => {
    const seven = rowsOfPage(types(7), 'news', false, noWork);
    expect([seven.rows.length, seven.more]).toEqual([7, 0]);

    const eight = rowsOfPage(types(8), 'news', false, noWork);
    expect(names(eight.rows)).toEqual(['Type A', 'Type B', 'Type C', 'Type D', 'Type E', 'Type F']);
    expect(eight.more).toBe(2);
  });

  it('does not count the default behaviour', () => {
    const result = rowsOfPage([defaultRule('news', [stored('Deny')]), ...types(7)], 'news', false, noWork);
    expect([result.rows.length, result.more]).toEqual([8, 0]);
  });

  it('never folds away a page type with work', () => {
    const result = rowsOfPage(types(10), 'news', false, (target) => target === 'news~type i');

    expect(names(result.rows)).toEqual(['Type A', 'Type B', 'Type C', 'Type D', 'Type E', 'Type F', 'Type I']);
    expect(result.more).toBe(3);
  });

  it('shows everything once it is unfolded', () => {
    const result = rowsOfPage(types(10), 'news', true, noWork);
    expect([result.rows.length, result.more]).toEqual([10, 0]);
  });
});

describe('toSaveNode', () => {
  it('replaces the create rule and sends along what another package stored', () => {
    const other = stored('Allow', { verb: 'Another.Package.Verb', scope: 'ThisNodeOnly' });
    const rule = typeRule('news', 'Blogpost', { entries: [stored('Allow'), other], stamp: 'read' });

    expect(toSaveNode(rule, 'news', 'writers', [cell('Deny', true, 'DescendantsOnly')])).toEqual({
      nodeKey: 'news',
      roleAlias: 'writers',
      contentTypeKey: 'blogpost',
      entries: [
        { verb: 'Another.Package.Verb', state: 'Allow', scope: 'ThisNodeOnly', isPriorityOverride: false },
        { verb: CREATE_VERB, state: 'Deny', scope: 'DescendantsOnly', isPriorityOverride: true },
      ],
      expectedStamp: 'read',
    });
  });

  it('uses the key the server knows the page by', () => {
    expect(toSaveNode(typeRule(SITE, 'Blogpost'), 'ffff', 'writers', []).nodeKey).toBe('ffff');
  });

  it('asks for no check when the stamp is not known', () => {
    expect(toSaveNode(typeRule('news', 'Blogpost', { stamp: '' }), 'news', 'writers', []).expectedStamp).toBeUndefined();
  });
});

describe('clearCreateDraft and hasNothingSet', () => {
  const layout = { isVirtualRoot: true, nodeApplicable: true, descApplicable: true };
  const draft = (entries: ReturnType<typeof cell>[]): RuleDraft =>
    createDraft([{ verb: CREATE_VERB, layout, current: entries, stored: entries, pending: false }]);
  const choice = (d: RuleDraft): unknown => {
    const { nodeState, nodeOverride } = d.get(CREATE_VERB)!.choice;
    return [nodeState, nodeOverride];
  };

  it('take every choice away from an ordinary rule', () => {
    expect(hasNothingSet(draft([cell('Allow')]), false)).toBe(false);

    const cleared = clearCreateDraft(draft([cell('Allow', true)]), false);
    expect(choice(cleared)).toEqual(['inherit', false]);
    expect(hasNothingSet(cleared, false)).toBe(true);
  });

  it('go back to Allow for the default behaviour of the whole site, which is never empty', () => {
    for (const d of [draft([cell('Deny')]), draft([cell('Deny', true)]), toggleNodeOverride(draft([cell('Allow')]), CREATE_VERB)]) {
      expect(hasNothingSet(d, true)).toBe(false);
      const cleared = clearCreateDraft(d, true);
      expect(choice(cleared)).toEqual(['allow', false]);
      expect(hasNothingSet(cleared, true)).toBe(true);
    }
  });

  it('leave a plain Allow for the whole site untouched, so that it is no change', () => {
    const d = draft([cell('Allow')]);
    expect(clearCreateDraft(d, true)).toBe(d);
    expect(hasNothingSet(chooseNode(d, CREATE_VERB, 'deny'), true)).toBe(false);
  });
});
