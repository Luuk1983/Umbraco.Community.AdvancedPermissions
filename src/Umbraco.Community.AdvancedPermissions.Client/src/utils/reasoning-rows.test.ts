import { describe, expect, it } from 'vitest';
import type { EffectivePermission, PermissionEntry, PermissionScope, PermissionState, ReasoningStep } from '../models/permission.models.js';
import { DEFAULT_BEHAVIOUR_KEY, type DocTypePathEntry } from '../models/doc-type-permission.models.js';
import { buildCreateReasoningRows, buildReasoningRows, decisiveDenies, hasTypeRule, isDeterminingRow } from './reasoning-rows.js';

const entry = (nodeKey: string, roleAlias: string, state: PermissionState, scope: PermissionScope = 'ThisNodeAndDescendants'): PermissionEntry =>
  ({ id: `${nodeKey}-${roleAlias}-${state}-${scope}`, nodeKey, roleAlias, verb: 'Update', state, scope, isPriorityOverride: false });

const build = (general: PermissionEntry[], forType: PermissionEntry[] = [], roles = ['writers', 'editors']) =>
  buildReasoningRows({ general, forType, contentTypeKey: 'blog', targetKey: 'page', roles: new Set(roles) });

/** The lines of a node as "role", or "role~type" for a rule for one page type. */
const lines = (rows: ReturnType<typeof build>, nodeKey: string): string[] =>
  (rows.byNode.get(nodeKey) ?? []).map((r) => (r.contentTypeKey ? `${r.role}~${r.contentTypeKey}` : r.role));

describe('buildReasoningRows', () => {
  it('gives every user group a line per page it has a rule on', () => {
    const rows = build([entry('home', 'writers', 'Allow'), entry('home', 'editors', 'Allow'), entry('page', 'writers', 'Allow')]);

    expect(lines(rows, 'home')).toEqual(['writers', 'editors']);
    expect(lines(rows, 'page')).toEqual(['writers']);
    expect(rows.showStars).toBe(false);
  });

  it('leaves out user groups that have no say', () => {
    expect(build([entry('home', 'others', 'Allow')]).byNode.size).toBe(0);
  });

  it('leaves out what does not reach the page', () => {
    const rows = build([entry('home', 'writers', 'Allow', 'ThisNodeOnly'), entry('page', 'writers', 'Deny', 'DescendantsOnly')]);
    expect(rows.byNode.size).toBe(0);
  });

  it('stars the outcome when user groups on one page disagree, and not when they agree', () => {
    expect(build([entry('home', 'writers', 'Allow'), entry('home', 'editors', 'Deny')]).showStars).toBe(true);
    expect(build([entry('home', 'writers', 'Deny'), entry('home', 'editors', 'Deny')]).showStars).toBe(false);
    expect(build([entry('home', 'writers', 'Allow'), entry('page', 'editors', 'Deny')]).showStars).toBe(false);
  });

  it('gives a rule for one page type a line of its own, before the general rule of the same group', () => {
    const rows = build([entry('home', 'writers', 'Deny')], [entry('home', 'writers', 'Allow', 'DescendantsOnly')]);

    expect(lines(rows, 'home')).toEqual(['writers~blog', 'writers']);
    expect(rows.byNode.get('home')!.map((r) => r.entries.map((e) => e.state))).toEqual([['Allow'], ['Deny']]);
  });

  it('stars the outcome when the two rules of one group on one page disagree', () => {
    const type = (state: PermissionState): PermissionEntry[] => [entry('home', 'writers', state, 'DescendantsOnly')];
    expect(build([entry('home', 'writers', 'Deny')], type('Allow')).showStars).toBe(true);
    expect(build([entry('home', 'writers', 'Allow')], type('Allow')).showStars).toBe(false);
  });

  it('stars the outcome when a rule for one page type and a rule on another page disagree', () => {
    const type = (state: PermissionState): PermissionEntry[] => [entry('blogs', 'writers', state, 'DescendantsOnly')];
    expect(build([entry('home', 'editors', 'Deny')], type('Allow')).showStars).toBe(true);
    expect(build([entry('home', 'editors', 'Allow')], type('Allow')).showStars).toBe(false);
  });
});

describe('hasTypeRule', () => {
  it('tells whether a rule for one page type is among the lines', () => {
    expect(hasTypeRule(build([entry('home', 'writers', 'Deny')]).byNode)).toBe(false);
    expect(hasTypeRule(build([entry('page', 'writers', 'Deny')], [entry('home', 'editors', 'Allow', 'DescendantsOnly')]).byNode)).toBe(true);
  });
});

describe('buildCreateReasoningRows', () => {
  const rule = (
    nodeKey: string,
    roleAlias: string,
    state: PermissionState,
    contentTypeKey: string = 'blog',
    changes: Partial<DocTypePathEntry> = {},
  ): DocTypePathEntry => ({ ...entry(nodeKey, roleAlias, state), contentTypeKey, verb: 'Umb.Document.CreateOfType', ...changes });
  const byDefault = (nodeKey: string, roleAlias: string, state: PermissionState, changes: Partial<DocTypePathEntry> = {}): DocTypePathEntry =>
    rule(nodeKey, roleAlias, state, DEFAULT_BEHAVIOUR_KEY, changes);
  const create = (entries: DocTypePathEntry[]) =>
    buildCreateReasoningRows({ entries, targetKey: 'page', roles: new Set(['writers', 'editors']) });

  it('gives the rule for the type before the default behaviour, which carries the fixed key', () => {
    const rows = create([byDefault('page', 'writers', 'Deny'), rule('page', 'writers', 'Allow')]);

    expect(lines(rows, 'page')).toEqual(['writers', `writers~${DEFAULT_BEHAVIOUR_KEY}`]);
    expect(rows.byNode.get('page')![0]).not.toHaveProperty('contentTypeKey');
  });

  it('can be matched with the step that decided', () => {
    const [forType, general] = create([byDefault('page', 'writers', 'Deny'), rule('page', 'writers', 'Allow')]).byNode.get('page')!;
    const step = { contributingRole: 'writers', sourceNodeKey: 'page' };

    expect(isDeterminingRow(forType!, 'page', { ...step, contentTypeKey: null })).toBe(true);
    expect(isDeterminingRow(general!, 'page', { ...step, contentTypeKey: null })).toBe(false);
    expect(isDeterminingRow(general!, 'page', { ...step, contentTypeKey: DEFAULT_BEHAVIOUR_KEY })).toBe(true);
  });

  it('leaves out what does not reach the page, other permissions and user groups without a say', () => {
    expect(create([
      byDefault('home', 'writers', 'Deny', { scope: 'ThisNodeOnly' }),
      byDefault('page', 'writers', 'Deny', { scope: 'DescendantsOnly' }),
      rule('page', 'writers', 'Deny', 'blog', { verb: 'Another.Package.Verb' }),
      rule('page', 'others', 'Deny'),
    ]).byNode.size).toBe(0);
  });

  it('stars the outcome when a rule for the type and a default behaviour disagree, on any page', () => {
    expect(create([byDefault('home', 'editors', 'Deny'), rule('page', 'writers', 'Allow')]).showStars).toBe(true);
    expect(create([byDefault('home', 'editors', 'Allow'), rule('page', 'writers', 'Allow')]).showStars).toBe(false);
  });

  it('stars what it always did without a default behaviour', () => {
    expect(create([rule('home', 'editors', 'Deny'), rule('page', 'writers', 'Allow')]).showStars).toBe(false);
    expect(create([rule('page', 'editors', 'Deny'), rule('page', 'writers', 'Allow')]).showStars).toBe(true);
    expect(create([byDefault('home', 'editors', 'Deny'), byDefault('page', 'writers', 'Allow')]).showStars).toBe(false);
  });

  it('does not make the other lines rules for all page types', () => {
    expect(hasTypeRule(create([byDefault('page', 'writers', 'Deny'), rule('page', 'writers', 'Allow')]).byNode)).toBe(false);
  });
});

describe('isDeterminingRow', () => {
  const step = { contributingRole: 'writers', sourceNodeKey: 'home' };

  it('matches on user group, page and page type', () => {
    expect(isDeterminingRow({ role: 'writers', entries: [] }, 'home', step)).toBe(true);
    expect(isDeterminingRow({ role: 'editors', entries: [] }, 'home', step)).toBe(false);
    expect(isDeterminingRow({ role: 'writers', entries: [] }, 'page', step)).toBe(false);
  });

  it('tells the general rule from the one for a page type', () => {
    const forType = { role: 'writers', entries: [], contentTypeKey: 'blog' };
    expect(isDeterminingRow(forType, 'home', step)).toBe(false);
    expect(isDeterminingRow(forType, 'home', { ...step, contentTypeKey: 'blog' })).toBe(true);
    expect(isDeterminingRow({ role: 'writers', entries: [] }, 'home', { ...step, contentTypeKey: 'blog' })).toBe(false);
    // The server says null for a general rule.
    expect(isDeterminingRow({ role: 'writers', entries: [] }, 'home', { ...step, contentTypeKey: null })).toBe(true);
  });

  it('is nobody without a step', () => {
    expect(isDeterminingRow({ role: 'writers', entries: [] }, 'home', undefined)).toBe(false);
  });
});

const step = (contributingRole: string, state: PermissionState, sourceNodeKey = 'home', contentTypeKey: string | null = null): ReasoningStep =>
  ({ contributingRole, state, isExplicit: false, sourceNodeKey, sourceScope: null, isFromGroupDefault: false, isPriorityOverride: false, contentTypeKey });

describe('decisiveDenies', () => {
  const overridden = (extra: Partial<EffectivePermission>): EffectivePermission => ({
    verb: 'Delete',
    isAllowed: true,
    isExplicit: false,
    reasoning: [step('writers', 'Allow', 'home', 'blog')],
    wasPriorityOverrideActive: true,
    suppressedReasoning: [step('editors', 'Deny'), step('translators', 'Allow')],
    ...extra,
  });

  it('gives the denies that would have won without the override', () => {
    expect(decisiveDenies(overridden({})).map((s) => s.contributingRole)).toEqual(['editors']);
  });

  it('leaves out a deny that would have given way anyway', () => {
    expect(decisiveDenies(overridden({ gaveWayReasoning: [step('editors', 'Deny')] }))).toEqual([]);
    expect(decisiveDenies(overridden({ gaveWayReasoning: [step('editors', 'Deny', 'elsewhere')] }))).toHaveLength(1);
  });

  it('gives nothing when the result is Deny or no override was active', () => {
    expect(decisiveDenies(overridden({ isAllowed: false }))).toEqual([]);
    expect(decisiveDenies(overridden({ wasPriorityOverrideActive: false }))).toEqual([]);
    expect(decisiveDenies(null)).toEqual([]);
  });
});
