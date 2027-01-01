import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import { describeScopeState } from '../../utils/describe-scope-state.js';
import {
  chooseDesc,
  chooseNode,
  followNode,
  toggleDescOverride,
  toggleNodeOverride,
  type DraftCell,
  type RuleDraft,
} from '../../utils/rule-draft.js';
import { wordedFor, type RuleSurface } from '../../utils/rule-wording.js';
import { isSingleChoice, scopeStateFromEntries, type TriState } from '../../utils/scope-dialog-state.js';

/** One of the two columns with choices. */
export type RuleSide = 'node' | 'desc';

/** Looks up a localized text. */
type Term = (key: string, ...args: unknown[]) => string;

/** The choices, in the order they are shown, with the localization key of their label. */
const CHOICES: ReadonlyArray<{ state: TriState; label: string }> = [
  { state: 'inherit', label: 'uap_rulesNotSet' },
  { state: 'allow', label: 'uap_allow' },
  { state: 'deny', label: 'uap_deny' },
];

/** What the choices of one side are rendered from. */
export interface RuleChoicesInput {
  /** The permission. */
  verb: string;
  /** What is chosen for, as a screen reader should say it. */
  name: string;
  /** The heading of the column. */
  heading: string;
  /** The label of the choice that lets what is below follow the node. */
  sameLabel: string;
  /** The state of the permission. */
  cell: DraftCell;
  /** The side. */
  side: RuleSide;
  /** Whether "Not set" is no choice here. */
  alwaysSet?: boolean;
  /** Looks up a localized text. */
  term: Term;
  /** Changes the rule. */
  change: (change: (draft: RuleDraft) => RuleDraft) => void;
}

/**
 * Renders one side of a permission: its choices and its priority override. Styled by `ruleChoiceStyles`.
 * @param input What to render.
 * @returns The choices.
 */
export function renderRuleChoices(input: RuleChoicesInput): TemplateResult {
  const { verb, name, heading, sameLabel, cell, side, alwaysSet, term, change } = input;
  const { layout, choice } = cell;
  // Where there is one choice it is kept as the node's, whichever column it is shown in.
  const own = side === 'node' || isSingleChoice(layout);
  const follows = !own && choice.sameAsNode;
  const chosen = own ? choice.nodeState : choice.descState;
  const override = own ? choice.nodeOverride : choice.descOverride;
  const label = `${name}, ${heading}`;
  const overrideLabel = term('uap_priorityOverride');

  return html`
    <div class="side" data-heading=${heading}>
      <div class="choices" role="group" aria-label=${label}>
        ${own
          ? nothing
          : html`<button
              type="button"
              class="choice inherit"
              data-label=${sameLabel}
              aria-pressed=${follows ? 'true' : 'false'}
              @click=${() => change((d) => followNode(d, verb))}>
              ${sameLabel}
            </button>`}
        ${CHOICES.filter(({ state }) => !alwaysSet || state !== 'inherit').map(({ state, label: key }) => html`
          <button
            type="button"
            class="choice ${state}"
            data-label=${term(key)}
            aria-pressed=${!follows && chosen === state ? 'true' : 'false'}
            @click=${() => change((d) => (own ? chooseNode : chooseDesc)(d, verb, state))}>
            ${term(key)}
          </button>
        `)}
      </div>
      <button
        type="button"
        class="override"
        aria-pressed=${override ? 'true' : 'false'}
        aria-label="${label}: ${overrideLabel}"
        title=${term('uap_rulesOverrideText')}
        ?hidden=${follows || chosen === 'inherit'}
        @click=${() => change((d) => (own ? toggleNodeOverride : toggleDescOverride)(d, verb))}>
        <umb-icon name="icon-flag" aria-hidden="true"></umb-icon>
        <span data-label=${overrideLabel}>${overrideLabel}</span>
      </button>
    </div>
  `;
}

/** What the news about somebody else's change is rendered from. */
export interface RuleConflictInput {
  /** Decides the wording of what is stored. */
  surface: RuleSurface;
  /** The state of the permission. */
  cell: DraftCell;
  /** Looks up a localized text. */
  term: Term;
  /** Takes over what is stored. */
  useStored: () => void;
  /** Keeps the user's own choice. */
  keepMine: () => void;
}

/**
 * Renders the news that somebody else changed a permission: the choice to make, and afterwards, if the user kept
 * their own, a reminder of what applying replaces. Styled by `ruleChoiceStyles`.
 * @param input What to render.
 * @returns The warning, or nothing when there is no such news.
 */
export function renderRuleConflict({ surface, cell, term: plain, useStored, keepMine }: RuleConflictInput): TemplateResult | typeof nothing {
  const { status, stored } = cell.open;
  if (status === 'current' || stored === undefined) return nothing;

  const term = wordedFor(surface, plain);
  const storedText = describeScopeState(scopeStateFromEntries(stored, cell.layout), cell.layout, term);

  if (status === 'keeping') {
    // Nothing is replaced when both people picked the same value.
    if (storedText === describeScopeState(cell.choice, cell.layout, term)) return nothing;
    return html`<p class="conflict-note">${term('uap_scopeConflictKeeping', storedText)}</p>`;
  }

  return html`
    <div class="conflict" role="alert">
      <uui-icon class="conflict-icon" name="icon-alert" aria-hidden="true"></uui-icon>
      <div>
        <p class="conflict-title">${term('uap_scopeConflictTitle')}</p>
        <p>${term('uap_scopeConflictStored', storedText)}</p>
        <p>${term('uap_scopeConflictHint')}</p>
        <div class="conflict-actions">
          <uui-button look="primary" compact label=${term('uap_scopeConflictUseStored')} @click=${useStored}></uui-button>
          <uui-button look="outline" compact label=${term('uap_scopeConflictKeepMine')} @click=${keepMine}></uui-button>
        </div>
      </div>
    </div>
  `;
}

/** Styles for {@link renderRuleChoices} and {@link renderRuleConflict}. */
export const ruleChoiceStyles = css`
  .side { display: flex; align-items: center; gap: var(--uui-size-space-2); }
  .choices {
    display: inline-flex;
    border: 1px solid var(--uui-color-border-standalone);
    border-radius: var(--uui-border-radius);
    overflow: hidden;
  }
  button { font: inherit; cursor: pointer; }
  .choice {
    padding: 3px 8px;
    border: none;
    border-left: 1px solid var(--uui-color-border-standalone);
    background: var(--uui-color-surface);
    color: var(--uui-color-text-alt);
    white-space: nowrap;
  }
  .choice:first-child { border-left: none; }
  /* Keeps room for the bold text, so that nothing moves when a choice is made. */
  :is(.choice, .override span)::after {
    content: attr(data-label);
    display: block;
    height: 0;
    overflow: hidden;
    visibility: hidden;
    font-weight: bold;
  }
  .choice:hover { background: var(--uui-color-surface-emphasis); color: var(--uui-color-text); }
  .choice[aria-pressed='true'] { font-weight: bold; }
  .choice.inherit[aria-pressed='true'] { background: var(--uui-color-surface-alt); color: var(--uui-color-text); }
  .choice.allow[aria-pressed='true'] {
    background: var(--uui-color-positive);
    color: var(--uui-color-positive-contrast);
  }
  .choice.deny[aria-pressed='true'] {
    background: var(--uui-color-danger);
    color: var(--uui-color-danger-contrast);
  }
  button:focus-visible { outline: 2px solid var(--uui-color-focus); outline-offset: -2px; }

  .override {
    display: inline-flex;
    align-items: center;
    gap: var(--uui-size-space-2);
    padding: 3px 10px;
    border: 1px solid var(--uui-color-border-standalone);
    border-radius: var(--uui-border-radius);
    background: var(--uui-color-surface);
    color: var(--uui-color-text-alt);
    white-space: nowrap;
  }
  /* Keeps its room, so that nothing moves when it appears. */
  .override[hidden] { visibility: hidden; }
  .override:hover { background: var(--uui-color-surface-emphasis); color: var(--uui-color-text); }
  .override[aria-pressed='true'] {
    border-color: transparent;
    background: oklch(85% 0.15 90);
    color: #3b2c00;
    font-weight: bold;
  }

  /* The same tinted look as the scope dialog's warning and the grid's banner. */
  .conflict {
    display: flex;
    align-items: flex-start;
    gap: var(--uui-size-space-4);
    padding: var(--uui-size-space-4);
    border-radius: var(--uui-border-radius);
    background: color-mix(in srgb, var(--uui-color-warning) 16%, var(--uui-color-surface));
  }
  .conflict p { margin: 0 0 var(--uui-size-space-2); }
  .conflict-title { font-weight: bold; }
  .conflict-icon { flex-shrink: 0; margin-top: 2px; }
  .conflict-actions { display: flex; flex-wrap: wrap; gap: var(--uui-size-space-2); }
  .conflict-note { margin: 0; color: var(--uui-color-text-alt); }
`;
