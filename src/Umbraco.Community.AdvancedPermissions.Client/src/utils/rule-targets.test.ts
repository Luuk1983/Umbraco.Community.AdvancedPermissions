import { describe, expect, it } from 'vitest';
import type { PermissionEntry } from '../models/permission.models.js';
import { DEFAULT_BEHAVIOUR_KEY } from '../doc-type-permissions/create-rules.js';
import { EMPTY_SET_STAMP } from '../doc-type-permissions/doc-type-concurrency.js';
import { adoptTypeRules, includeAddedRule, includeTypeRule, newTypeRule, parseTargetKey, retainTypeRules, targetKey, typeRulesOf, workOnDeletedTypes, workOnGonePages, type TypeRule } from './rule-targets.js';

const entry = (verb: string): PermissionEntry => ({
  id: verb, nodeKey: 'news', roleAlias: 'writers', verb, state: 'Allow', scope: 'DescendantsOnly', isPriorityOverride: false,
});

const rule = (nodeKey: string, contentTypeKey: string, changes: Partial<TypeRule> = {}): TypeRule => ({
  target: targetKey(nodeKey, contentTypeKey),
  nodeKey,
  contentTypeKey,
  name: contentTypeKey,
  icon: null,
  entries: [entry('Update')],
  stamp: 'read',
  ...changes,
});

const nothingHeld = (): boolean => false;

describe('targetKey', () => {
  it('is the page itself for the general rule', () => {
    expect(targetKey('news', null)).toBe('news');
    expect(parseTargetKey('news')).toEqual({ nodeKey: 'news', contentTypeKey: null });
  });

  it('names the page and the type for a rule for one type, on the defaults too', () => {
    for (const node of ['news', 'virtual-root']) {
      expect(targetKey(node, 'blog')).toBe(`${node}~blog`);
      expect(parseTargetKey(`${node}~blog`)).toEqual({ nodeKey: node, contentTypeKey: 'blog' });
    }
  });
});

describe('typeRulesOf', () => {
  it('gives the rules of one page by name, as people sort names', () => {
    const rules = [
      rule('news', 'n', { name: 'News item' }),
      rule('home', 'a', { name: 'Article' }),
      rule('news', 'b', { name: 'blogpost' }),
    ];

    expect(typeRulesOf(rules, 'news').map((r) => r.name)).toEqual(['blogpost', 'News item']);
    expect(typeRulesOf(rules, 'contact')).toEqual([]);
  });
});

describe('newTypeRule', () => {
  it('has nothing set and the stamp of nothing, so that a save notices somebody who was first', () => {
    expect(newTypeRule('virtual-root', { key: 'blog', name: 'Blogpost', icon: 'icon-calendar' })).toEqual({
      target: 'virtual-root~blog',
      nodeKey: 'virtual-root',
      contentTypeKey: 'blog',
      name: 'Blogpost',
      icon: 'icon-calendar',
      entries: [],
      stamp: EMPTY_SET_STAMP,
    });
  });
});

describe('includeTypeRule', () => {
  it('leaves a rule the editor has alone, whatever it was when the sidebar opened', () => {
    const rules = [rule('news', 'blog', { stamp: 'new' })];
    expect(includeTypeRule(rules, rule('news', 'blog', { stamp: 'old' }))).toBe(rules);
  });

  it('brings back a rule somebody else removed meanwhile, with nothing stored', () => {
    const removed = rule('news', 'blog', { name: 'Blogpost', icon: 'icon-calendar' });
    expect(includeTypeRule([], removed)).toEqual([{ ...removed, entries: [], stamp: EMPTY_SET_STAMP }]);
  });
});

describe('includeAddedRule', () => {
  it('shows a rule that is only being added, and leaves the list alone without one', () => {
    const shown = [rule('news', 'blog')];
    const added = rule('news', 'event', { entries: [] });

    expect(includeAddedRule(shown, added)).toEqual([...shown, added]);
    expect(includeAddedRule(shown, null)).toEqual(shown);
  });

  it('keeps what is stored when a colleague saved the same rule while the picker was open', () => {
    const theirs = rule('virtual-root', 'blog');

    expect(includeAddedRule([theirs], rule('virtual-root', 'blog', { entries: [] }))).toEqual([theirs]);
  });
});

describe('retainTypeRules', () => {
  it('gives the fresh list when nothing else holds work', () => {
    const fresh = [rule('news', 'blog')];
    expect(retainTypeRules(fresh, [rule('news', 'gone')], nothingHeld)).toEqual(fresh);
  });

  it('keeps a rule that is gone from the server but has an unsaved change, as it was read', () => {
    const gone = rule('news', 'gone', { stamp: 'old' });
    const result = retainTypeRules([rule('news', 'blog')], [gone], (target) => target === 'news~gone');
    expect(result).toEqual([rule('news', 'blog'), gone]);
  });

  it('keeps a new rule that nobody saved yet', () => {
    const added = newTypeRule('news', { key: 'blog', name: 'Blogpost', icon: null });
    expect(retainTypeRules([], [added], () => true)).toEqual([added]);
  });

  it('does not list a rule twice', () => {
    const fresh = [rule('news', 'blog')];
    expect(retainTypeRules(fresh, [rule('news', 'blog', { stamp: 'old' })], () => true)).toEqual(fresh);
  });
});

describe('workOnDeletedTypes', () => {
  it('finds the rules with work of which the document type is gone, on every page', () => {
    const rules = [rule('news', 'blog'), rule('news', 'gone'), rule('about', 'gone')];
    expect(workOnDeletedTypes(rules, ['BLOG'], () => true)).toEqual([rules[1], rules[2]]);
  });

  it('finds a new rule that nobody saved yet', () => {
    const added = newTypeRule('news', { key: 'gone', name: 'Blogpost', icon: null });
    expect(workOnDeletedTypes([added], ['blog'], () => true)).toEqual([added]);
  });

  it('leaves a rule without work to the read that no longer returns it', () => {
    expect(workOnDeletedTypes([rule('news', 'gone')], [], nothingHeld)).toEqual([]);
  });

  it('never takes the default behaviour of the create menu for a deleted type', () => {
    const byDefault = rule('news', DEFAULT_BEHAVIOUR_KEY.toUpperCase());
    expect(workOnDeletedTypes([byDefault, rule('news', 'gone')], [], () => true)).toEqual([rule('news', 'gone')]);
  });

  it('finds nothing while the type exists, also when somebody else removed the rule', () => {
    expect(workOnDeletedTypes([rule('news', 'blog', { entries: [] })], ['blog'], () => true)).toEqual([]);
  });
});

describe('adoptTypeRules', () => {
  it('takes over which rules there are, but not yet what is in a rule it knows', () => {
    const known = rule('news', 'blog', { stamp: 'old', entries: [], name: 'Blog' });
    const fresh = [rule('news', 'blog', { stamp: 'new', name: 'Blogpost' }), rule('news', 'item', { stamp: 'new' })];

    const result = adoptTypeRules(fresh, [known, rule('news', 'gone')], nothingHeld);

    // The old entries and stamp stay together until they have been compared with the fresh ones.
    expect(result).toEqual([rule('news', 'blog', { stamp: 'old', entries: [], name: 'Blogpost' }), fresh[1]]);
  });
});

describe('workOnGonePages', () => {
  const rules = [rule('news', 'blog'), rule('gone', 'blog'), rule('gone', 'item'), rule('virtual-root', 'blog')];

  it('finds the rules with work on a page that was asked for and is not there any more', () => {
    expect(workOnGonePages(rules, ['news', 'gone'], ['news'], () => true)).toEqual([rules[1], rules[2]]);
    expect(workOnGonePages(rules, ['news', 'gone'], ['news'], (target) => target === 'gone~item')).toEqual([rules[2]]);
  });

  it('leaves a page alone that was not asked for, because work on it began after the read', () => {
    expect(workOnGonePages(rules, ['news'], ['news'], () => true)).toEqual([]);
  });

  it('never takes the whole site for a page that is gone', () => {
    expect(workOnGonePages([rules[3]!], [], [], () => true)).toEqual([]);
  });
});
