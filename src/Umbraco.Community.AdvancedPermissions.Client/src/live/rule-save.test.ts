import { describe, expect, it } from 'vitest';
import type { PendingVerbEntries } from '../utils/compose-entries.js';
import type { PermissionEntry, PermissionScope, PermissionState, SaveRuleConflict } from '../models/permission.models.js';
import { VIRTUAL_ROOT_NODE_KEY } from '../models/permission.models.js';
import { targetKey } from '../utils/rule-targets.js';
import { absorbRefusal, buildSaveRules, clearFlagsOf, reconcileRule, VIRTUAL_ROOT_LOCAL_KEY, type StoredRule } from './rule-save.js';
import { EMPTY_SET_STAMP } from './stamp.js';

const ROLE = 'writers';
const PAGE = 'newsroom';
const NEWS = 'type-news';
const BLOG = 'type-blog';
const READ = 'Umb.Document.Read';
const UPDATE = 'Umb.Document.Update';
const DELETE = 'Umb.Document.Delete';
const VERBS = [READ, UPDATE, DELETE];

/** The general rule of the page, and its rules for two document types. */
const GENERAL = targetKey(PAGE, null);
const FOR_NEWS = targetKey(PAGE, NEWS);
const FOR_BLOG = targetKey(PAGE, BLOG);

/**
 * Makes a stored entry.
 * @param verb The permission.
 * @param state Allow or Deny.
 * @param scope How far it reaches.
 * @returns The entry.
 */
function stored(verb: string, state: PermissionState, scope: PermissionScope = 'DescendantsOnly'): PermissionEntry {
  return { id: `${verb}-${state}`, nodeKey: PAGE, roleAlias: ROLE, verb, state, scope, isPriorityOverride: false };
}

/**
 * Makes an unsaved choice for one permission.
 * @param state Allow or Deny.
 * @returns The entries.
 */
function choice(state: PermissionState): PendingVerbEntries {
  return [{ state, scope: 'DescendantsOnly', isPriorityOverride: false }];
}

/**
 * Makes the server's refusal of one rule.
 * @param contentTypeKey The document type, or null for the general rule.
 * @param currentEntries What is stored now.
 * @param currentStamp Its stamp.
 * @returns The conflict.
 */
function refusal(contentTypeKey: string | null, currentEntries: PermissionEntry[], currentStamp: string): SaveRuleConflict {
  return { nodeKey: PAGE, roleAlias: ROLE, contentTypeKey, currentEntries, currentStamp };
}

/** What an editor holds, with the steps it takes around a save, so that whole sequences can be tested. */
class Editor {
  flags = new Set<string>();

  constructor(
    readonly rules: Map<string, StoredRule>,
    public pending: Map<string, Map<string, PendingVerbEntries>>,
  ) {}

  /** What a save sends now. */
  batch(): ReturnType<typeof buildSaveRules> {
    return buildSaveRules(this.pending, (target) => this.rules.get(target) ?? null, ROLE);
  }

  /** Takes in a refusal the way the editor does. */
  refuse(...conflicts: SaveRuleConflict[]): ReturnType<typeof absorbRefusal> {
    const result = absorbRefusal({
      conflicts, find: (target) => this.rules.get(target) ?? null, pending: this.pending, flags: this.flags, verbs: VERBS, roleAlias: ROLE,
    });
    this.apply(result.rules);
    this.pending = result.pending;
    if (result.outcome === 'dialog') this.flags = result.flags;
    return result;
  }

  /** Confirms "Overwrite anyway". */
  overwrite(snapshots: ReadonlyMap<string, StoredRule>): void {
    this.apply(snapshots);
    this.flags = clearFlagsOf(this.flags, snapshots.keys());
  }

  private apply(changes: ReadonlyMap<string, Partial<StoredRule>>): void {
    for (const [target, change] of changes) this.rules.set(target, { ...this.rules.get(target)!, ...change });
  }
}

describe('buildSaveRules', () => {
  it('sends one item per rule, each complete and under its own stamp', () => {
    const editor = new Editor(
      new Map([
        [GENERAL, { entries: [stored(READ, 'Allow'), stored(UPDATE, 'Allow')], stamp: 'general' }],
        [FOR_NEWS, { entries: [stored(UPDATE, 'Allow'), stored(DELETE, 'Deny')], stamp: 'news' }],
      ]),
      new Map([
        [GENERAL, new Map([[UPDATE, choice('Deny')]])],
        [FOR_NEWS, new Map([[UPDATE, choice('Deny')]])],
      ]),
    );

    const batch = editor.batch();

    expect(batch.map((r) => [r.nodeKey, r.roleAlias, r.contentTypeKey, r.expectedStamp])).toEqual([
      [PAGE, ROLE, null, 'general'],
      [PAGE, ROLE, NEWS, 'news'],
    ]);
    expect(batch[0]!.entries.map((e) => [e.verb, e.state])).toEqual([[READ, 'Allow'], [UPDATE, 'Deny']]);
    expect(batch[1]!.entries.map((e) => [e.verb, e.state])).toEqual([[UPDATE, 'Deny'], [DELETE, 'Deny']]);
  });

  it('only sends the rules that were changed', () => {
    const editor = new Editor(
      new Map([[GENERAL, { entries: [stored(READ, 'Allow')], stamp: 'general' }], [FOR_NEWS, { entries: [], stamp: EMPTY_SET_STAMP }]]),
      new Map([[FOR_NEWS, new Map([[READ, choice('Allow')]])]]),
    );
    expect(editor.batch().map((r) => r.contentTypeKey)).toEqual([NEWS]);
  });

  it('checks a new rule against an empty one, so that the same rule made by a colleague is not overwritten', () => {
    const editor = new Editor(
      new Map([[FOR_NEWS, { entries: [], stamp: EMPTY_SET_STAMP }]]),
      new Map([[FOR_NEWS, new Map([[READ, choice('Allow')]])]]),
    );
    expect(editor.batch()[0]!.expectedStamp).toBe(EMPTY_SET_STAMP);
  });

  it('removes a rule by sending it without entries', () => {
    const editor = new Editor(
      new Map([[FOR_NEWS, { entries: [stored(READ, 'Allow')], stamp: 'news' }]]),
      new Map([[FOR_NEWS, new Map([[READ, []]])]]),
    );
    expect(editor.batch()[0]).toMatchObject({ contentTypeKey: NEWS, entries: [], expectedStamp: 'news' });
  });

  it('names the default permissions as the server does, also for a document type', () => {
    const target = targetKey(VIRTUAL_ROOT_LOCAL_KEY, NEWS);
    const editor = new Editor(
      new Map([[target, { entries: [], stamp: 'defaults' }]]),
      new Map([[target, new Map([[READ, choice('Allow')]])]]),
    );
    expect(editor.batch()[0]).toMatchObject({ nodeKey: VIRTUAL_ROOT_NODE_KEY, contentTypeKey: NEWS });
  });

  it('leaves out a rule the editor no longer knows', () => {
    const editor = new Editor(new Map(), new Map([[FOR_NEWS, new Map([[READ, choice('Allow')]])]]));
    expect(editor.batch()).toEqual([]);
  });

  it('sends no stamp when the read gave none', () => {
    const editor = new Editor(new Map([[GENERAL, { entries: [], stamp: '' }]]), new Map([[GENERAL, new Map([[READ, choice('Allow')]])]]));
    expect(editor.batch()[0]!.expectedStamp).toBeUndefined();
  });
});

describe('a refused save', () => {
  it('goes again when a colleague changed another permission of the same rule, and keeps both changes', () => {
    const editor = new Editor(
      new Map([[FOR_NEWS, { entries: [stored(UPDATE, 'Allow')], stamp: 'old' }]]),
      new Map([[FOR_NEWS, new Map([[UPDATE, choice('Deny')]])]]),
    );

    const result = editor.refuse(refusal(NEWS, [stored(UPDATE, 'Allow'), stored(DELETE, 'Deny')], 'new'));

    expect(result.outcome).toBe('retry');
    const [again] = editor.batch();
    expect(again!.expectedStamp).toBe('new');
    expect(again!.entries.map((e) => [e.verb, e.state]).sort()).toEqual([[DELETE, 'Deny'], [UPDATE, 'Deny']]);
  });

  it('leaves the other rules of the page alone when only one was refused', () => {
    const editor = new Editor(
      new Map([
        [GENERAL, { entries: [stored(UPDATE, 'Allow')], stamp: 'general' }],
        [FOR_NEWS, { entries: [stored(UPDATE, 'Allow')], stamp: 'news' }],
      ]),
      new Map([
        [GENERAL, new Map([[UPDATE, choice('Deny')]])],
        [FOR_NEWS, new Map([[UPDATE, choice('Deny')]])],
      ]),
    );

    const result = editor.refuse(refusal(null, [stored(UPDATE, 'Allow'), stored(READ, 'Allow')], 'general-2'));

    expect(result.outcome).toBe('retry');
    expect(editor.batch().map((r) => [r.contentTypeKey, r.expectedStamp])).toEqual([[null, 'general-2'], [NEWS, 'news']]);
    expect(editor.rules.get(FOR_NEWS)!.entries.map((e) => e.verb)).toEqual([UPDATE]);
  });

  it('asks about the contested rule only, although the same permission changed in another rule of the page', () => {
    const editor = new Editor(
      new Map([
        [GENERAL, { entries: [stored(UPDATE, 'Allow')], stamp: 'general' }],
        [FOR_NEWS, { entries: [stored(UPDATE, 'Allow')], stamp: 'news' }],
      ]),
      new Map([
        [GENERAL, new Map([[UPDATE, choice('Deny')]])],
        [FOR_NEWS, new Map([[UPDATE, choice('Deny')]])],
      ]),
    );

    const result = editor.refuse(
      refusal(null, [stored(UPDATE, 'Allow'), stored(READ, 'Allow')], 'general-2'),
      refusal(NEWS, [], EMPTY_SET_STAMP),
    );

    expect(result.outcome).toBe('dialog');
    expect([...editor.flags]).toEqual([`${FOR_NEWS}|${UPDATE}`]);
    expect(result.contested).toEqual([{ target: FOR_NEWS, verb: UPDATE, stored: [], mine: choice('Deny') }]);
    // The one nobody contests moves on, the contested one stays where it was so that a plain save is refused again.
    expect(editor.rules.get(GENERAL)!.stamp).toBe('general-2');
    expect(editor.rules.get(FOR_NEWS)!.stamp).toBe('news');
  });

  it('asks when a colleague made the same new rule with another choice', () => {
    const editor = new Editor(
      new Map([[FOR_NEWS, { entries: [], stamp: EMPTY_SET_STAMP }]]),
      new Map([[FOR_NEWS, new Map([[UPDATE, choice('Deny')]])]]),
    );
    const result = editor.refuse(refusal(NEWS, [stored(UPDATE, 'Allow')], 'theirs'));
    expect(result.outcome).toBe('dialog');
    expect(result.contested.map((c) => c.verb)).toEqual([UPDATE]);
  });

  it('gives up when nothing is contested and nothing moved', () => {
    const editor = new Editor(
      new Map([[FOR_NEWS, { entries: [], stamp: 'same' }]]),
      new Map([[FOR_NEWS, new Map([[UPDATE, choice('Deny')]])]]),
    );
    expect(editor.refuse(refusal(NEWS, [], 'same')).outcome).toBe('stalled');
  });

  it('drops an unsaved entry that only repeats what was loaded', () => {
    const editor = new Editor(
      new Map([[FOR_NEWS, { entries: [stored(UPDATE, 'Allow')], stamp: 'old' }]]),
      new Map([[FOR_NEWS, new Map([[UPDATE, choice('Allow')], [READ, choice('Allow')]])]]),
    );
    editor.refuse(refusal(NEWS, [stored(UPDATE, 'Deny')], 'new'));
    expect([...editor.pending.get(FOR_NEWS)!.keys()]).toEqual([READ]);
  });

  it('reads a refusal without a document type as one of the general rule', () => {
    const editor = new Editor(
      new Map([[GENERAL, { entries: [], stamp: 'old' }]]),
      new Map([[GENERAL, new Map([[UPDATE, choice('Deny')]])]]),
    );
    const { contentTypeKey: _absent, ...withoutType } = refusal(null, [stored(READ, 'Allow')], 'new');
    expect(editor.refuse(withoutType).outcome).toBe('retry');
    expect(editor.rules.get(GENERAL)!.stamp).toBe('new');
  });

  it('finds the rule whatever the casing of the document type in the refusal', () => {
    const editor = new Editor(
      new Map([[FOR_NEWS, { entries: [], stamp: 'old' }]]),
      new Map([[FOR_NEWS, new Map([[UPDATE, choice('Deny')]])]]),
    );
    expect(editor.refuse(refusal(NEWS.toUpperCase(), [stored(READ, 'Allow')], 'new')).outcome).toBe('retry');
    expect(editor.rules.get(FOR_NEWS)!.stamp).toBe('new');
  });
});

describe('overwriting anyway', () => {
  it('accepts what was shown for that rule, and for no other rule of the page', () => {
    const editor = new Editor(
      new Map([
        [GENERAL, { entries: [stored(UPDATE, 'Allow')], stamp: 'general' }],
        [FOR_NEWS, { entries: [stored(UPDATE, 'Allow')], stamp: 'news' }],
        [FOR_BLOG, { entries: [stored(UPDATE, 'Allow')], stamp: 'blog' }],
      ]),
      new Map([
        [GENERAL, new Map([[UPDATE, choice('Deny')]])],
        [FOR_NEWS, new Map([[UPDATE, choice('Deny')]])],
        [FOR_BLOG, new Map([[UPDATE, choice('Deny')]])],
      ]),
    );
    // Flagged earlier by a live event, and not part of the refusal.
    editor.flags = new Set([`${FOR_BLOG}|${UPDATE}`]);

    const { snapshots } = editor.refuse(refusal(NEWS, [stored(UPDATE, 'Deny', 'ThisNodeAndDescendants'), stored(READ, 'Allow')], 'news-2'));
    expect([...snapshots.keys()]).toEqual([FOR_NEWS]);
    editor.overwrite(snapshots);

    expect([...editor.flags]).toEqual([`${FOR_BLOG}|${UPDATE}`]);
    const batch = editor.batch();
    expect(batch.map((r) => [r.contentTypeKey, r.expectedStamp])).toEqual([[null, 'general'], [NEWS, 'news-2'], [BLOG, 'blog']]);
    // Mine for the contested permission, theirs for the other one.
    expect(batch[1]!.entries.map((e) => [e.verb, e.state, e.scope]).sort()).toEqual([
      [READ, 'Allow', 'DescendantsOnly'],
      [UPDATE, 'Deny', 'DescendantsOnly'],
    ]);
  });

  it('puts back a rule a colleague removed, checked against its absence', () => {
    const editor = new Editor(
      new Map([[FOR_NEWS, { entries: [stored(UPDATE, 'Allow'), stored(READ, 'Allow')], stamp: 'news' }]]),
      new Map([[FOR_NEWS, new Map([[UPDATE, choice('Deny')]])]]),
    );
    const { outcome, snapshots } = editor.refuse(refusal(NEWS, [], EMPTY_SET_STAMP));
    expect(outcome).toBe('dialog');
    editor.overwrite(snapshots);

    const [again] = editor.batch();
    expect(again!.expectedStamp).toBe(EMPTY_SET_STAMP);
    // Only what the user chose. The rest of the rule was removed, and that wasn't contested.
    expect(again!.entries.map((e) => e.verb)).toEqual([UPDATE]);
  });

  it('is asked again when the colleague changes the rule once more', () => {
    const editor = new Editor(
      new Map([[FOR_NEWS, { entries: [stored(UPDATE, 'Allow')], stamp: 'news' }]]),
      new Map([[FOR_NEWS, new Map([[UPDATE, choice('Deny')]])]]),
    );
    editor.overwrite(editor.refuse(refusal(NEWS, [], 'news-2')).snapshots);
    expect(editor.flags.size).toBe(0);

    const second = editor.refuse(refusal(NEWS, [stored(UPDATE, 'Allow', 'ThisNodeAndDescendants')], 'news-3'));
    expect(second.outcome).toBe('dialog');
    expect([...editor.flags]).toEqual([`${FOR_NEWS}|${UPDATE}`]);
  });
});

describe('reconcileRule', () => {
  const base = { target: FOR_NEWS, verbs: VERBS, roleAlias: ROLE };

  it('takes over a change to a rule without unsaved work', () => {
    const result = reconcileRule({
      ...base,
      held: [stored(UPDATE, 'Allow')],
      stored: { entries: [stored(UPDATE, 'Deny')], stamp: 'new' },
      pending: undefined,
      flags: new Set(),
    });
    expect(result.update.stamp).toBe('new');
    expect(result.update.entries!.map((e) => [e.verb, e.state])).toEqual([[UPDATE, 'Deny']]);
    expect(result.conflictedVerbs).toEqual([]);
  });

  it('flags the permission both changed, and holds its value and the stamp back', () => {
    const result = reconcileRule({
      ...base,
      held: [stored(UPDATE, 'Allow')],
      stored: { entries: [stored(READ, 'Allow')], stamp: 'new' },
      pending: new Map([[UPDATE, choice('Deny')]]),
      flags: new Set(),
    });
    expect(result.conflictedVerbs).toEqual([UPDATE]);
    expect(result.update).not.toHaveProperty('stamp');
    expect(result.update.entries!.map((e) => [e.verb, e.state]).sort()).toEqual([[READ, 'Allow'], [UPDATE, 'Allow']]);
  });

  it('is not held back by a flag on another rule of the same page', () => {
    const result = reconcileRule({
      ...base,
      held: [stored(UPDATE, 'Allow')],
      stored: { entries: [stored(UPDATE, 'Deny')], stamp: 'new' },
      pending: undefined,
      flags: new Set([`${GENERAL}|${UPDATE}`, `${FOR_BLOG}|${UPDATE}`]),
    });
    expect(result.conflictedVerbs).toEqual([]);
    expect(result.update.stamp).toBe('new');
  });

  it('is not held back by a flag on a rule for a type either, when it is the general rule', () => {
    const result = reconcileRule({
      ...base,
      target: GENERAL,
      held: [stored(UPDATE, 'Allow')],
      stored: { entries: [stored(UPDATE, 'Deny')], stamp: 'new' },
      pending: undefined,
      flags: new Set([`${FOR_NEWS}|${UPDATE}`]),
    });
    expect(result.conflictedVerbs).toEqual([]);
    expect(result.update.stamp).toBe('new');
  });

  it('reports an unsaved entry that only repeats what was loaded', () => {
    const result = reconcileRule({
      ...base,
      held: [stored(UPDATE, 'Allow')],
      stored: { entries: [], stamp: EMPTY_SET_STAMP },
      pending: new Map([[UPDATE, choice('Allow')]]),
      flags: new Set(),
    });
    expect(result.stalePendingVerbs).toEqual([UPDATE]);
    expect(result.update).toEqual({ entries: [], stamp: EMPTY_SET_STAMP });
  });
});
