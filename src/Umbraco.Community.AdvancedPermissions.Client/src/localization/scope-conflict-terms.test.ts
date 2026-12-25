import { describe, expect, it } from 'vitest';

/**
 * The scope dialog's conflict warning must be translated in every language file. A missing term shows
 * up as its raw key, in a warning that keeps Apply locked until somebody understands it.
 */

/** Every language file, loaded eagerly. */
const locales = import.meta.glob<{ default: { uap: Record<string, unknown> } }>('./*.ts', { eager: true });

/** The terms, and whether each names the stored value in a `%0%` placeholder. */
const TERMS: ReadonlyArray<readonly [key: string, takesValue: boolean]> = [
  ['scopeConflictTitle', false],
  ['scopeConflictStored', true],
  ['scopeConflictHint', false],
  ['scopeConflictUseStored', false],
  ['scopeConflictKeepMine', false],
  ['scopeConflictKeeping', true],
];

describe('scope dialog conflict terms in every language', () => {
  for (const [path, module] of Object.entries(locales)) {
    if (path.endsWith('.test.ts')) continue;
    it(`${path} has them all`, () => {
      for (const [key, takesValue] of TERMS) {
        const term = module.default.uap[key];
        expect(typeof term, `${path} ${key}`).toBe('string');
        expect((term as string).trim(), `${path} ${key}`).not.toBe('');
        expect((term as string).includes('%0%'), `${path} ${key}`).toBe(takesValue);
      }
    });
  }
});
