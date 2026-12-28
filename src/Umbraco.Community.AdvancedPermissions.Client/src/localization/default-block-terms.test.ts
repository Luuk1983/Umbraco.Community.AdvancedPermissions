import { describe, expect, it } from 'vitest';
import en from './en.js';

/**
 * The Default permissions block of the three editors must be translated in every language file. A
 * missing term shows up as its raw key, and an English explanation is easy to overlook in review.
 */

/** Every language file, loaded eagerly. The tests next to them are left out, or they would run here too. */
const locales = import.meta.glob<{ default: { uap: Record<string, unknown> } }>(['./*.ts', '!./*.test.ts'], { eager: true });

/** The language files as path and module pairs. */
const languages = Object.entries(locales);

/** The terms the block added. */
const TERMS: ReadonlyArray<string> = [
  'defaultRow',
  'defaultsText',
  'permissionsPerPage',
  'docTypePermissions_defaultsText',
  'docTypePermissions_perPage',
  'library_defaultsText',
  'library_permissionsPerItem',
];

/** The explanations: whole sentences, so a translation can never equal the English text. */
const EXPLANATIONS = TERMS.filter((term) => term.endsWith('defaultsText'));

/** The existing terms the block reuses as its title. */
const TITLES: ReadonlyArray<string> = ['contentRoot', 'library_root'];

describe('default permissions block terms in every language', () => {
  it('covers all 28 languages', () => {
    expect(languages.length).toBe(28);
  });

  for (const [path, module] of languages) {
    it(`${path} has them all`, () => {
      for (const key of [...TERMS, ...TITLES]) {
        const term = module.default.uap[key];
        expect(typeof term, `${path} ${key}`).toBe('string');
        expect((term as string).trim(), `${path} ${key}`).not.toBe('');
      }
    });

    it(`${path} calls "Not set" what the dialog of the default row calls it`, () => {
      // The dialog's choice reads "Not set (remove entry)"; the part before the bracket is the name.
      const notSet = (module.default.uap['virtualRootInherit'] as string).split(/[(（]/)[0]!.trim();
      expect(notSet).not.toBe('');
      for (const key of EXPLANATIONS) {
        expect(module.default.uap[key], `${path} ${key}`).toContain(notSet);
      }
    });

    if (path === './en.ts' || path === './en-us.ts') continue;
    it(`${path} translates the explanations`, () => {
      const english = en.uap as Record<string, unknown>;
      for (const key of EXPLANATIONS) {
        expect(module.default.uap[key], `${path} ${key}`).not.toBe(english[key]);
      }
    });
  }
});
