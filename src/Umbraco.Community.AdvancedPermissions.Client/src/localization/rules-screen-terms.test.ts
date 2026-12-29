import { describe, expect, it } from 'vitest';
import en from './en.js';

/**
 * The sidebar with all permissions of a node, and the tree with only the nodes that have rules, must be
 * translated in every language file. A missing term shows up as its raw key, and an English sentence is
 * easy to overlook in review.
 */

/** Every language file, loaded eagerly. The tests next to them are left out, or they would run here too. */
const locales = import.meta.glob<{ default: { uap: Record<string, unknown> } }>(['./*.ts', '!./*.test.ts'], { eager: true });

/** The language files as path and module pairs. */
const languages = Object.entries(locales);

const english = en.uap as Record<string, unknown>;

/** The explanations and the sentences that say what a choice does, taken from English so that none is forgotten. */
const GENERATED: ReadonlyArray<string> = Object.keys(english)
  .filter((key) => /^(library_)?(rulesResult|verbHelp_|rulesNotSet.*Text|rulesOverrideText)/.test(key));

/** Whole sentences, so a translation can never equal the English text. */
const SENTENCES: ReadonlyArray<string> = [
  'permissionsPerPageText',
  'library_permissionsPerItemText',
  'rulesText',
  'library_rulesText',
  'rulesNone',
  'library_rulesNone',
  'rulesUnavailable',
  'rulesDiscardBody',
  ...GENERATED,
];

/** Every term the screen added. */
const TERMS: ReadonlyArray<string> = [
  ...SENTENCES,
  'rulesSame',
  'library_rulesSame',
  'rulesMeaning',
  'rulesHelp',
  'rulesHeadline',
  'rulesPermission',
  'rulesThisNode',
  'library_rulesThisNode',
  'rulesBelow',
  'library_rulesBelow',
  'rulesEverywhere',
  'library_rulesEverywhere',
  'rulesNotSet',
  'rulesRemove',
  'library_rulesRemove',
  'rulesEdit',
  'rulesOnly',
  'library_rulesOnly',
  'rulesAdd',
  'rulesNoneSet',
];

/** The terms that name something, and so need the placeholder for it. */
const WITH_PLACEHOLDER: ReadonlyArray<string> = [
  'rulesHeadline', 'rulesEdit', 'rulesNone', 'library_rulesNone', 'rulesMeaning', 'rulesHelp',
  ...TERMS.filter((key) => /rulesResultItem$/.test(key)),
];

/** The explanations name the columns of the table below them. */
const NAMES_COLUMNS: ReadonlyArray<readonly [string, string, string]> = [
  ['rulesText', 'rulesThisNode', 'rulesBelow'],
  ['library_rulesText', 'library_rulesThisNode', 'library_rulesBelow'],
];

describe('rules screen terms in every language', () => {
  it('names the place of a rule in the tree as the older dialogs do', () => {
    expect([english['rulesThisNode'], english['rulesBelow']]).toEqual(['This node', 'Descendants']);
    for (const key of Object.keys(english).filter((k) => /^(library_)?rules/.test(k) && k !== 'rulesTypeCreateText')) {
      expect(english[key], key).not.toMatch(/this (page|item|folder)|(pages|items) (below|inside)/i);
    }
  });

  it('covers all 28 languages', () => {
    expect(languages.length).toBe(28);
  });

  for (const [path, module] of languages) {
    const terms = module.default.uap as Record<string, string>;
    const isEnglish = /\/en(-us)?\.ts$/.test(path);

    it(`${path} has them all`, () => {
      for (const key of TERMS) {
        expect(terms[key], `${path} is missing ${key}`).toBeTypeOf('string');
        expect(terms[key]!.trim(), `${path} has an empty ${key}`).not.toBe('');
      }
    });

    it(`${path} keeps the placeholders`, () => {
      for (const key of TERMS) {
        expect(terms[key]!.includes('%0%'), `${path} ${key}`).toBe(WITH_PLACEHOLDER.includes(key));
        expect(terms[key]!.includes('%1%'), `${path} ${key}`).toBe(false);
      }
    });

    it(`${path} calls the columns the same in the explanation`, () => {
      for (const [text, ...columns] of NAMES_COLUMNS) {
        for (const column of columns) expect(terms[text]).toContain(terms[column]);
      }
    });

    if (!isEnglish) {
      it(`${path} translates the sentences`, () => {
        for (const key of SENTENCES) expect(terms[key], `${path} ${key}`).not.toBe(english[key]);
      });
    }
  }
});

describe('the explanation of Create Document Blueprint', () => {
  // Since Umbraco 19 the user also needs access to Document Blueprints. Umbraco 18 has no such access, so naming it
  // here would send somebody looking for a setting that doesn't exist.
  it.each(languages)('%s only says what the permission does', (_path, module) => {
    const text = String(module.default.uap['verbHelp_CreateBlueprint']);

    expect(text.match(/Document Blueprint|inhoudssjablo/g)).toHaveLength(1);
  });
});
