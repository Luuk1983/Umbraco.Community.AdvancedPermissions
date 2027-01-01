import { describe, expect, it } from 'vitest';
import en from './en.js';

/**
 * Everything the Create Menu Filter Editor and Viewer say must be translated in every language file. A missing term
 * shows up as its raw key, and an English sentence is easy to overlook in review.
 */

/** Every language file, loaded eagerly. The tests next to them are left out, or they would run here too. */
const locales = import.meta.glob<{ default: { uap: Record<string, unknown> } }>(['./*.ts', '!./*.test.ts'], { eager: true });

/** The language files as path and module pairs. */
const languages = Object.entries(locales);

const english = en.uap as Record<string, unknown>;

/** Every term that is new or got a new text, with how many placeholders it has. */
const TERMS: Readonly<Record<string, 0 | 1 | 2 | 3>> = {
  group_documentTypes: 0,
  menuItem_filterEditor: 0,
  menuItem_filterViewer: 0,
  help_docTypePermissions_description: 0,
  help_insertOptions_description: 0,
  docTypePermissions_menuLabel: 0,
  docTypePermissions_workspaceTitle: 0,
  docTypePermissions_insertOptionsMenuLabel: 0,
  docTypePermissions_auditTitle: 0,
  roleDefaultBehaviour: 1,
  createMenu_explanation: 0,
  createMenu_pickGroup: 0,
  createMenu_wholeSite: 0,
  createMenu_wholeSiteText: 0,
  createMenu_perPage: 0,
  createMenu_perPageText: 0,
  createMenu_column: 0,
  createMenu_default: 0,
  createMenu_defaultText: 0,
  createMenu_pageTypes: 0,
  createMenu_noTypes: 0,
  createMenu_moreTypes: 1,
  createMenu_edit: 1,
  createMenu_sidebarHeadline: 1,
  createMenu_notSetText: 0,
  createMenu_notSetTypeText: 0,
  createMenu_notSetSiteText: 0,
  createMenu_resultBelow: 1,
  createMenu_removeAll: 0,
  createMenu_discardBody: 0,
  createMenu_pageGone: 1,
  createMenu_viewerColumn: 0,
  createMenu_topLevel: 0,
  createMenu_more: 1,
  createMenu_hidden: 0,
  createMenu_nothingAllowed: 0,
  createMenu_noPermission: 0,
  createMenu_notChosen: 0,
  createMenu_pickSubject: 0,
  createMenu_whyHeadline: 2,
  createMenu_whyShown: 3,
  createMenu_whyHidden: 3,
};

/** The terms that are the name of a choice or a button, where another text has to use the same word. */
const QUOTES: ReadonlyArray<readonly [string, string]> = [
  ['createMenu_explanation', 'allow'],
  ['createMenu_explanation', 'deny'],
];

describe('terms of the create menu filter in every language', () => {
  it('covers all 28 languages, and every term of this screen', () => {
    expect(languages.length).toBe(28);
    expect(Object.keys(english).filter((key) => key.startsWith('createMenu_') && !(key in TERMS))).toEqual([]);
  });

  for (const [path, module] of languages) {
    const terms = module.default.uap as Record<string, string>;

    it(`${path} has them all, with their placeholders`, () => {
      for (const [key, placeholders] of Object.entries(TERMS)) {
        expect(terms[key], `${path} is missing ${key}`).toBeTypeOf('string');
        expect(terms[key]!.trim(), `${path} has an empty ${key}`).not.toBe('');
        for (const i of [0, 1, 2]) expect(terms[key]!.includes(`%${i}%`), `${path} ${key} %${i}%`).toBe(placeholders > i);
      }
    });

    it(`${path} calls the choices in the explanation what the buttons call them`, () => {
      for (const [text, choice] of QUOTES) {
        expect(terms[text]!.toLowerCase(), `${path} ${text}`).toContain(terms[choice]!.toLowerCase());
      }
    });

    it(`${path} gives each screen one name`, () => {
      expect(terms.docTypePermissions_menuLabel).toBe(terms.docTypePermissions_workspaceTitle);
      expect(terms.docTypePermissions_insertOptionsMenuLabel).toBe(terms.docTypePermissions_auditTitle);
    });

    if (/\/en(-us)?\.ts$/.test(path)) continue;
    it(`${path} translates them`, () => {
      for (const key of Object.keys(TERMS)) expect(terms[key], `${path} ${key}`).not.toBe(english[key]);
    });
  }

  it('says page type and not document type, except where it explains what Umbraco does', () => {
    for (const key of Object.keys(TERMS)) {
      if (key !== 'createMenu_explanation') expect(english[key], key).not.toMatch(/document type/i);
    }
  });
});
