import type { CellEntry } from '../live/conflict.js';
import type { BatchSaveDocTypeNode, CreateRule } from '../models/doc-type-permission.models.js';
import { DEFAULT_BEHAVIOUR_KEY } from '../models/doc-type-permission.models.js';
import type { PendingVerbEntries } from '../utils/compose-entries.js';
import { chooseNode, clearDraft, isDraftEmpty, type RuleDraft } from '../utils/rule-draft.js';
import { targetKey, typeRulesOf, type TypeRule } from '../utils/rule-targets.js';

export { DEFAULT_BEHAVIOUR_KEY };

/** The permission a create rule is stored under. */
export const CREATE_VERB = 'Umb.Document.CreateOfType';

/** From this many page types on, the ones of a page are folded. */
const FOLD_FROM = 8;

/** How many page types are left when they are folded. */
const SHOWN_WHEN_FOLDED = 6;

/**
 * Whether a rule is the default behaviour rather than a rule for a document type.
 * @param contentTypeKey The key the rule is stored under.
 * @returns `true` for the default behaviour.
 */
export function isDefaultBehaviour(contentTypeKey: string): boolean {
  return contentTypeKey.toLowerCase() === DEFAULT_BEHAVIOUR_KEY;
}

/**
 * Whether a rule is the default behaviour of the whole site, where "nothing set" and a plain Allow do exactly the
 * same: no other user group's answer ever loses to a plain Allow there. The screen only knows the Allow, the
 * server only the nothing.
 * @param rule The rule.
 * @param isWholeSite Whether the rule is for the whole site.
 * @returns `true` when it is.
 */
function isSiteDefault(rule: Pick<TypeRule, 'contentTypeKey'>, isWholeSite: boolean): boolean {
  return isWholeSite && isDefaultBehaviour(rule.contentTypeKey);
}

/**
 * Whether an entry is an Allow without a priority override.
 * @param entry The entry.
 * @returns `true` when it is.
 */
function isPlainAllow(entry: CellEntry): boolean {
  return entry.state === 'Allow' && !entry.isPriorityOverride;
}

/**
 * Turns a create rule as the server gives it into a rule as the editors keep them.
 *
 * A plain Allow stored as the default behaviour of the whole site is read as nothing. This editor never stores
 * one, and the two would otherwise look like a change.
 * @param rule The rule from the server.
 * @param localNodeKey The key the editor knows its page by.
 * @returns The rule. The default behaviour has no name.
 */
export function toTypeRule(rule: CreateRule, localNodeKey: string): TypeRule {
  const reduce = isSiteDefault(rule, localNodeKey === 'virtual-root');
  return {
    target: targetKey(localNodeKey, rule.contentTypeKey),
    nodeKey: localNodeKey,
    contentTypeKey: rule.contentTypeKey,
    name: rule.name ?? '',
    icon: rule.icon,
    entries: reduce ? rule.entries.filter((entry) => entry.verb !== CREATE_VERB || !isPlainAllow(entry)) : rule.entries,
    // Of what is really stored: the save compares with that.
    stamp: rule.stamp,
  };
}

/**
 * What the screen shows for a rule.
 * @param rule The rule.
 * @param isWholeSite Whether it is for the whole site.
 * @param entries Its entries, stored or not saved yet.
 * @returns The same entries, but an Allow for a default behaviour of the whole site without any.
 */
export function shownEntries(
  rule: Pick<TypeRule, 'contentTypeKey'>,
  isWholeSite: boolean,
  entries: ReadonlyArray<CellEntry>,
): ReadonlyArray<CellEntry> {
  if (entries.length > 0 || !isSiteDefault(rule, isWholeSite)) return entries;
  return [{ state: 'Allow', scope: 'ThisNodeAndDescendants', isPriorityOverride: false }];
}

/**
 * What to store for what was chosen on the screen; the inverse of {@link shownEntries}.
 * @param rule The rule.
 * @param isWholeSite Whether it is for the whole site.
 * @param entries The chosen entries.
 * @returns The same entries, but none for a plain Allow as the default behaviour of the whole site.
 */
export function storedEntries(
  rule: Pick<TypeRule, 'contentTypeKey'>,
  isWholeSite: boolean,
  entries: PendingVerbEntries,
): PendingVerbEntries {
  return isSiteDefault(rule, isWholeSite) ? entries.filter((entry) => !isPlainAllow(entry)) : entries;
}

/**
 * Whether nothing is set in a rule that is being edited.
 * @param draft The choices.
 * @param isDefaultOfSite Whether it is the default behaviour of the whole site, where a plain Allow is nothing.
 * @returns `true` when there is nothing to remove.
 */
export function hasNothingSet(draft: RuleDraft, isDefaultOfSite: boolean): boolean {
  const choice = draft.get(CREATE_VERB)?.choice;
  return isDefaultOfSite ? choice?.nodeState === 'allow' && !choice.nodeOverride : isDraftEmpty(draft);
}

/**
 * Takes the choices of a rule away.
 * @param draft The choices.
 * @param isDefaultOfSite Whether it is the default behaviour of the whole site, which goes back to Allow.
 * @returns The new choices, or the same ones when nothing was set.
 */
export function clearCreateDraft(draft: RuleDraft, isDefaultOfSite: boolean): RuleDraft {
  if (hasNothingSet(draft, isDefaultOfSite)) return draft;
  const cleared = clearDraft(draft);
  return isDefaultOfSite ? chooseNode(cleared, CREATE_VERB, 'allow') : cleared;
}

/**
 * Works out the rows of a page: its default behaviour when that is set, then the page types with a rule by name.
 * With more than seven of those only the first six are shown, until the user unfolds them. A rule the user is
 * working on is always shown.
 * @param rules The rules of every page.
 * @param nodeKey The local key of the page.
 * @param unfolded Whether the user unfolded the page.
 * @param holdsWork Whether the editor holds an unsaved change or a conflict for a target.
 * @returns The rows, and how many page types are not among them.
 */
export function rowsOfPage(
  rules: ReadonlyArray<TypeRule>,
  nodeKey: string,
  unfolded: boolean,
  holdsWork: (target: string) => boolean,
): { rows: TypeRule[]; more: number } {
  const shown = typeRulesOf(rules, nodeKey)
    .filter((rule) => rule.entries.some((entry) => entry.verb === CREATE_VERB) || holdsWork(rule.target));
  const byDefault = shown.filter((rule) => isDefaultBehaviour(rule.contentTypeKey));
  const types = shown.filter((rule) => !isDefaultBehaviour(rule.contentTypeKey));
  const kept = unfolded || types.length < FOLD_FROM
    ? types
    : types.filter((rule, i) => i < SHOWN_WHEN_FOLDED || holdsWork(rule.target));

  return { rows: [...byDefault, ...kept], more: types.length - kept.length };
}

/**
 * Describes the save of one rule. The save replaces everything stored for the page, user group and document type,
 * so what another package stored there is sent along unchanged.
 * @param rule The rule as it was read.
 * @param apiNodeKey The key the server knows the page by.
 * @param roleAlias The user group.
 * @param entries What to store; empty to remove the rule.
 * @returns The part of the save.
 */
export function toSaveNode(
  rule: TypeRule,
  apiNodeKey: string,
  roleAlias: string,
  entries: PendingVerbEntries,
): BatchSaveDocTypeNode {
  return {
    nodeKey: apiNodeKey,
    roleAlias,
    contentTypeKey: rule.contentTypeKey,
    entries: [
      ...rule.entries
        .filter((entry) => entry.verb !== CREATE_VERB)
        .map(({ verb, state, scope, isPriorityOverride }) => ({ verb, state, scope, isPriorityOverride })),
      ...entries.map(({ state, scope, isPriorityOverride }) => ({ verb: CREATE_VERB, state, scope, isPriorityOverride })),
    ],
    // An empty stamp stands for "not known" and would never match; without one the server skips the check.
    expectedStamp: rule.stamp === '' ? undefined : rule.stamp,
  };
}
