import { describe, expect, it } from 'vitest';
import en from './en.js';

/**
 * Everything the screens say about rules for one page type must be translated in every language file. A missing
 * term shows up as its raw key, and an English sentence is easy to overlook in review.
 */

/** Every language file, loaded eagerly. The tests next to them are left out, or they would run here too. */
const locales = import.meta.glob<{ default: { uap: Record<string, unknown> } }>(['./*.ts', '!./*.test.ts'], { eager: true });

/** The language files as path and module pairs. */
const languages = Object.entries(locales);

const english = en.uap as Record<string, unknown>;

/** Every term, with how many placeholders it has. */
const TERMS: Readonly<Record<string, 0 | 1 | 2>> = {
  rulesAppliesTo: 0,
  rulesOnPage: 1,
  rulesForEveryPage: 0,
  library_rulesForEveryItem: 0,
  rulesAllTypes: 0,
  library_rulesAllTypes: 0,
  rulesOnlyType: 1,
  rulesPagesOfType: 1,
  rulesAddType: 0,
  rulesTypeText: 2,
  rulesTypeDefaultText: 1,
  rulesTypeNotSetText: 1,
  rulesTypeHint: 2,
  rulesTypeDefaultHint: 1,
  rulesTypeSortText: 0,
  rulesTypeCreateText: 1,
  rulesTypeGone: 1,
  rulesRemoveType: 1,
  rulesRemoveAllTypes: 0,
  rulesMeans: 2,
  rulesSameText: 0,
  reasoningGaveWay: 0,
  library_rulesSameText: 0,
  roleOnlyType: 2,
};

/** The explanations that quote a choice, with the term of that choice. */
const QUOTES: ReadonlyArray<readonly [string, string]> = [
  ['rulesTypeNotSetText', 'rulesNotSet'],
  ['rulesSameText', 'rulesSame'],
  ['library_rulesSameText', 'library_rulesSame'],
];

describe('terms about rules for one page type in every language', () => {
  it('covers all 28 languages', () => {
    expect(languages.length).toBe(28);
  });

  for (const [path, module] of languages) {
    const terms = module.default.uap as Record<string, string>;

    it(`${path} has them all, with their placeholders`, () => {
      for (const [key, placeholders] of Object.entries(TERMS)) {
        expect(terms[key], `${path} is missing ${key}`).toBeTypeOf('string');
        expect(terms[key]!.trim(), `${path} has an empty ${key}`).not.toBe('');
        expect(terms[key]!.includes('%0%'), `${path} ${key}`).toBe(placeholders > 0);
        expect(terms[key]!.includes('%1%'), `${path} ${key}`).toBe(placeholders > 1);
      }
    });

    it(`${path} calls the choices in the explanations what the buttons call them`, () => {
      for (const [text, choice] of QUOTES) expect(terms[text], `${path} ${text}`).toContain(terms[choice]);
    });

    if (/\/en(-us)?\.ts$/.test(path)) continue;
    it(`${path} translates them`, () => {
      for (const key of Object.keys(TERMS)) expect(terms[key], `${path} ${key}`).not.toBe(english[key]);
    });
  }

  it('says page type and not document type, which is what the screens call it', () => {
    for (const key of Object.keys(TERMS)) expect(english[key]).not.toMatch(/document type/i);
  });
});
