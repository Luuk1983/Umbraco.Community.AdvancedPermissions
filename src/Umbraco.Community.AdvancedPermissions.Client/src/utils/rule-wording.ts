/** What the sidebar shows the permissions of, which decides the words for "here" and "below". */
export type RuleSurface = 'page' | 'defaults';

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

/** The texts per kind of node. The defaults keep the general texts. */
const TEXTS: Readonly<Record<RuleSurface, Readonly<Record<string, string>>>> = {
  page: PAGE,
  defaults: { uap_previewPriorityBoth: 'uap_rulesResultOverride' },
};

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
  return (key, ...args) => term(TEXTS[surface][key] ?? key, ...args);
}
