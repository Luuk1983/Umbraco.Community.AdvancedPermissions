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
  it('says what a rule does in the words the other dialogs use', () => {
    expect(say('node', {})).toBe('No permission set. Inherits from parent.');
    expect(say('node', { nodeState: 'allow' })).toBe('Allow on this node and all descendants.');
    expect(say('node', { nodeState: 'deny', sameAsNode: false })).toBe('Deny on this node only. Descendants are not affected by this rule.');
    expect(say('node', { nodeState: 'allow', descState: 'deny', sameAsNode: false })).toBe('Allow on this node. Deny on all descendants.');
  });

  it('says what a priority override does', () => {
    expect(say('node', { nodeState: 'allow', nodeOverride: true }))
      .toBe('Allow on this node and all descendants. Goes before the user’s other groups.');
  });

  it('does not mention descendants for an item in the Library, which has none', () => {
    const alone = { ...FULL, descApplicable: false };
    expect(say('item', { nodeState: 'deny' }, alone)).toBe('Deny on this node.');
    expect(say('item', {}, alone)).toBe('No rule here. This node follows the nodes above it.');
  });

  it('only names the choice for a rule for one page type, which has nothing here and below', () => {
    const below = { ...FULL, nodeApplicable: false };
    for (const layout of [below, { ...below, isVirtualRoot: true }]) {
      expect(say('type', {}, layout)).toBe('Not set');
      expect(say('type', { nodeState: 'deny' }, layout)).toBe('Deny');
      expect(say('type', { nodeState: 'allow', nodeOverride: true }, layout)).toBe('Allow (Priority override)');
    }
  });

  it('speaks of a rule instead of a permission in the create menu filter', () => {
    const site = { isVirtualRoot: true, nodeApplicable: true, descApplicable: true };
    // No more than that: what counts then differs between the default behaviour and a page type.
    expect(say('create', {})).toBe('Not set');
    expect(say('create', { nodeState: 'deny' })).toBe('Deny on this node and all descendants.');
    expect(say('create', { descState: 'deny', sameAsNode: false })).toBe('No rule on this node itself. Deny on all descendants.');
    expect(say('create', { nodeState: 'allow', nodeOverride: true }))
      .toBe('Allow on this node and all descendants. Goes before the user’s other groups.');
    expect(say('create', {}, site)).toBe('Not set');
    expect(say('create', { nodeState: 'deny' }, site)).toBe('Deny');
    expect(say('create', { nodeState: 'deny', nodeOverride: true }, site)).toBe('Deny (Priority override)');
  });
});
