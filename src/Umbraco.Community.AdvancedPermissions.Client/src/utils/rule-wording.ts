/**
 * What a rule in the sidebar is about, which decides the words: a node that has descendants (or the default
 * permissions), a Library item, which has none, the nodes of one page type, or what is in the create menu.
 */
export type RuleSurface = 'node' | 'item' | 'type' | 'create';

/** The texts that replace a general one. */
const TEXTS: Readonly<Record<Exclude<RuleSurface, 'type'>, Readonly<Record<string, string>>>> = {
  node: { uap_previewPriorityBoth: 'uap_rulesResultOverride' },
  item: {
    uap_previewBothInherit: 'uap_library_rulesResultItemNone',
    uap_previewNodeOnly: 'uap_library_rulesResultItem',
    uap_previewPriorityBoth: 'uap_rulesResultOverride',
  },
  // A filter gives no permissions, so its texts speak of a rule.
  create: {
    // No more than that. What counts then is the default behaviour for a page type, and the pages above otherwise.
    uap_previewBothInherit: 'uap_rulesNotSet',
    uap_previewDescOnly: 'uap_createMenu_resultBelow',
    uap_previewPriorityBoth: 'uap_rulesResultOverride',
  },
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
 * Words a rule of the create menu filter: a sentence for a page, which has two choices, and only the choice for the
 * whole site, which has one.
 * @param term Looks up a localized text.
 * @returns The lookup.
 */
function wordedForCreate(term: (key: string, ...args: unknown[]) => string): (key: string, ...args: unknown[]) => string {
  const choiceOnly = wordedForType(term);
  let isWholeSite = false;
  return (key, ...args) => {
    // The override is described right after the rule it belongs to.
    if (key.startsWith('uap_previewVirtual')) isWholeSite = true;
    return isWholeSite ? choiceOnly(key, ...args) : term(TEXTS.create[key] ?? key, ...args);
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
  if (surface === 'create') return wordedForCreate(term);
  return (key, ...args) => term(TEXTS[surface][key] ?? key, ...args);
}
