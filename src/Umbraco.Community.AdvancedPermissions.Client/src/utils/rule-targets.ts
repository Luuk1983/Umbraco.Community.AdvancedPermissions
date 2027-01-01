import { EMPTY_SET_STAMP } from '../doc-type-permissions/doc-type-concurrency.js';
import { DEFAULT_BEHAVIOUR_KEY } from '../models/doc-type-permission.models.js';
import type { PermissionEntry } from '../models/permission.models.js';
import { keepHeld } from './rule-rows.js';

/**
 * Splits a target in its two parts. Not the `|` of the conflict flags, which are a target and a permission.
 */
const SEPARATOR = '~';

/**
 * Names what a rule is about: a page (its general rule), or a page and a document type (the rule for the
 * pages of that type below it). Unsaved changes, conflicts and stamps are all kept per target.
 * @param nodeKey The local key of the page, or of the default permissions.
 * @param contentTypeKey The document type, or null for the general rule.
 * @returns The target. For a general rule that is the key of the page itself.
 */
export function targetKey(nodeKey: string, contentTypeKey: string | null): string {
  // Lower case, because the key comes from the server and from Umbraco's picker.
  return contentTypeKey === null ? nodeKey : `${nodeKey}${SEPARATOR}${contentTypeKey.toLowerCase()}`;
}

/**
 * Takes a target apart again.
 * @param target The target.
 * @returns The page and the document type.
 */
export function parseTargetKey(target: string): { nodeKey: string; contentTypeKey: string | null } {
  const [nodeKey = '', contentTypeKey = null] = target.split(SEPARATOR);
  return { nodeKey, contentTypeKey };
}

/**
 * Whether a permission can be set for one document type. Umbraco checks Sort on the page above and on every page
 * that is sorted, so a rule for one type would fail as soon as another type is among them.
 * @param verb The permission.
 * @returns `false` for Sort.
 */
export function canLimitToType(verb: string): boolean {
  return verb !== 'Umb.Document.Sort';
}

/** A rule for one document type, with what is stored for it. */
export interface TypeRule {
  /** What it is about; see {@link targetKey}. */
  target: string;
  /** The local key of the page it is on. */
  nodeKey: string;
  /** The document type. */
  contentTypeKey: string;
  /** The name of the document type. */
  name: string;
  /** The icon of the document type, if it has one. */
  icon: string | null;
  /** The stored entries, with the ordinary permissions. */
  entries: PermissionEntry[];
  /** The concurrency stamp of the entries. */
  stamp: string;
}

/**
 * Gives the rules for one document type on a page, in the order they are shown.
 * @param rules The rules of every page.
 * @param nodeKey The local key of the page.
 * @returns The rules, by the name of the document type.
 */
export function typeRulesOf(rules: ReadonlyArray<TypeRule>, nodeKey: string): TypeRule[] {
  return rules
    .filter((rule) => rule.nodeKey === nodeKey)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/**
 * Starts a rule that is not stored yet. Its stamp is that of a rule without entries, so that a save is
 * refused when somebody else made the same rule in the meantime.
 * @param nodeKey The local key of the page.
 * @param type The document type.
 * @returns The rule, with nothing set.
 */
export function newTypeRule(nodeKey: string, type: { key: string; name: string; icon: string | null }): TypeRule {
  return {
    target: targetKey(nodeKey, type.key),
    nodeKey,
    contentTypeKey: type.key,
    name: type.name,
    icon: type.icon,
    entries: [],
    stamp: EMPTY_SET_STAMP,
  };
}

/**
 * Makes sure the editor has a rule in which the user set something. It may not: the rule is new, or somebody else
 * removed it while the user was working on it. In both cases nothing is stored for it now.
 * @param rules The rules the editor has.
 * @param rule The rule as the user saw it.
 * @returns The rules with it, or the same ones when it was there.
 */
export function includeTypeRule(rules: ReadonlyArray<TypeRule>, rule: TypeRule): ReadonlyArray<TypeRule> {
  if (rules.some((r) => r.target === rule.target)) return rules;
  return [...rules, { ...rule, entries: [], stamp: EMPTY_SET_STAMP }];
}

/**
 * Adds the rule the user is only just adding to the ones shown on its page. A colleague may have saved one for the
 * same document type while the user was picking it. Then theirs is shown, with what is stored in it.
 * @param shown The rules that are shown.
 * @param added The rule that is being added, or null when there is none.
 * @returns The rules, each once.
 */
export function includeAddedRule(shown: ReadonlyArray<TypeRule>, added: TypeRule | null): ReadonlyArray<TypeRule> {
  if (added === null || shown.some((rule) => rule.target === added.target)) return shown;
  return [...shown, added];
}

/**
 * Adds the rules an editor can't do without to a freshly read list: one with unsaved work has to stay, or a
 * save would skip the work without saying so. The server doesn't return a rule somebody else removed, nor a
 * new one that was never saved.
 * @param fresh The rules as just read.
 * @param known The rules the editor knew already.
 * @param holdsWork Whether the editor holds unsaved work for a target.
 * @returns The fresh rules, followed by the missing ones with the entries and stamp they had.
 */
export function retainTypeRules(
  fresh: ReadonlyArray<TypeRule>,
  known: ReadonlyArray<TypeRule>,
  holdsWork: (target: string) => boolean,
): TypeRule[] {
  const present = new Set(fresh.map((rule) => rule.target));
  return [...fresh, ...known.filter((rule) => !present.has(rule.target) && holdsWork(rule.target))];
}

/**
 * Finds the unsaved work that can't be saved any more, because its document type was deleted. The server refuses
 * such a rule, and with it the whole save. The default behaviour of the create menu belongs to no document type and
 * never goes.
 * @param rules The rules the editor has.
 * @param typeKeys The document types there are.
 * @param holdsWork Whether the editor holds unsaved work for a target.
 * @returns The rules with work of which the document type is gone.
 */
export function workOnDeletedTypes(
  rules: ReadonlyArray<TypeRule>,
  typeKeys: ReadonlyArray<string>,
  holdsWork: (target: string) => boolean,
): TypeRule[] {
  const existing = new Set([...typeKeys.map((key) => key.toLowerCase()), DEFAULT_BEHAVIOUR_KEY]);
  return rules.filter((rule) => !existing.has(rule.contentTypeKey.toLowerCase()) && holdsWork(rule.target));
}

/**
 * Finds the unsaved work on pages that were deleted, are in the recycle bin or can't be seen any more. The server
 * refuses such a rule, and with it the whole save.
 * @param rules The rules the editor has.
 * @param asked The pages the server was asked for. Work on another page began after that.
 * @param present The pages it gave.
 * @param holdsWork Whether the editor holds unsaved work for a target.
 * @returns The rules with work of which the page is gone.
 */
export function workOnGonePages(
  rules: ReadonlyArray<TypeRule>,
  asked: ReadonlyArray<string>,
  present: ReadonlyArray<string>,
  holdsWork: (target: string) => boolean,
): TypeRule[] {
  const gone = new Set(asked.filter((key) => !present.includes(key)));
  return rules.filter((rule) => gone.has(rule.nodeKey) && holdsWork(rule.target));
}

/**
 * Takes over a fresh list of rules, except for what is in the ones the editor knows: comparing those entries
 * with the fresh ones is what tells whether somebody else changed something. The caller does that next.
 * @param fresh The rules as just read.
 * @param known The rules the editor knew already.
 * @param holdsWork Whether the editor holds unsaved work for a target.
 * @returns The new list.
 */
export function adoptTypeRules(
  fresh: ReadonlyArray<TypeRule>,
  known: ReadonlyArray<TypeRule>,
  holdsWork: (target: string) => boolean,
): TypeRule[] {
  const byTarget = new Map(known.map((rule) => [rule.target, rule]));
  const held = keepHeld(fresh.map((rule) => ({ ...rule, key: rule.target })), (target) => byTarget.get(target) ?? null)
    .map(({ key: _key, ...rule }) => rule);
  return retainTypeRules(held, known, holdsWork);
}
