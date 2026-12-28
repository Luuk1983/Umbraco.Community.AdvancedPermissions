import { describe, expect, it } from 'vitest';
import { LIBRARY_VERB_METAS } from '../library-permissions/library-permission.descriptor.js';
import en from '../localization/en.js';
import { verbHelpKey, verbName } from './verb-name.js';

/** Stands in for a backoffice whose language has the given terms. */
const localize = (terms: Record<string, string>) => ({
  termOrDefault: (key: string, fallback: string) => terms[key] ?? fallback,
});

describe('verbName', () => {
  it('uses the name Umbraco gives the permission', () => {
    const { termOrDefault } = localize({ actions_assigndomain: 'Culture en hostnamen' });
    expect(verbName({ termOrDefault }, 'Umb.Document.CultureAndHostnames', 'CultureAndHostnames')).toBe('Culture en hostnamen');
  });

  it('falls back when the language lacks the term, or the permission is not one of Umbraco’s', () => {
    expect(verbName(localize({}), 'Umb.Document.Read', 'Read')).toBe('Read');
    expect(verbName(localize({}), 'My.Own.Verb', 'Own')).toBe('Own');
  });

  it('knows every Library permission', () => {
    const asked: string[] = [];
    const spy = { termOrDefault: (key: string, fallback: string) => { asked.push(key); return fallback; } };
    for (const { verb, displayName } of LIBRARY_VERB_METAS) verbName(spy, verb, displayName);
    expect(asked).toHaveLength(LIBRARY_VERB_METAS.length);
  });
});

describe('verbHelpKey', () => {
  const texts = en.uap as Record<string, unknown>;

  it('has an explanation for every permission Umbraco has, and only for those', () => {
    const documents = [
      'Read', 'Create', 'Update', 'Delete', 'Publish', 'Unpublish', 'Duplicate', 'Move', 'Sort', 'CreateBlueprint',
      'Notifications', 'CultureAndHostnames', 'PublicAccess', 'Rollback',
    ].map((v) => `Umb.Document.${v}`);
    for (const verb of [...documents, ...LIBRARY_VERB_METAS.map((v) => v.verb)]) {
      const key = verbHelpKey(verb);
      expect(key, verb).toMatch(/^uap_/);
      expect(texts[key!.slice('uap_'.length)], verb).toBeTypeOf('string');
    }
    expect(verbHelpKey('My.Own.Verb')).toBeNull();
  });
});
