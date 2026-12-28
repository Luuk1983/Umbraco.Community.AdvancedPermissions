/** What a rule in the sidebar is about, which decides the words for "here" and "below". */
export type RuleSurface = 'page' | 'folder' | 'item' | 'defaults' | 'type';

/** The texts for a page, by the general text they replace. */
const PAGE: Readonly<Record<string, string>> = {
  uap_previewBothInherit: 'uap_rulesResultNone',
  uap_previewUniform: 'uap_rulesResultBoth',
  uap_previewNodeOnly: 'uap_rulesResultHere',
  uap_previewDescOnly: 'uap_rulesResultBelow',
  uap_previewSplit: 'uap_rulesResultSplit',
  uap_previewPriorityBoth: 'uap_rulesResultOverride',
  uap_previewPriorityNode: 'uap_rulesResultOverrideHere',
  uap_previewPriorityDesc: 'uap_rulesResultOverrideBelow',
};

/** The same for a folder in the Library. */
const FOLDER: Readonly<Record<string, string>> = {
  uap_previewBothInherit: 'uap_library_rulesResultNone',
  uap_previewUniform: 'uap_library_rulesResultBoth',
  uap_previewNodeOnly: 'uap_library_rulesResultHere',
  uap_previewDescOnly: 'uap_library_rulesResultBelow',
  uap_previewSplit: 'uap_library_rulesResultSplit',
  uap_previewPriorityBoth: 'uap_rulesResultOverride',
  uap_previewPriorityNode: 'uap_library_rulesResultOverrideHere',
  uap_previewPriorityDesc: 'uap_library_rulesResultOverrideBelow',
};

/** The texts per kind of node. An item has nothing below it, and the defaults keep the general texts. */
const TEXTS: Readonly<Record<Exclude<RuleSurface, 'type'>, Readonly<Record<string, string>>>> = {
  page: PAGE,
  folder: FOLDER,
  item: {
    uap_previewBothInherit: 'uap_library_rulesResultItemNone',
    uap_previewNodeOnly: 'uap_library_rulesResultItem',
    uap_previewPriorityBoth: 'uap_rulesResultOverride',
  },
  defaults: { uap_previewPriorityBoth: 'uap_rulesResultOverride' },
};

/**
 * Words a rule for one page type. It has a single choice and nothing to tell apart, so naming the choice says
 * it all, below a page and in the default permissions alike.
 * @param term Looks up a localized text.
 * @returns A lookup that gives the choice instead of a sentence.
 */
function wordedForType(term: (key: string, ...args: unknown[]) => string): (key: string, ...args: unknown[]) => string {
  return (key, ...args) => {
    if (key === 'uap_previewVirtualInherit' || key === 'uap_previewElementFolderInherit') return term('uap_rulesNotSet');
    if (key === 'uap_previewVirtualSet' || key === 'uap_previewElementFolderSet') return String(args[0]);
    if (key === 'uap_previewPriorityBoth') return `(${term('uap_priorityOverride')})`;
    return term(key, ...args);
  };
}

/**
 * Makes `describeScopeState` speak in the words of the sidebar's columns ("this page", "pages below")
 * instead of the general ones ("node", "descendants").
 * @param surface What the permissions belong to.
 * @param term Looks up a localized text.
 * @returns A lookup that swaps in the matching text.
 */
export function wordedFor(
  surface: RuleSurface,
  term: (key: string, ...args: unknown[]) => string,
): (key: string, ...args: unknown[]) => string {
  if (surface === 'type') return wordedForType(term);
  return (key, ...args) => term(TEXTS[surface][key] ?? key, ...args);
}
