/**
 * What a rule in the sidebar is about, which decides the words: a node that has descendants (or the default
 * permissions), or the nodes of one page type.
 */
export type RuleSurface = 'node' | 'type';

/** The texts that replace a general one. */
const TEXTS: Readonly<Record<Exclude<RuleSurface, 'type'>, Readonly<Record<string, string>>>> = {
  node: { uap_previewPriorityBoth: 'uap_rulesResultOverride' },
};

/**
 * Words a rule for one page type. It has a single choice and nothing to tell apart, so naming the choice says
 * it all, below a page and in the default permissions alike.
 * @param term Looks up a localized text.
 * @returns A lookup that gives the choice instead of a sentence.
 */
function wordedForType(term: (key: string, ...args: unknown[]) => string): (key: string, ...args: unknown[]) => string {
  return (key, ...args) => {
    if (key === 'uap_previewVirtualInherit' || key === 'uap_previewBothInherit') return term('uap_rulesNotSet');
    if (key === 'uap_previewVirtualSet' || key === 'uap_previewDescOnly') return String(args[0]);
    if (key === 'uap_previewPriorityBoth') return `(${term('uap_priorityOverride')})`;
    return term(key, ...args);
  };
}

/**
 * Lets `describeScopeState` say what fits the kind of rule, where the general sentence doesn't.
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
