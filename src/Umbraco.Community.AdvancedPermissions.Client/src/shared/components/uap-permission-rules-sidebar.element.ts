import { html, css, nothing, customElement, state, query } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UmbLocalizationController } from '@umbraco-cms/backoffice/localization-api';
import { UMB_MODAL_MANAGER_CONTEXT } from '@umbraco-cms/backoffice/modal';
import type { CellEntry } from '../../live/conflict.js';
import { confirmDiscardUnsavedChanges } from '../../live/unsaved-changes-guard.js';
import { scopeStateInfo } from '../../utils/cell-info.js';
import { describeScopeState } from '../../utils/describe-scope-state.js';
import {
  chooseDesc,
  chooseNode,
  clearDraft,
  followNode,
  isDraftEmpty,
  keepOwnChoice,
  toggleDescOverride,
  toggleNodeOverride,
  useStoredValue,
  type DraftCell,
  type DraftSeed,
  type RuleDraft,
} from '../../utils/rule-draft.js';
import {
  addRule,
  areRulesTouched,
  canApplyRules,
  createRules,
  observeRules,
  rulesChanges,
  updateRule,
  waitsForDecision,
  type RuleChanges,
  type RulesDraft,
} from '../../utils/rules-draft.js';
import { wordedFor, type RuleSurface } from '../../utils/rule-wording.js';
import { isSingleChoice, scopeStateFromEntries, type TriState } from '../../utils/scope-dialog-state.js';
import { verbHelpKey, verbName } from '../../utils/verb-name.js';
import { UAP_HELP_MODAL } from '../../help/uap-help-modal.token.js';
import '../../help/uap-help-tip.element.js';
import './uap-perm-block.element.js';

/** One rule of the node: the general one, or the one for a page type. */
export interface RuleTarget {
  /** What the rule is about; see `rule-targets`. */
  target: string;
  /** What it applies to, in the list of rules and as the title above its permissions. */
  label: string;
  /** The icon in front of the label. */
  icon: string;
  /** What the rule applies to in a sentence or two. Empty for none. */
  text: string;
  /** Decides the wording of what is stored, when somebody else changed it. */
  surface: RuleSurface;
  /** The heading above the choices for the node itself, or above the only choices there are. */
  nodeLabel: string;
  /** Explains the first choice in that column. */
  nodeHelp: string;
  /** The heading above the choices for what is below the node. */
  belowLabel: string;
  /** Explains the first choice in that column. */
  belowHelp: string;
  /** The label of the choice that lets what is below follow the node. */
  sameLabel: string;
  /** The label of the button that takes every choice away. Empty for none, as for the default permissions. */
  removeLabel: string;
  /** The label of that button when there are other rules on the node. */
  removeAmongLabel?: string;
  /** What to start with, per permission that applies. */
  seeds: ReadonlyArray<DraftSeed>;
  /** What a permission means in this rule, where that differs from what it means elsewhere. */
  verbHelp?: Readonly<Record<string, string>>;
  /** Why a permission can't be set in this rule at all. */
  notApplicableHelp?: Readonly<Record<string, string>>;
  /** Explains why a permission can't be set on the node itself, given its name. */
  notApplicableTitle?: (verbName: string) => string;
}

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
  /** The title of the list of rules. */
  listTitle: string;
  /** The label of the button that adds a rule for a page type. Empty for none. */
  addLabel: string;
  /**
   * The permissions to list, in order. One without a seed is listed as not applicable. The name is only used
   * for a permission Umbraco has no name for.
   */
  verbs: ReadonlyArray<{ verb: string; displayName: string }>;
  /** The rules, the general one first. */
  targets: ReadonlyArray<RuleTarget>;
  /** The rule to start with. */
  startTarget: string;
  /** The permission to start at, or null for the first one. */
  focusVerb: string | null;
}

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
 * On top it lists the rules of the node with everything they set: the general one and, for pages, one per page
 * type. Below that are the permissions of the rule that is chosen in the list. A node with a single kind of
 * rule, as in the Library, has one row there.
 *
 * The host opens it with {@link open} and listens for `uap-rules-apply`. As with
 * `uap-permission-scope-dialog`, applying only hands the choices over; the host records them as unsaved
 * changes. While it is open the host reports every fresh read of the node through {@link updateStored}.
 * When somebody else changed a permission the user also changed, that permission shows what is stored now
 * and nothing can be applied until the user has decided. What is decided and when lives in `rule-draft` and
 * `rules-draft`.
 *
 * A native `<dialog>` like the package's other two, rather than an Umbraco modal: it has to receive updates
 * while it is open, and it asks before it throws choices away, which an Umbraco sidebar closed with Escape
 * gives no chance to do.
 * @fires uap-rules-apply - The user applied one or more changes.
 * @fires uap-rules-add - The user wants a rule for another page type. The host asks which one and answers with
 * {@link addTarget}.
 * @fires uap-rules-closed - The sidebar closed, whether or not anything was applied.
 */
@customElement('uap-permission-rules-sidebar')
export class UapPermissionRulesSidebarElement extends UmbLitElement {
  #localize = new UmbLocalizationController(this);

  /** What is shown, or null before the first time it is opened. */
  @state() private _input: RulesSidebarInput | null = null;

  /** The rules in the list, the general one first and the others by name. */
  @state() private _targets: ReadonlyArray<RuleTarget> = [];

  /** The choices as they stand, per rule. */
  @state() private _rules: RulesDraft = new Map();

  /** The rule whose permissions are shown. */
  @state() private _chosen = '';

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
    this._targets = input.targets;
    this._rules = createRules(input.targets);
    this._chosen = input.startTarget;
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
    // Another rule can have more columns, and a warning can add a scrollbar that takes room.
    if ((changed.has('_rules') || changed.has('_chosen')) && this._dialog.open) this.#widen();
  }

  /** The width the choices need in columns, once that turned out to be more than the window has. */
  #neededWidth = 0;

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
    const box = this.renderRoot.querySelector<HTMLElement>('.permissions');
    const table = box?.querySelector('table');
    if (!box || !table || this._dialog.classList.contains('stacked')) return;

    const missing = table.offsetWidth - box.clientWidth;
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

  /**
   * Tells the sidebar what is stored for its node now. Call after every refresh; a value it already knows
   * changes nothing, and neither does calling it while the sidebar is closed.
   * @param stored The freshly read entries of every rule of the node, by target and permission. A rule that is
   * missing has nothing stored any more.
   * @param targets The stored rules, so that one somebody else added can be shown. Not needed for a host with
   * only the general rule.
   */
  updateStored(
    stored: ReadonlyMap<string, ReadonlyMap<string, ReadonlyArray<CellEntry>>>,
    targets: ReadonlyArray<RuleTarget> = [],
  ): void {
    if (!this._dialog.open) return;
    for (const target of targets) this.#include(target);
    this._rules = observeRules(this._rules, stored);
  }

  /**
   * Shows a rule for a page type the user picked, with nothing set unless the node has it already.
   * @param target The rule.
   */
  addTarget(target: RuleTarget): void {
    this.#include(target);
    this.#choose(target.target, null);
  }

  /**
   * Puts a rule in the list, unless it is there.
   * @param target The rule.
   */
  #include(target: RuleTarget): void {
    if (this._rules.has(target.target)) return;
    const [general, ...others] = this._targets;
    this._targets = [general!, ...[...others, target].sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }))];
    this._rules = addRule(this._rules, target.target, target.seeds);
  }

  /** Whether something was chosen that has not been applied. */
  get hasUnappliedChoices(): boolean {
    return areRulesTouched(this._rules);
  }

  /** Closes the sidebar without asking, for a host that is leaving the page and has asked already. */
  discard(): void {
    this._dialog.close();
  }

  /**
   * Puts the focus on the current choice of a permission of the chosen rule.
   * @param verb The permission, or null for the first one.
   * @returns The permission's row, if there is one.
   */
  #focusVerb(verb: string | null): Element | null {
    const row = (verb ? this.renderRoot.querySelector(`tr[data-verb="${CSS.escape(verb)}"]`) : null)
      ?? this.renderRoot.querySelector('tr[data-verb]');
    row?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus({ preventScroll: true });
    return row;
  }

  /**
   * Goes to a permission of the chosen rule and lights it up for a moment.
   * @param verb The permission, or null for the first one, which needs no pointing out.
   */
  #goTo(verb: string | null): void {
    const row = this.#focusVerb(verb);
    row?.scrollIntoView({ block: verb ? 'center' : 'nearest' });
    if (!verb || !row) return;
    // Not part of the template: it has to start over when the same permission is clicked again.
    row.classList.remove('arrived');
    void (row as HTMLElement).offsetWidth;
    row.classList.add('arrived');
  }

  /** Starts at the permission the sidebar was opened for. */
  #focusStart(): void {
    this.#goTo(this._input?.focusVerb ?? null);
  }

  /**
   * Shows the permissions of another rule.
   * @param target The rule.
   * @param verb The permission to go to, null for the first one, or undefined to leave the focus where it is.
   */
  #choose(target: string, verb?: string | null): void {
    this._chosen = target;
    if (verb !== undefined) void this.updateComplete.then(() => this.#goTo(verb));
  }

  /**
   * Changes the chosen rule.
   * @param change Works out its new draft.
   */
  #change(change: (draft: RuleDraft) => RuleDraft): void {
    this._rules = updateRule(this._rules, this._chosen, change);
  }

  /**
   * Changes the chosen rule with a button that disappears with it, and gives the focus a place to go: a
   * keyboard user would otherwise be thrown back to the start.
   * @param change Works out its new draft.
   * @param verb The permission to go to, or null for the first one.
   */
  #settle(change: (draft: RuleDraft) => RuleDraft, verb: string | null): void {
    this.#change(change);
    void this.updateComplete.then(() => this.#focusVerb(verb));
  }

  /** Closes the sidebar, after asking if that would throw choices away. */
  async #requestClose(): Promise<void> {
    if (this.#asking) return;
    if (areRulesTouched(this._rules)) {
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
  #add(): void {
    this.dispatchEvent(new CustomEvent<UapRulesAddDetail>('uap-rules-add', { detail: { targets: [...this._rules.keys()] } }));
  }

  /** Opens the help at the concepts behind the choices. */
  #openHelp(): void {
    this.#modalManager?.open(this, UAP_HELP_MODAL, { data: { scrollToConcept: 'allow-deny' } });
  }

  /**
   * Which columns there are: one when no permission has two sides, as for the defaults, for a page type and for
   * an item nothing can lie below.
   * @param draft The permissions of the rule.
   * @returns The columns.
   */
  #sidesOf(draft: RuleDraft): Side[] {
    const layouts = [...draft.values()].map((cell) => cell.layout);
    return layouts.some((l) => !isSingleChoice(l)) ? ['node', 'desc'] : ['node'];
  }

  /**
   * Renders one side of a permission: its three choices and its priority override.
   * @param rule The rule.
   * @param verb The permission.
   * @param name The permission's name.
   * @param cell Its state.
   * @param side The side.
   * @param single Whether it is the only column.
   * @returns The table cell.
   */
  #renderSide(rule: RuleTarget, verb: string, name: string, cell: DraftCell, side: Side, single: boolean): TemplateResult {
    const { layout, choice } = cell;
    const heading = side === 'node' ? rule.nodeLabel : rule.belowLabel;
    const applies = layout.isVirtualRoot || single || (side === 'node' ? layout.nodeApplicable : layout.descApplicable);
    if (!applies) {
      return html`<td><span class="na" data-heading=${heading} title=${rule.notApplicableTitle?.(name) ?? ''}>${this.#localize.term('uap_naChip')}</span></td>`;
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
                  data-label=${rule.sameLabel}
                  aria-pressed=${follows ? 'true' : 'false'}
                  @click=${() => this.#change((d) => followNode(d, verb))}>
                  ${rule.sameLabel}
                </button>`}
            ${CHOICES.map(({ state, label: key }) => html`
              <button
                type="button"
                class="choice ${state}"
                data-label=${this.#localize.term(key)}
                aria-pressed=${!follows && chosen === state ? 'true' : 'false'}
                @click=${() => this.#change((d) => (own ? chooseNode : chooseDesc)(d, verb, state))}>
                ${this.#localize.term(key)}
              </button>
            `)}
          </div>
          <button
            type="button"
            class="override"
            aria-pressed=${override ? 'true' : 'false'}
            aria-label="${label}: ${overrideLabel}"
            title=${this.#localize.term('uap_rulesOverrideText')}
            ?hidden=${follows || chosen === 'inherit'}
            @click=${() => this.#change((d) => (own ? toggleNodeOverride : toggleDescOverride)(d, verb))}>
            <umb-icon name="icon-flag" aria-hidden="true"></umb-icon>
            <span data-label=${overrideLabel}>${overrideLabel}</span>
          </button>
        </div>
      </td>
    `;
  }

  /**
   * Renders the news that somebody else changed a permission: the choice to make, and afterwards, if the
   * user kept their own, a reminder of what applying replaces.
   * @param rule The rule.
   * @param verb The permission.
   * @param cell Its state.
   * @returns The warning, or nothing when there is no such news.
   */
  #renderConflict(rule: RuleTarget, verb: string, cell: DraftCell): TemplateResult | typeof nothing {
    const { status, stored } = cell.open;
    if (status === 'current' || stored === undefined) return nothing;

    const term = wordedFor(rule.surface, (key, ...args) => this.#localize.term(key, ...args));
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
              @click=${() => this.#settle((d) => useStoredValue(d, verb), verb)}></uui-button>
            <uui-button
              look="outline"
              compact
              label=${term('uap_scopeConflictKeepMine')}
              @click=${() => this.#settle((d) => keepOwnChoice(d, verb), verb)}></uui-button>
          </div>
        </div>
      </div>
    `;
  }

  /**
   * Renders the name of a permission with its explanation.
   * @param rule The rule.
   * @param verb The permission.
   * @param name The permission's name.
   * @returns The table header.
   */
  #renderName(rule: RuleTarget, verb: string, name: string): TemplateResult {
    const key = verbHelpKey(verb);
    const help = rule.verbHelp?.[verb] ?? (key ? this.#localize.term(key) : '');
    return html`
      <th scope="row">
        <span class="verb">
          ${name}
          ${help ? html`<uap-help-tip label=${this.#localize.term('uap_rulesHelp', name)} text=${help}></uap-help-tip>` : nothing}
        </span>
      </th>
    `;
  }

  /**
   * Renders one permission with its choices, and below it the warning if there is one.
   * @param rule The rule.
   * @param verb The permission.
   * @param name The permission's name.
   * @param sides The columns.
   * @returns The table rows.
   */
  #renderVerb(rule: RuleTarget, verb: string, name: string, sides: ReadonlyArray<Side>): TemplateResult {
    const cell = this._rules.get(rule.target)?.get(verb);
    if (!cell) {
      const notApplicable = this.#localize.term('uap_naChip');
      const why = rule.notApplicableHelp?.[verb];
      return html`
        <tr>
          ${this.#renderName(rule, verb, name)}
          <td colspan=${sides.length}>
            <span class="na">
              ${notApplicable}
              ${why ? html`<uap-help-tip label=${this.#localize.term('uap_rulesMeaning', notApplicable)} text=${why}></uap-help-tip>` : nothing}
            </span>
          </td>
        </tr>
      `;
    }

    const conflict = this.#renderConflict(rule, verb, cell);
    return html`
      <tr data-verb=${verb} class=${conflict === nothing ? '' : 'has-more'}>
        ${this.#renderName(rule, verb, name)}
        ${sides.map((side) => this.#renderSide(rule, verb, name, cell, side, sides.length === 1))}
      </tr>
      ${conflict === nothing ? nothing : html`<tr class="news"><td colspan=${sides.length + 1}>${conflict}</td></tr>`}
    `;
  }

  /**
   * Renders the heading of a column with choices, with the explanation of the first choice below it.
   * @param rule The rule.
   * @param side The column.
   * @returns The table header.
   */
  #renderHeading(rule: RuleTarget, side: Side): TemplateResult {
    const [heading, help, choice] = side === 'node'
      ? [rule.nodeLabel, rule.nodeHelp, this.#localize.term('uap_rulesNotSet')]
      : [rule.belowLabel, rule.belowHelp, rule.sameLabel];
    return html`
      <th>
        <span class="verb">
          ${heading}
          <uap-help-tip label=${this.#localize.term('uap_rulesMeaning', choice)} text=${help}></uap-help-tip>
        </span>
      </th>
    `;
  }

  /**
   * Renders one rule in the list: what it applies to, and a block per permission as in the table behind the
   * sidebar. The blocks show what is chosen now.
   * @param rule The rule.
   * @param input What is shown.
   * @returns The table row.
   */
  #renderRule(rule: RuleTarget, input: RulesSidebarInput): TemplateResult {
    const draft = this._rules.get(rule.target);
    const isChosen = rule.target === this._chosen;
    const waits = waitsForDecision(this._rules, rule.target);
    return html`
      <tr class=${isChosen ? 'chosen' : ''} @click=${() => this.#choose(rule.target)}>
        <th scope="row" class="who">
          <button type="button" class="rule" aria-pressed=${isChosen ? 'true' : 'false'} title=${rule.label}>
            <umb-icon name=${rule.icon} aria-hidden="true"></umb-icon>
            <span class="label">${rule.label}</span>
            ${waits
              ? html`<uui-icon class="waits" name="icon-alert" title=${this.#localize.term('uap_scopeConflictTitle')}></uui-icon>`
              : nothing}
          </button>
        </th>
        ${input.verbs.map(({ verb, displayName }) => {
          const cell = draft?.get(verb);
          const go = (e: Event): void => {
            e.stopPropagation();
            this.#choose(rule.target, cell ? verb : undefined);
          };
          return html`
            <td title=${cell ? verbName(this.#localize, verb, displayName) : (rule.notApplicableHelp?.[verb] ?? '')} @click=${go}>
              ${cell
                ? html`<uap-perm-block
                    .info=${scopeStateInfo(cell.choice, cell.layout)}
                    priority-override-title=${this.#localize.term('uap_priorityOverrideBadgeTitle')}></uap-perm-block>`
                : html`<uap-perm-block na></uap-perm-block>`}
            </td>
          `;
        })}
        <td class="end"></td>
      </tr>
    `;
  }

  /**
   * Renders the list of rules.
   * @param input What is shown.
   * @returns The box.
   */
  #renderList(input: RulesSidebarInput): TemplateResult {
    return html`
      <uui-box class="rules" headline=${input.listTitle}>
        <div class="scroller">
          <table>
            <thead>
              <tr>
                <th class="who">${this.#localize.term('uap_rulesAppliesTo')}</th>
                ${input.verbs.map((v) => html`<th title=${verbName(this.#localize, v.verb, v.displayName)}>${v.displayName}</th>`)}
                <td class="end"></td>
              </tr>
            </thead>
            <tbody>${this._targets.map((rule) => this.#renderRule(rule, input))}</tbody>
          </table>
        </div>
        ${input.addLabel
          ? html`<uui-button class="add" look="placeholder" label=${input.addLabel} @click=${() => this.#add()}></uui-button>`
          : nothing}
      </uui-box>
    `;
  }

  /**
   * Renders the content of the sidebar.
   * @param input What to show.
   * @returns The layout.
   */
  #renderContent(input: RulesSidebarInput): TemplateResult {
    const rule = this._targets.find((t) => t.target === this._chosen) ?? this._targets[0];
    const draft = rule ? this._rules.get(rule.target) : undefined;
    // The sidebar is closed, and empties itself.
    if (!rule || !draft) return html``;
    const sides = this.#sidesOf(draft);
    const removeLabel = this._targets.length > 1 ? (rule.removeAmongLabel ?? rule.removeLabel) : rule.removeLabel;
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
        ${this.#renderList(input)}
        <uui-box class="permissions" headline=${rule.label}>
          ${rule.text ? html`<p class="lead">${rule.text}</p>` : nothing}
          <table>
            <thead>
              <tr>
                <th>${this.#localize.term('uap_rulesPermission')}</th>
                ${sides.map((side) => this.#renderHeading(rule, side))}
              </tr>
            </thead>
            <tbody>
              ${input.verbs.map((v) => this.#renderVerb(rule, v.verb, verbName(this.#localize, v.verb, v.displayName), sides))}
            </tbody>
          </table>
        </uui-box>
        ${!removeLabel
          ? nothing
          : html`<uui-button
              slot="footer-info"
              class="remove"
              color="danger"
              look="default"
              label=${removeLabel}
              ?disabled=${isDraftEmpty(draft)}
              @click=${() => this.#settle(clearDraft, null)}></uui-button>`}
        <div slot="actions">
          <uui-button label=${this.#localize.term('uap_cancel')} @click=${() => void this.#requestClose()}></uui-button>
          <uui-button
            look="primary"
            color="positive"
            label=${this.#localize.term('uap_apply')}
            ?disabled=${!canApplyRules(this._rules)}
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

    .rules, .permissions { --uui-box-default-padding: 0; }
    .rules { margin-bottom: var(--uui-size-space-5); }
    .rules .scroller { overflow-x: auto; }
    /* Fixed, so that the columns stay where they are when the blocks change. */
    .rules table { min-width: 860px; table-layout: fixed; }
    .rules :is(th, td) { padding: 4px 2px; text-align: center; }
    .rules thead th {
      overflow: hidden;
      text-overflow: ellipsis;
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size, 12px);
    }
    .rules .who { width: 200px; padding-left: var(--uui-size-space-5); text-align: left; }
    /* The room at the end, in a column of its own: otherwise the last block would be narrower than the others. */
    .rules .end { width: calc(var(--uui-size-space-5) - 2px); padding: 0; }
    .rules tbody tr { cursor: pointer; }
    .rules tbody tr:last-child > * { border-bottom: 1px solid var(--uui-color-border); }
    .rules tbody tr:hover > * { background: var(--uui-color-surface-emphasis); }
    /* Not Umbraco's own colour for something chosen, which looks like a Deny here. */
    .rules .chosen > * { background: var(--uui-color-surface-alt); }
    .rules .chosen > .who { box-shadow: inset 4px 0 0 var(--uui-color-selected); }
    .rule {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
      width: 100%;
      padding: 4px 0;
      border: none;
      background: none;
      color: inherit;
      text-align: left;
    }
    .rule :is(umb-icon, uui-icon) { flex: none; font-size: 16px; }
    .rule .label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .chosen .label { font-weight: bold; }
    .waits { margin-left: auto; color: var(--uui-color-danger); }
    .rules uap-perm-block { --uap-perm-block-height: 24px; }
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
    /* Lights up the permission that was clicked in the grid, and then lets it be like the others. */
    tr.arrived > * { animation: arrived 2s ease-out; }
    @keyframes arrived {
      from { background-color: color-mix(in srgb, var(--uui-color-focus) 22%, transparent); }
    }
    tr.has-more > * { border-bottom: none; }
    .verb { display: inline-flex; align-items: center; gap: var(--uui-size-space-2); }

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

    .na { display: inline-flex; align-items: center; gap: var(--uui-size-space-2); color: var(--uui-color-text-alt); font-size: var(--uui-type-small-size, 12px); }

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
