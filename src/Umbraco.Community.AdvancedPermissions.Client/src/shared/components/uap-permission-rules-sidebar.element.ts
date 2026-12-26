import { html, css, nothing, customElement, state, query } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UmbLocalizationController } from '@umbraco-cms/backoffice/localization-api';
import type { CellEntry } from '../../live/conflict.js';
import { confirmDiscardUnsavedChanges } from '../../live/unsaved-changes-guard.js';
import { describeScopeState } from '../../utils/describe-scope-state.js';
import {
  canApplyDraft,
  chooseDesc,
  chooseNode,
  clearDraft,
  createDraft,
  draftChanges,
  isDraftEmpty,
  isDraftTouched,
  keepOwnChoice,
  observeDraft,
  toggleDescOverride,
  toggleNodeOverride,
  useStoredValue,
  type DraftCell,
  type DraftSeed,
  type RuleChange,
  type RuleDraft,
} from '../../utils/rule-draft.js';
import { isSingleChoice, scopeStateFromEntries, type TriState } from '../../utils/scope-dialog-state.js';
import { verbName } from '../../utils/verb-name.js';
import '../../help/uap-info-icon.element.js';

/** Everything the sidebar needs to show one node. */
export interface RulesSidebarInput {
  /** The title of the sidebar. */
  headline: string;
  /** The node's name. */
  nodeName: string;
  /** The names of the nodes above it, from the top down. */
  nodePath: ReadonlyArray<string>;
  /** The node's icon. */
  icon: string;
  /** Explains what the choices below apply to. Empty for none. */
  text: string;
  /** The heading above the choices for the node itself, or above the only choices there are. */
  nodeLabel: string;
  /** The heading above the choices for what is below the node. */
  belowLabel: string;
  /** The label of the button that takes every choice away. */
  removeLabel: string;
  /**
   * The permissions to list, in order. One without a seed is listed as not applicable. The name is only used
   * for a permission Umbraco has no name for.
   */
  verbs: ReadonlyArray<{ verb: string; displayName: string }>;
  /** What to start with, per permission that applies. */
  seeds: ReadonlyArray<DraftSeed>;
  /** The permission to start at, or null for the first one. */
  focusVerb: string | null;
  /** Explains why a permission can't be set on the node itself, given its name. */
  notApplicableTitle?: (verbName: string) => string;
}

/** What `uap-rules-apply` carries. */
export interface UapRulesApplyDetail {
  /** The permissions that were changed; never empty. */
  changes: RuleChange[];
}

/** One of the two columns with choices. */
type Side = 'node' | 'desc';

/** The choices, in the order they are shown, with the localization key of their label. */
const CHOICES: ReadonlyArray<{ state: TriState; label: string }> = [
  { state: 'inherit', label: 'uap_rulesNotSet' },
  { state: 'allow', label: 'uap_allow' },
  { state: 'deny', label: 'uap_deny' },
];

/**
 * Edits all permissions of one node for one user group.
 *
 * The host opens it with {@link open} and listens for `uap-rules-apply`. As with
 * `uap-permission-scope-dialog`, applying only hands the choices over; the host records them as unsaved
 * changes. While it is open the host reports every fresh read of the node through {@link updateStored}.
 * When somebody else changed a permission the user also changed, that permission shows what is stored now
 * and nothing can be applied until the user has decided. What is decided and when lives in `rule-draft`.
 *
 * A native `<dialog>` like the package's other two, rather than an Umbraco modal: it has to receive updates
 * while it is open, and it asks before it throws choices away, which an Umbraco sidebar closed with Escape
 * gives no chance to do.
 * @fires uap-rules-apply - The user applied one or more changes.
 * @fires uap-rules-closed - The sidebar closed, whether or not anything was applied.
 */
@customElement('uap-permission-rules-sidebar')
export class UapPermissionRulesSidebarElement extends UmbLitElement {
  #localize = new UmbLocalizationController(this);

  /** What is shown, or null before the first time it is opened. */
  @state() private _input: RulesSidebarInput | null = null;

  /** The choices as they stand. */
  @state() private _draft: RuleDraft = new Map();

  @query('dialog') private _dialog!: HTMLDialogElement;

  /** True while the user is being asked whether to throw choices away, so that is only asked once. */
  #asking = false;

  /** Whether the mouse went down beside the sidebar, so that dragging out of it does not close it. */
  #pressedBeside = false;

  /**
   * Opens the sidebar.
   * @param input What to show.
   */
  open(input: RulesSidebarInput): void {
    this._input = input;
    this._draft = createDraft(input.seeds);
    void this.updateComplete.then(() => {
      if (!this._dialog.open) this._dialog.showModal();
      // The layout elements around the table render after this one, and until then nothing inside them can
      // take the focus.
      setTimeout(() => this.#focusStart());
    });
  }

  /**
   * Tells the sidebar what is stored for its node now. Call after every refresh; a value it already knows
   * changes nothing, and neither does calling it while the sidebar is closed.
   * @param stored The freshly read entries, by permission.
   */
  updateStored(stored: ReadonlyMap<string, ReadonlyArray<CellEntry>>): void {
    this._draft = observeDraft(this._draft, stored);
  }

  /** Whether something was chosen that has not been applied. */
  get hasUnappliedChoices(): boolean {
    return isDraftTouched(this._draft);
  }

  /** Closes the sidebar without asking, for a host that is leaving the page and has asked already. */
  discard(): void {
    this._dialog.close();
  }

  /**
   * Puts the focus on the current choice of a permission.
   * @param verb The permission, or null for the first one.
   * @returns The permission's row, if there is one.
   */
  #focusVerb(verb: string | null): Element | null {
    const row = (verb ? this.renderRoot.querySelector(`tr[data-verb="${CSS.escape(verb)}"]`) : null)
      ?? this.renderRoot.querySelector('tr[data-verb]');
    row?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus({ preventScroll: true });
    return row;
  }

  /** Starts at the permission the sidebar was opened for. */
  #focusStart(): void {
    this.#focusVerb(this._input?.focusVerb ?? null)?.scrollIntoView({ block: 'center' });
  }

  /**
   * Takes over a new draft after a button that disappears with it, and gives the focus a place to go: a
   * keyboard user would otherwise be thrown back to the start.
   * @param draft The draft.
   * @param verb The permission to go to, or null for the first one.
   */
  #settle(draft: RuleDraft, verb: string | null): void {
    this._draft = draft;
    void this.updateComplete.then(() => this.#focusVerb(verb));
  }

  /** Closes the sidebar, after asking if that would throw choices away. */
  async #requestClose(): Promise<void> {
    if (this.#asking) return;
    if (isDraftTouched(this._draft)) {
      this.#asking = true;
      try {
        if (!(await confirmDiscardUnsavedChanges(this, this.#localize, 'uap_rulesDiscardBody'))) return;
      } finally {
        this.#asking = false;
      }
    }
    this._dialog.close();
  }

  /** Hands the changes to the host and closes. Does nothing while a change by somebody else waits for a decision. */
  #apply(): void {
    if (!canApplyDraft(this._draft)) return;
    const changes = draftChanges(this._draft);
    if (changes.length > 0) {
      this.dispatchEvent(new CustomEvent<UapRulesApplyDetail>('uap-rules-apply', { detail: { changes } }));
    }
    this._dialog.close();
  }

  /**
   * Closes on Escape through {@link #requestClose}. Handled on the key, not only on the dialog's `cancel`
   * event: a browser lets a page refuse that event once, and closes the dialog anyway the next time.
   * @param e The key event.
   */
  #onKeydown(e: KeyboardEvent): void {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    void this.#requestClose();
  }

  /**
   * Closes on a click beside the sidebar, unless that would throw choices away: a stray click should not
   * even raise the question.
   * @param e The click.
   */
  #onClick(e: MouseEvent): void {
    if (e.target === this._dialog && this.#pressedBeside && !isDraftTouched(this._draft)) this._dialog.close();
  }

  /** Forgets what was shown, so nothing of it is left when the sidebar opens again, and tells the host. */
  #onClosed(): void {
    this._draft = new Map();
    this.dispatchEvent(new CustomEvent('uap-rules-closed'));
  }

  /**
   * Which columns there are: one when no permission has two sides, as for the defaults and for an item
   * nothing can lie below.
   */
  get #sides(): Side[] {
    const layouts = [...this._draft.values()].map((cell) => cell.layout);
    return layouts.some((l) => !l.isVirtualRoot && l.descApplicable) ? ['node', 'desc'] : ['node'];
  }

  /**
   * Renders one side of a permission: its three choices and its priority override.
   * @param verb The permission.
   * @param name The permission's name.
   * @param cell Its state.
   * @param side The side.
   * @returns The table cell.
   */
  #renderSide(verb: string, name: string, cell: DraftCell, side: Side): TemplateResult {
    const { layout, choice } = cell;
    const heading = side === 'node' ? this._input!.nodeLabel : this._input!.belowLabel;
    const applies = layout.isVirtualRoot || (side === 'node' ? layout.nodeApplicable : layout.descApplicable);
    if (!applies) {
      return html`<td><span class="na" data-heading=${heading} title=${this._input?.notApplicableTitle?.(name) ?? ''}>${this.#localize.term('uap_naChip')}</span></td>`;
    }

    // Where there is one choice it is kept as the node's, whichever column it is shown in.
    const own = side === 'node' || isSingleChoice(layout);
    const chosen = own ? choice.nodeState : choice.descState;
    const override = own ? choice.nodeOverride : choice.descOverride;
    const label = `${name}, ${heading}`;
    const overrideLabel = this.#localize.term('uap_priorityOverride');

    return html`
      <td>
        <div class="side" data-heading=${heading}>
          <div class="choices" role="group" aria-label=${label}>
            ${CHOICES.map(({ state, label: key }) => html`
              <button
                type="button"
                class="choice ${state}"
                aria-pressed=${chosen === state ? 'true' : 'false'}
                @click=${() => { this._draft = (own ? chooseNode : chooseDesc)(this._draft, verb, state); }}>
                ${this.#localize.term(key)}
              </button>
            `)}
          </div>
          <button
            type="button"
            class="override"
            aria-pressed=${override ? 'true' : 'false'}
            aria-label="${label}: ${overrideLabel}"
            title=${overrideLabel}
            ?hidden=${chosen === 'inherit'}
            @click=${() => { this._draft = (own ? toggleNodeOverride : toggleDescOverride)(this._draft, verb); }}>
            <umb-icon name="icon-flag" aria-hidden="true"></umb-icon>
          </button>
        </div>
      </td>
    `;
  }

  /**
   * Renders the news that somebody else changed a permission: the choice to make, and afterwards, if the
   * user kept their own, a reminder of what applying replaces.
   * @param verb The permission.
   * @param cell Its state.
   * @returns The warning, or nothing when there is no such news.
   */
  #renderConflict(verb: string, cell: DraftCell): TemplateResult | typeof nothing {
    const { status, stored } = cell.open;
    if (status === 'current' || stored === undefined) return nothing;

    const term = (key: string, ...args: unknown[]): string => this.#localize.term(key, ...args);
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
            <uui-button
              look="primary"
              compact
              label=${term('uap_scopeConflictUseStored')}
              @click=${() => this.#settle(useStoredValue(this._draft, verb), verb)}></uui-button>
            <uui-button
              look="outline"
              compact
              label=${term('uap_scopeConflictKeepMine')}
              @click=${() => this.#settle(keepOwnChoice(this._draft, verb), verb)}></uui-button>
          </div>
        </div>
      </div>
    `;
  }

  /**
   * Renders one permission, and below it the warning if there is one.
   * @param verb The permission.
   * @param name The permission's name.
   * @param sides The columns.
   * @returns The table rows.
   */
  #renderVerb(verb: string, name: string, sides: ReadonlyArray<Side>): TemplateResult {
    const cell = this._draft.get(verb);
    if (!cell) {
      return html`
        <tr>
          <th scope="row">${name}</th>
          <td colspan=${sides.length}><span class="na">${this.#localize.term('uap_naChip')}</span></td>
        </tr>
      `;
    }

    const conflict = this.#renderConflict(verb, cell);
    return html`
      <tr data-verb=${verb} class="${verb === this._input!.focusVerb ? 'start' : ''} ${conflict === nothing ? '' : 'has-news'}">
        <th scope="row">${name}</th>
        ${sides.map((side) => this.#renderSide(verb, name, cell, side))}
      </tr>
      ${conflict === nothing ? nothing : html`<tr class="news"><td colspan=${sides.length + 1}>${conflict}</td></tr>`}
    `;
  }

  /**
   * Renders the content of the sidebar.
   * @param input What to show.
   * @returns The layout.
   */
  #renderContent(input: RulesSidebarInput): TemplateResult {
    const sides = this.#sides;
    return html`
      <umb-body-layout headline=${input.headline}>
        <div class="node">
          <span class="name"><umb-icon name=${input.icon}></umb-icon><strong>${input.nodeName}</strong></span>
          ${input.nodePath.length > 0 ? html`<span class="path">${input.nodePath.join(' › ')}</span>` : nothing}
        </div>
        ${input.text ? html`<p class="text">${input.text}</p>` : nothing}
        <p class="legend">
          <umb-icon name="icon-flag" aria-hidden="true"></umb-icon>
          ${this.#localize.term('uap_priorityOverride')}
          <uap-info-icon text=${this.#localize.term('uap_help_concept_priorityOverride_tip')}></uap-info-icon>
        </p>
        <uui-box>
          <table>
            <thead>
              <tr>
                <th>${this.#localize.term('uap_rulesPermission')}</th>
                ${sides.map((side) => html`<th>${side === 'node' ? input.nodeLabel : input.belowLabel}</th>`)}
              </tr>
            </thead>
            <tbody>
              ${input.verbs.map((v) => this.#renderVerb(v.verb, verbName(this.#localize, v.verb, v.displayName), sides))}
            </tbody>
          </table>
        </uui-box>
        ${isDraftEmpty(this._draft)
          ? nothing
          : html`<uui-button
              slot="footer-info"
              class="remove"
              color="danger"
              look="default"
              label=${input.removeLabel}
              @click=${() => this.#settle(clearDraft(this._draft), null)}></uui-button>`}
        <div slot="actions">
          <uui-button label=${this.#localize.term('uap_cancel')} @click=${() => void this.#requestClose()}></uui-button>
          <uui-button
            look="primary"
            color="positive"
            label=${this.#localize.term('uap_apply')}
            ?disabled=${!canApplyDraft(this._draft)}
            @click=${() => this.#apply()}></uui-button>
        </div>
      </umb-body-layout>
    `;
  }

  override render(): TemplateResult {
    return html`
      <dialog
        aria-label=${this._input ? `${this._input.headline}: ${this._input.nodeName}` : ''}
        @keydown=${(e: KeyboardEvent) => this.#onKeydown(e)}
        @cancel=${(e: Event) => { e.preventDefault(); void this.#requestClose(); }}
        @mousedown=${(e: MouseEvent) => { this.#pressedBeside = e.target === this._dialog; }}
        @click=${(e: MouseEvent) => this.#onClick(e)}
        @close=${() => this.#onClosed()}>
        ${this._input ? this.#renderContent(this._input) : nothing}
      </dialog>
    `;
  }

  static override styles = css`
    :host { display: contents; }

    dialog {
      box-sizing: border-box;
      width: min(880px, 100vw);
      max-width: none;
      height: 100dvh;
      max-height: none;
      margin: 0 0 0 auto;
      padding: 0;
      border: none;
      background: var(--uui-color-background);
      color: var(--uui-color-text);
      box-shadow: var(--uui-shadow-depth-5, 0 0 32px rgba(0, 0, 0, 0.25));
    }
    dialog::backdrop { background: rgba(0, 0, 0, 0.4); }

    .node {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-1) var(--uui-size-space-3);
    }
    .name { display: flex; gap: var(--uui-size-space-3); }
    .name umb-icon { flex-shrink: 0; margin-top: 3px; }
    .node strong { overflow-wrap: anywhere; font-size: var(--uui-type-h5-size, 16px); }
    .path, .text, .legend { color: var(--uui-color-text-alt); }
    .path { overflow-wrap: anywhere; }
    .text { margin: var(--uui-size-space-4) 0 0; line-height: 1.5; }
    .legend {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
      margin: var(--uui-size-space-3) 0 var(--uui-size-space-5);
    }

    uui-box { --uui-box-default-padding: 0; container-type: inline-size; }
    table { width: 100%; border-collapse: collapse; }
    th:first-child { padding-left: var(--uui-size-space-5); }
    th, td {
      padding: 6px var(--uui-size-space-3);
      text-align: left;
      vertical-align: middle;
      border-bottom: 1px solid var(--uui-color-border);
    }
    tbody tr:last-child > * { border-bottom: none; }
    thead th { white-space: nowrap; }
    tbody th { font-weight: normal; }
    tr.start > * { background-color: var(--uui-color-surface-emphasis); }
    tr.start > th { box-shadow: inset 3px 0 0 var(--uui-color-focus); font-weight: bold; }
    tr.has-news > * { border-bottom: none; }

    .side { display: flex; align-items: center; gap: var(--uui-size-space-1); }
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
      padding: 5px;
      border: none;
      border-radius: var(--uui-border-radius);
      background: none;
      color: var(--uui-color-disabled-contrast);
    }
    /* Keeps its room, so the choices don't move when it appears. */
    .override[hidden] { visibility: hidden; }
    .override:hover { color: var(--uui-color-text); }
    .override[aria-pressed='true'] { background: oklch(85% 0.15 90); color: #3b2c00; }

    .na { color: var(--uui-color-text-alt); font-size: var(--uui-type-small-size, 12px); }

    /* Too narrow for two columns in the wordiest languages: the choices go below the permission, each with its own heading. */
    @container (max-width: 800px) {
      thead { display: none; }
      tbody, tr, tbody th, td { display: block; }
      tbody th, td { border-bottom: none; padding: 4px var(--uui-size-space-5); }
      tr { padding: var(--uui-size-space-2) 0; border-bottom: 1px solid var(--uui-color-border); }
      tr.has-news { border-bottom: none; }
      tbody th { font-weight: bold; }
      .side::before, .na::before {
        content: attr(data-heading);
        flex: 0 0 9em;
        color: var(--uui-color-text-alt);
      }
      .na { display: flex; }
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
}

declare global {
  interface HTMLElementTagNameMap {
    'uap-permission-rules-sidebar': UapPermissionRulesSidebarElement;
  }
}

export default UapPermissionRulesSidebarElement;
