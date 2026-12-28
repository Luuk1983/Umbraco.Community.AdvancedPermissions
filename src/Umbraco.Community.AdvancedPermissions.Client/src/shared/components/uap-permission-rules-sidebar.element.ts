import { html, css, nothing, customElement, state, query } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UmbLocalizationController } from '@umbraco-cms/backoffice/localization-api';
import { UMB_MODAL_MANAGER_CONTEXT } from '@umbraco-cms/backoffice/modal';
import type { CellEntry } from '../../live/conflict.js';
import { confirmDiscardUnsavedChanges } from '../../live/unsaved-changes-guard.js';
import { scopeStateInfo, type CellInfo } from '../../utils/cell-info.js';
import { describeScopeState } from '../../utils/describe-scope-state.js';
import {
  canApplyDraft,
  chooseDesc,
  chooseNode,
  clearDraft,
  createDraft,
  draftChanges,
  followNode,
  isDraftEmpty,
  isDraftTouched,
  isUnset,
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
import { wordedFor, type RuleSurface } from '../../utils/rule-wording.js';
import { isSingleChoice, scopeStateFromEntries, type TriState } from '../../utils/scope-dialog-state.js';
import { verbHelpKey, verbName } from '../../utils/verb-name.js';
import { UAP_HELP_MODAL } from '../../help/uap-help-modal.token.js';
import '../../help/uap-help-tip.element.js';
import './uap-perm-block.element.js';

/** Everything the sidebar needs to show one node. */
export interface RulesSidebarInput {
  /** What the permissions belong to, which decides the wording of what a choice does. */
  surface: RuleSurface;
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
  /** The label of the choice that lets what is below follow the node. */
  sameLabel: string;
  /** Explains what it means when nothing is chosen. */
  notSetText: string;
  /** Explains the two halves of a result that differs for what is below the node. */
  splitText: string;
  /** The label of the button that takes every choice away. Empty for none, as for the default permissions. */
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

/** The blocks in the explanation, drawn like the ones in the grid. */
const SAMPLES = {
  allow: { split: false, nodeClass: 'allow', descClass: 'allow' },
  deny: { split: false, nodeClass: 'deny', descClass: 'deny' },
  notSet: { split: false, nodeClass: 'inherit', descClass: 'inherit' },
  split: { split: true, nodeClass: 'allow', descClass: 'deny' },
} as const satisfies Record<string, CellInfo>;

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

  /** Opens the help about the concepts. */
  #modalManager: typeof UMB_MODAL_MANAGER_CONTEXT.TYPE | undefined = undefined;

  /** True while the user is being asked whether to throw choices away, so that is only asked once. */
  #asking = false;

  /** Whether the mouse went down beside the sidebar, so that dragging out of it does not close it. */
  #pressedBeside = false;

  /** Finds what opens the help. */
  constructor() {
    super();
    this.consumeContext(UMB_MODAL_MANAGER_CONTEXT, (ctx) => {
      this.#modalManager = ctx ?? undefined;
    });
  }

  /**
   * Opens the sidebar.
   * @param input What to show.
   */
  open(input: RulesSidebarInput): void {
    this._input = input;
    this._draft = createDraft(input.seeds);
    this.#neededWidth = 0;
    void this.updateComplete.then(() => {
      if (!this._dialog.open) this._dialog.showModal();
      // The layout elements around the table render after this one, and until then nothing inside them can
      // take the focus.
      setTimeout(() => {
        this.#fit();
        this.#focusStart();
      });
    });
    window.addEventListener('resize', this.#fit);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener('resize', this.#fit);
  }

  override updated(changed: Map<PropertyKey, unknown>): void {
    super.updated(changed);
    // A choice can add a line, and with it a scrollbar that takes room.
    if (changed.has('_draft') && this._dialog.open) this.#widen();
  }

  /** The width the choices need in columns, once that turned out to be more than the window has. */
  #neededWidth = 0;

  /** Starts over with the width, when the sidebar opens or the window changes size. */
  #fit = (): void => {
    // Going back to columns only to find out they still don't fit would lose the scroll position.
    if (window.innerWidth < this.#neededWidth) return;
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
    const box = this.renderRoot.querySelector<HTMLElement>('.permissions');
    const table = box?.querySelector('table');
    if (!box || !table || this._dialog.classList.contains('stacked')) return;

    const missing = table.offsetWidth - box.clientWidth;
    if (missing <= 0) return;
    const needed = this._dialog.offsetWidth + missing;
    if (needed <= window.innerWidth) {
      this._dialog.style.width = `${needed}px`;
      return;
    }
    this.#neededWidth = needed;
    this._dialog.style.width = '';
    this._dialog.classList.add('stacked');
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
    window.removeEventListener('resize', this.#fit);
    this._draft = new Map();
    this.dispatchEvent(new CustomEvent('uap-rules-closed'));
  }

  /** Looks up a text, in the words that fit what the permissions belong to. */
  get #term(): (key: string, ...args: unknown[]) => string {
    return wordedFor(this._input!.surface, (key, ...args) => this.#localize.term(key, ...args));
  }

  /** Opens the help at the concepts behind the choices. */
  #openHelp(): void {
    this.#modalManager?.open(this, UAP_HELP_MODAL, { data: { scrollToConcept: 'allow-deny' } });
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
    const follows = !own && choice.sameAsNode;
    const chosen = own ? choice.nodeState : choice.descState;
    const override = own ? choice.nodeOverride : choice.descOverride;
    const label = `${name}, ${heading}`;
    const overrideLabel = this.#localize.term('uap_priorityOverride');

    return html`
      <td>
        <div class="side" data-heading=${heading}>
          <div class="choices" role="group" aria-label=${label}>
            ${own
              ? nothing
              : html`<button
                  type="button"
                  class="choice inherit"
                  data-label=${this._input!.sameLabel}
                  aria-pressed=${follows ? 'true' : 'false'}
                  @click=${() => { this._draft = followNode(this._draft, verb); }}>
                  ${this._input!.sameLabel}
                </button>`}
            ${CHOICES.map(({ state, label: key }) => html`
              <button
                type="button"
                class="choice ${state}"
                data-label=${this.#localize.term(key)}
                aria-pressed=${!follows && chosen === state ? 'true' : 'false'}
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
            ?hidden=${follows || chosen === 'inherit'}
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

    const term = this.#term;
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
   * Renders the name of a permission with its explanation.
   * @param verb The permission.
   * @param name The permission's name.
   * @returns The table header.
   */
  #renderName(verb: string, name: string): TemplateResult {
    const help = verbHelpKey(verb);
    return html`
      <th scope="row">
        <span class="verb">
          ${name}
          ${help
            ? html`<uap-help-tip label=${this.#localize.term('uap_rulesHelp', name)} text=${this.#localize.term(help)}></uap-help-tip>`
            : nothing}
        </span>
      </th>
    `;
  }

  /**
   * Renders one permission with its choices and the block the grid will show for them. Below it comes what
   * the choice does, if there is one, and the warning if there is one.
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
          ${this.#renderName(verb, name)}
          <td colspan=${sides.length}><span class="na">${this.#localize.term('uap_naChip')}</span></td>
          <td class="block"><uap-perm-block na></uap-perm-block></td>
        </tr>
      `;
    }

    const conflict = this.#renderConflict(verb, cell);
    const showsResult = !isUnset(cell);
    const start = verb === this._input!.focusVerb ? 'start' : '';
    return html`
      <tr data-verb=${verb} class="${start} ${conflict === nothing && !showsResult ? '' : 'has-more'}">
        ${this.#renderName(verb, name)}
        ${sides.map((side) => this.#renderSide(verb, name, cell, side))}
        <td class="block" data-heading=${this.#localize.term('uap_dialogResult')}>
          <uap-perm-block
            .info=${scopeStateInfo(cell.choice, cell.layout)}
            priority-override-title=${this.#localize.term('uap_priorityOverrideBadgeTitle')}></uap-perm-block>
        </td>
      </tr>
      ${showsResult
        ? html`<tr class="result ${start} ${conflict === nothing ? '' : 'has-more'}">
            <td></td>
            <td colspan=${sides.length + 1}>${describeScopeState(cell.choice, cell.layout, this.#term)}</td>
          </tr>`
        : nothing}
      ${conflict === nothing ? nothing : html`<tr class="news"><td colspan=${sides.length + 2}>${conflict}</td></tr>`}
    `;
  }

  /**
   * Renders one entry of the explanation.
   * @param sample What it is about, as it looks elsewhere.
   * @param name Its name.
   * @param text What it means, behind a question mark. Empty when the name says it all.
   * @returns The entry.
   */
  #renderMeaning(sample: TemplateResult, name: string, text = ''): TemplateResult {
    return html`
      <li>
        <span class="sample">${sample}</span>
        <strong>${name}</strong>
        ${text ? html`<uap-help-tip label=${this.#localize.term('uap_rulesMeaning', name)} text=${text}></uap-help-tip>` : nothing}
      </li>
    `;
  }

  /**
   * Renders what to do here and what the choices mean. Kept small, so that the permissions stay in view.
   * @param input What is shown.
   * @param hasBelow Whether there are separate choices for what is below the node.
   * @returns The box.
   */
  #renderExplanation(input: RulesSidebarInput, hasBelow: boolean): TemplateResult {
    const block = (info: CellInfo): TemplateResult => html`<uap-perm-block .info=${info}></uap-perm-block>`;
    const term = (key: string): string => this.#localize.term(key);
    return html`
      <uui-box class="explanation">
        ${input.text ? html`<p>${input.text}</p>` : nothing}
        <ul>
          ${this.#renderMeaning(block(SAMPLES.allow), term('uap_allow'))}
          ${this.#renderMeaning(block(SAMPLES.deny), term('uap_deny'))}
          ${this.#renderMeaning(block(SAMPLES.notSet), term('uap_rulesNotSet'), input.notSetText)}
          ${hasBelow ? this.#renderMeaning(block(SAMPLES.split), term('uap_rulesSplit'), input.splitText) : nothing}
          ${this.#renderMeaning(
            html`<umb-icon class="flag" name="icon-flag"></umb-icon>`,
            term('uap_priorityOverride'),
            term('uap_rulesOverrideText'),
          )}
        </ul>
      </uui-box>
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
      <umb-body-layout>
        <div slot="header" class="header">
          <div class="titles">
            <h3>${input.headline}</h3>
            <div class="node" title=${[...input.nodePath, input.nodeName].join(' › ')}>
              <umb-icon name=${input.icon}></umb-icon>
              <strong>${input.nodeName}</strong>
              ${input.nodePath.length > 0 ? html`<span class="path">${input.nodePath.join(' › ')}</span>` : nothing}
            </div>
          </div>
          <uui-button look="outline" compact label=${this.#localize.term('uap_help_learnMore')} @click=${() => this.#openHelp()}>
            <umb-icon name="icon-help-alt"></umb-icon>
            ${this.#localize.term('uap_help_learnMore')}
          </uui-button>
        </div>
        ${this.#renderExplanation(input, sides.length > 1)}
        <uui-box class="permissions">
          <table>
            <thead>
              <tr>
                <th>${this.#localize.term('uap_rulesPermission')}</th>
                ${sides.map((side) => html`<th>${side === 'node' ? input.nodeLabel : input.belowLabel}</th>`)}
                <th class="block">${this.#localize.term('uap_dialogResult')}</th>
              </tr>
            </thead>
            <tbody>
              ${input.verbs.map((v) => this.#renderVerb(v.verb, verbName(this.#localize, v.verb, v.displayName), sides))}
            </tbody>
          </table>
        </uui-box>
        ${!input.removeLabel
          ? nothing
          : html`<uui-button
              slot="footer-info"
              class="remove"
              color="danger"
              look="default"
              label=${input.removeLabel}
              ?disabled=${isDraftEmpty(this._draft)}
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
      width: min(960px, 100vw);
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

    .explanation {
      --uui-box-default-padding: var(--uui-size-space-4) var(--uui-size-space-5);
      margin-bottom: var(--uui-size-space-5);
    }
    .explanation p { margin: 0 0 var(--uui-size-space-3); line-height: 1.5; }
    .explanation ul {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-3) var(--uui-size-space-6);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .explanation li { display: flex; align-items: center; gap: var(--uui-size-space-2); white-space: nowrap; }
    .explanation strong { font-weight: normal; }
    .sample { display: inline-flex; min-width: 40px; }
    .sample uap-perm-block { width: 40px; --uap-perm-block-height: 24px; pointer-events: none; }
    .sample:has(.flag) { min-width: 0; }
    .flag { display: inline-flex; padding: 5px; border-radius: var(--uui-border-radius); background: oklch(85% 0.15 90); color: #3b2c00; }

    .permissions { --uui-box-default-padding: 0; }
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
    /* Lights up the permission that was clicked in the grid, and then lets it be like the others. */
    tr.start > * { animation: arrived 2s ease-out; }
    @keyframes arrived {
      from { background-color: color-mix(in srgb, var(--uui-color-focus) 22%, transparent); }
    }
    tr.has-more > * { border-bottom: none; }
    tr.has-more > * { padding-bottom: 0; }
    tr.result > td { padding-top: 4px; padding-bottom: 10px; line-height: 1.4; }
    th.block, td.block { width: 52px; padding-right: var(--uui-size-space-5); text-align: center; }
    td.block uap-perm-block { width: 52px; --uap-perm-block-height: 28px; }
    td.block uap-perm-block { pointer-events: none; }
    .verb { display: inline-flex; align-items: center; gap: var(--uui-size-space-2); }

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
    /* Keeps room for the bold text, so that nothing moves when a choice is made. */
    .choice::after {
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

    /* Too narrow for columns: the choices go below the permission, each with its own heading. See #fit. */
    .stacked thead { display: none; }
    .stacked :is(tbody, tr, tbody th, td) { display: block; }
    .stacked :is(tbody th, td) { border-bottom: none; padding: 4px var(--uui-size-space-5); }
    .stacked tr { padding: var(--uui-size-space-2) 0; border-bottom: 1px solid var(--uui-color-border); }
    .stacked tr.has-more { border-bottom: none; padding-bottom: 0; }
    .stacked tr.result > td:first-child { display: none; }
    .stacked td.block { display: flex; align-items: center; width: auto; }
    .stacked tbody th { font-weight: bold; }
    .stacked :is(.side, .na, td.block)::before {
      content: attr(data-heading);
      flex: 0 0 9em;
      color: var(--uui-color-text-alt);
      text-align: start;
    }
    .stacked .side { flex-wrap: wrap; }
    .stacked .na { display: flex; }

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
