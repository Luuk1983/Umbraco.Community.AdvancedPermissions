import type { CellEntry } from '../live/conflict.js';
import {
  canApplyDraft,
  createDraft,
  draftChanges,
  isDraftTouched,
  observeDraft,
  type DraftSeed,
  type RuleChange,
  type RuleDraft,
} from './rule-draft.js';

/**
 * The rules of one page in the sidebar: a draft per target (see `rule-targets`), the general rule and one per
 * page type. What happens within a rule is up to `rule-draft`. Immutable: every function here returns a new one,
 * or the same one when nothing changed.
 */
export type RulesDraft = ReadonlyMap<string, RuleDraft>;

/** The changes to one rule. */
export interface RuleChanges {
  /** What the rule is about. */
  target: string;
  /** The permissions that were changed; never empty. */
  changes: RuleChange[];
}

/**
 * Starts the drafts of a page.
 * @param rules The rules, each with what it starts from.
 * @returns The drafts.
 */
export function createRules(rules: ReadonlyArray<{ target: string; seeds: ReadonlyArray<DraftSeed> }>): RulesDraft {
  return new Map(rules.map(({ target, seeds }) => [target, createDraft(seeds)]));
}

/**
 * Adds a rule. As long as nothing is chosen in it, it is no change.
 * @param rules The drafts.
 * @param target What the rule is about.
 * @param seeds What it starts from.
 * @returns The new drafts, or the same ones when the rule was there already.
 */
export function addRule(rules: RulesDraft, target: string, seeds: ReadonlyArray<DraftSeed>): RulesDraft {
  return rules.has(target) ? rules : new Map(rules).set(target, createDraft(seeds));
}

/**
 * Changes one rule.
 * @param rules The drafts.
 * @param target What the rule is about.
 * @param change Works out the new draft of the rule.
 * @returns The new drafts, or the same ones.
 */
export function updateRule(rules: RulesDraft, target: string, change: (draft: RuleDraft) => RuleDraft): RulesDraft {
  const draft = rules.get(target);
  if (!draft) return rules;
  const next = change(draft);
  return next === draft ? rules : new Map(rules).set(target, next);
}

/**
 * Takes in a fresh read of all rules of the page. A rule that isn't among them has nothing stored: somebody
 * removed it, or it was only just added here. One that is stored but unknown here is left out; adding it takes a
 * name.
 * @param rules The drafts.
 * @param stored What is stored now, by target and permission.
 * @returns The new drafts, or the same ones when the read brought nothing new.
 */
export function observeRules(
  rules: RulesDraft,
  stored: ReadonlyMap<string, ReadonlyMap<string, ReadonlyArray<CellEntry>>>,
): RulesDraft {
  let next = rules;
  for (const target of rules.keys()) {
    next = updateRule(next, target, (draft) =>
      observeDraft(draft, stored.get(target) ?? new Map([...draft.keys()].map((verb) => [verb, []]))));
  }
  return next;
}

/**
 * Whether a change by somebody else to this rule waits for a decision.
 * @param rules The drafts.
 * @param target What the rule is about.
 * @returns `true` when it does.
 */
export function waitsForDecision(rules: RulesDraft, target: string): boolean {
  const draft = rules.get(target);
  return draft !== undefined && !canApplyDraft(draft);
}

/**
 * Whether the rules may be applied: not while any of them waits for a decision.
 * @param rules The drafts.
 * @returns `true` when they may.
 */
export function canApplyRules(rules: RulesDraft): boolean {
  return [...rules.values()].every(canApplyDraft);
}

/**
 * Whether anything was chosen in any rule since the sidebar opened.
 * @param rules The drafts.
 * @returns `true` when closing would lose something.
 */
export function areRulesTouched(rules: RulesDraft): boolean {
  return [...rules.values()].some(isDraftTouched);
}

/**
 * What was changed here, per rule.
 * @param rules The drafts.
 * @returns The changes, without the rules that have none.
 */
export function rulesChanges(rules: RulesDraft): RuleChanges[] {
  return [...rules]
    .map(([target, draft]) => ({ target, changes: draftChanges(draft) }))
    .filter(({ changes }) => changes.length > 0);
}
