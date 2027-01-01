import { css, html, nothing, query, state } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UmbLocalizationController } from '@umbraco-cms/backoffice/localization-api';
import { UMB_MODAL_MANAGER_CONTEXT } from '@umbraco-cms/backoffice/modal';
import { UAP_HELP_MODAL } from '../../help/uap-help-modal.token.js';
import { confirmDiscardUnsavedChanges } from '../../live/unsaved-changes-guard.js';
import {
  areRulesTouched,
  canApplyRules,
  rulesChanges,
  type RuleChanges,
  type RulesDraft,
} from '../../utils/rules-draft.js';
import { ruleChoiceStyles } from '../rendering/rule-choices.js';

/** What `uap-rules-apply` carries. */
export interface UapRulesApplyDetail {
  /** The rules that were changed; never empty. */
  rules: RuleChanges[];
}

/** What `uap-rules-add` carries. */
export interface UapRulesAddDetail {
  /** The rules the node has already. */
  targets: ReadonlyArray<string>;
}

/** What is at the top of a sidebar. */
export interface RulesSidebarHeader {
  /** The title of the sidebar. */
  headline: string;
  /** The node's name. */
  nodeName: string;
  /** The names of the nodes above it, from the top down. */
  nodePath: ReadonlyArray<string>;
  /** The node's icon. */
  icon: string;
}

/**
 * What the sidebars for the rules of one node share: opening and closing, asking before choices are thrown away,
 * the width, and handing the changes to the host. What is in it is up to the sidebar itself.
 *
 * A native `<dialog>` like the package's other two, rather than an Umbraco modal: it has to receive updates while
 * it is open, and it asks before it throws choices away, which an Umbraco sidebar closed with Escape gives no
 * chance to do.
 * @fires uap-rules-apply - The user applied one or more changes.
 * @fires uap-rules-add - The user wants a rule for another page type. The host asks which one and answers with
 * `addTarget`.
 * @fires uap-rules-closed - The sidebar closed, whether or not anything was applied.
 */
export abstract class UapRulesSidebarBase extends UmbLitElement {
  /** Looks up the texts. */
  protected readonly localizer = new UmbLocalizationController(this);

  /** The choices as they stand, per rule. */
  @state() protected _rules: RulesDraft = new Map();

  @query('dialog') protected _dialog!: HTMLDialogElement;

  /** The concept the help opens at. */
  protected abstract readonly helpConcept: string;

  /** The localization key of the question before choices are thrown away. */
  protected abstract readonly discardTerm: string;

  /** Opens the help about the concepts. */
  #modalManager: typeof UMB_MODAL_MANAGER_CONTEXT.TYPE | undefined = undefined;

  /** True while the user is being asked whether to throw choices away, so that is only asked once. */
  #asking = false;

  /** Whether the mouse went down beside the sidebar, so that dragging out of it does not close it. */
  #pressedBeside = false;

  /** The width the choices need in columns, once that turned out to be more than the window has. */
  #neededWidth = 0;

  /** Finds what opens the help. */
  constructor() {
    super();
    this.consumeContext(UMB_MODAL_MANAGER_CONTEXT, (ctx) => {
      this.#modalManager = ctx ?? undefined;
    });
  }

  /** Puts the focus where the sidebar was opened for. */
  protected abstract focusStart(): void;

  /** Shows the sidebar, after the subclass has set what is in it. */
  protected show(): void {
    this.#neededWidth = 0;
    void this.updateComplete.then(() => {
      if (!this._dialog.open) this._dialog.showModal();
      // The layout elements around the table render after this one, and until then nothing inside them can
      // take the focus.
      setTimeout(() => {
        this.#fit();
        this.focusStart();
      });
    });
    window.addEventListener('resize', this.#fit);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener('resize', this.#fit);
  }

  /** Makes room again after the content changed: other columns, or a warning that adds a scrollbar. */
  protected refit(): void {
    if (this._dialog.open) this.#widen();
  }

  /** The width there is. Not that of the window: a phone zooms out on a page that doesn't fit, which widens it. */
  get #availableWidth(): number {
    return document.documentElement.clientWidth;
  }

  /** Starts over with the width, when the sidebar opens or the window changes size. */
  #fit = (): void => {
    // Going back to columns only to find out they still don't fit would lose the scroll position.
    if (this.#availableWidth < this.#neededWidth) return;
    this.#neededWidth = 0;
    this._dialog.style.width = '';
    this._dialog.classList.remove('stacked');
    this.#widen();
  };

  /**
   * Makes the sidebar as wide as the choices need, which differs a lot between languages. Where the window
   * is too narrow for that, the choices go below each other. Never makes it narrower, so that it does not
   * move while somebody is choosing.
   */
  #widen(): void {
    if (this._dialog.classList.contains('stacked')) return;

    const missing = Math.max(0, ...[...this.renderRoot.querySelectorAll<HTMLElement>('.permissions')]
      .map((box) => (box.querySelector('table')?.offsetWidth ?? 0) - box.clientWidth));
    if (missing <= 0) return;
    const needed = this._dialog.offsetWidth + missing;
    if (needed <= this.#availableWidth) {
      this._dialog.style.width = `${needed}px`;
      return;
    }
    this.#neededWidth = needed;
    this._dialog.style.width = '';
    this._dialog.classList.add('stacked');
  }

  /** Whether the sidebar is on screen. */
  get isOpen(): boolean {
    return this._dialog?.open === true;
  }

  /** Whether something was chosen that has not been applied. */
  get hasUnappliedChoices(): boolean {
    return areRulesTouched(this._rules);
  }

  /** Closes the sidebar without asking, for a host that is leaving the page and has asked already. */
  discard(): void {
    this._dialog.close();
  }

  /** Closes the sidebar, after asking if that would throw choices away. */
  async #requestClose(): Promise<void> {
    if (this.#asking) return;
    if (areRulesTouched(this._rules)) {
      this.#asking = true;
      try {
        if (!(await confirmDiscardUnsavedChanges(this, this.localizer, this.discardTerm))) return;
      } finally {
        this.#asking = false;
      }
    }
    this._dialog.close();
  }

  /** Hands the changes to the host and closes. Does nothing while a change by somebody else waits for a decision. */
  #apply(): void {
    if (!canApplyRules(this._rules)) return;
    const rules = rulesChanges(this._rules);
    if (rules.length > 0) {
      this.dispatchEvent(new CustomEvent<UapRulesApplyDetail>('uap-rules-apply', { detail: { rules } }));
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
    if (e.target === this._dialog && this.#pressedBeside && !areRulesTouched(this._rules)) this._dialog.close();
  }

  /**
   * Forgets what was shown, so nothing of it is left when the sidebar opens again, and tells the host. Not when it
   * is open again already: the browser reports closing a moment late, and what is shown by then is the new page.
   */
  #onClosed(): void {
    if (this._dialog.open) return;
    window.removeEventListener('resize', this.#fit);
    this._rules = new Map();
    this.dispatchEvent(new CustomEvent('uap-rules-closed'));
  }

  /** Asks the host for a rule for another page type. */
  protected requestType(): void {
    this.dispatchEvent(new CustomEvent<UapRulesAddDetail>('uap-rules-add', { detail: { targets: [...this._rules.keys()] } }));
  }

  /** Opens the help at the concepts behind the choices. */
  #openHelp(): void {
    this.#modalManager?.open(this, UAP_HELP_MODAL, { data: { scrollToConcept: this.helpConcept } });
  }

  /**
   * Renders the dialog with its header and buttons around the content.
   * @param header What is at the top, or null before the first time it is opened.
   * @param content What is in it. Put a button in the slot `footer-info` to have it at the bottom.
   * @returns The dialog.
   */
  protected renderDialog(header: RulesSidebarHeader | null, content: () => TemplateResult | typeof nothing): TemplateResult {
    return html`
      <dialog
        aria-label=${header ? `${header.headline}: ${header.nodeName}` : ''}
        @keydown=${(e: KeyboardEvent) => this.#onKeydown(e)}
        @cancel=${(e: Event) => { e.preventDefault(); void this.#requestClose(); }}
        @mousedown=${(e: MouseEvent) => { this.#pressedBeside = e.target === this._dialog; }}
        @click=${(e: MouseEvent) => this.#onClick(e)}
        @close=${() => this.#onClosed()}>
        ${header ? this.#renderLayout(header, content()) : nothing}
      </dialog>
    `;
  }

  /**
   * Renders what is in the dialog.
   * @param header What is at the top.
   * @param content What is in it, or nothing when the sidebar is closed and has emptied itself.
   * @returns The layout.
   */
  #renderLayout(header: RulesSidebarHeader, content: TemplateResult | typeof nothing): TemplateResult | typeof nothing {
    if (content === nothing) return nothing;
    return html`
      <umb-body-layout>
        <div slot="header" class="header">
          <div class="titles">
            <h3>${header.headline}</h3>
            <div class="node" title=${[...header.nodePath, header.nodeName].join(' › ')}>
              <umb-icon name=${header.icon}></umb-icon>
              <strong>${header.nodeName}</strong>
              ${header.nodePath.length > 0 ? html`<span class="path">${header.nodePath.join(' › ')}</span>` : nothing}
            </div>
          </div>
          <uui-button look="outline" compact label=${this.localizer.term('uap_help_learnMore')} @click=${() => this.#openHelp()}>
            <umb-icon name="icon-help-alt"></umb-icon>
            ${this.localizer.term('uap_help_learnMore')}
          </uui-button>
        </div>
        ${content}
        <div slot="actions">
          <uui-button label=${this.localizer.term('uap_cancel')} @click=${() => void this.#requestClose()}></uui-button>
          <uui-button
            look="primary"
            color="positive"
            label=${this.localizer.term('uap_apply')}
            ?disabled=${!canApplyRules(this._rules)}
            @click=${() => this.#apply()}></uui-button>
        </div>
      </umb-body-layout>
    `;
  }
}

/** Styles for a sidebar that extends {@link UapRulesSidebarBase}: the dialog, and the tables with choices in it. */
export const rulesSidebarStyles = [css`
  :host { display: contents; }

  dialog {
    box-sizing: border-box;
    width: min(1100px, 100vw);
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

  .header { flex: 1; display: flex; align-items: center; gap: var(--uui-size-space-5); min-width: 0; }
  .header uui-button { flex: none; margin-left: auto; }
  .header uui-button umb-icon { margin-right: var(--uui-size-space-1); }
  .titles { min-width: 0; }
  h3 { margin: 0; font-size: var(--uui-type-h5-size, 16px); line-height: 1.4; }
  h3, .node { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .node { display: flex; align-items: center; gap: var(--uui-size-space-2); line-height: 1.4; }
  .node umb-icon { flex: none; }
  .node strong, .path { overflow: hidden; text-overflow: ellipsis; }
  /* The way to the page gives in before its name does. */
  .node strong { flex: 0 1 auto; font-weight: normal; }
  .path { flex: 0 1000 auto; color: var(--uui-color-text-alt); }

  /* Lines the text up with the content above: the button has room around it. */
  .remove { margin-left: var(--uui-size-space-2); }

  .permissions { --uui-box-default-padding: 0; }
  .add { display: block; margin: var(--uui-size-space-3) var(--uui-size-space-5) var(--uui-size-space-4); }

  .lead {
    margin: 0;
    padding: var(--uui-size-space-4) var(--uui-size-space-5);
    border-bottom: 1px solid var(--uui-color-border);
    line-height: 1.5;
  }
  table { width: 100%; border-collapse: collapse; }
  th:first-child { padding-left: var(--uui-size-space-5); }
  th, td {
    padding: 6px var(--uui-size-space-3);
    text-align: left;
    vertical-align: middle;
    border-bottom: 1px solid var(--uui-color-border);
  }
  .permissions tbody tr:last-child > * { border-bottom: none; }
  thead th { white-space: nowrap; }
  tbody th { font-weight: normal; }
  /* The same for every permission, whatever is chosen, so that nothing jumps. */
  .permissions tbody tr:not(.news) { height: 45px; box-sizing: border-box; }
  .permissions tbody th { white-space: nowrap; }
  /* The names are as wide in every rule, so that the choices stay in place when another rule is opened. The
     column takes the width of the longest name, which is the same in every rule, and never less than this. */
  .permissions th:first-child { width: 1px; }
  .permissions .verb { min-width: 210px; }
  /* Lights up what was clicked in the grid, and then lets it be like the others. */
  tr.arrived > * { animation: arrived 2s ease-out; }
  @keyframes arrived {
    from { background-color: color-mix(in srgb, var(--uui-color-focus) 22%, transparent); }
  }
  tr.has-more > * { border-bottom: none; }
  .verb { display: inline-flex; align-items: center; gap: var(--uui-size-space-2); }

  .na { display: inline-flex; align-items: center; gap: var(--uui-size-space-2); color: var(--uui-color-text-alt); font-size: var(--uui-type-small-size, 12px); }
`, ruleChoiceStyles, css`
  /* Too narrow for columns: the choices go below the permission, each with its own heading. See #fit. */
  .stacked .permissions thead { display: none; }
  .stacked .permissions :is(tbody, tr, tbody th, td) { display: block; }
  .stacked .permissions :is(tbody th, td) { border-bottom: none; padding: 4px var(--uui-size-space-5); }
  .stacked .permissions tbody tr:not(.news) { height: auto; }
  .stacked .permissions tr { padding: var(--uui-size-space-2) 0; border-bottom: 1px solid var(--uui-color-border); }
  .stacked .permissions tr.has-more { border-bottom: none; padding-bottom: 0; }
  .stacked .permissions tbody th { width: auto; font-weight: bold; }
  .stacked .permissions .verb { min-width: 0; }
  .stacked :is(.side, .na[data-heading])::before {
    content: attr(data-heading);
    flex: 0 0 7em;
    color: var(--uui-color-text-alt);
    text-align: start;
  }
  .stacked .side { flex-wrap: wrap; }
  /* It can end up on a line of its own here, and an empty line looks like a mistake. */
  .stacked .override[hidden] { display: none; }
  .stacked .na { display: flex; }
`];
