import { css, customElement, html, nothing, state } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import type { CellEntry } from '../live/conflict.js';
import { rulesSidebarStyles, UapRulesSidebarBase, type RulesSidebarHeader } from '../shared/components/rules-sidebar.base.js';
import { renderRuleChoices, renderRuleConflict, type RuleSide } from '../shared/rendering/rule-choices.js';
import { keepOwnChoice, useStoredValue, type DraftSeed, type RuleDraft } from '../utils/rule-draft.js';
import { addRule, createRules, observeRules, updateRule } from '../utils/rules-draft.js';
import { clearCreateDraft, CREATE_VERB, hasNothingSet } from './create-rules.js';
import '../help/uap-help-tip.element.js';

/** One rule of the page: its default behaviour, or the one for a page type. */
export interface CreateMenuTarget {
  /** What the rule is about; see `rule-targets`. */
  target: string;
  /** What it applies to. */
  label: string;
  /** The icon in front of the label. */
  icon: string;
  /** Whether it is the default behaviour. */
  isDefault: boolean;
  /** What to start with. */
  seed: DraftSeed;
}

/** Everything the sidebar needs to show one page, or the whole site. */
export interface CreateMenuSidebarInput extends RulesSidebarHeader {
  /** Whether the rules are for the whole site. */
  isWholeSite: boolean;
  /** The rules. The default behaviour is always among them. */
  targets: ReadonlyArray<CreateMenuTarget>;
  /** The rule to start at, or null for the default behaviour. */
  startTarget: string | null;
}

/**
 * Edits what one user group finds in the create menu of one page: the default behaviour, and below it a line per
 * page type with a rule. Every rule is about the same thing, so unlike in the content editor there is nothing to
 * choose between, and everything is on screen at once.
 *
 * The host opens it with {@link open}, reports every fresh read through {@link updateStored} while it is open, and
 * listens for the events of {@link UapRulesSidebarBase}.
 */
@customElement('uap-create-menu-sidebar')
export class UapCreateMenuSidebarElement extends UapRulesSidebarBase {
  protected override readonly helpConcept = 'default-behaviour';
  protected override readonly discardTerm = 'uap_createMenu_discardBody';

  /** What is shown, or null before the first time it is opened. */
  @state() private _input: CreateMenuSidebarInput | null = null;

  /** The rules, in any order. */
  @state() private _targets: ReadonlyArray<CreateMenuTarget> = [];

  /** Looks up a localized text. */
  #term = (key: string, ...args: unknown[]): string => this.localizer.term(key, ...args);

  /**
   * Opens the sidebar.
   * @param input What to show.
   */
  open(input: CreateMenuSidebarInput): void {
    this._input = input;
    this._targets = input.targets;
    this._rules = createRules(input.targets.map(({ target, seed }) => ({ target, seeds: [seed] })));
    this.show();
  }

  override updated(changed: Map<PropertyKey, unknown>): void {
    super.updated(changed);
    if (changed.has('_rules')) this.refit();
  }

  /**
   * Tells the sidebar what is stored for its page now. Call after every refresh; a value it already knows changes
   * nothing, and neither does calling it while the sidebar is closed.
   * @param stored The freshly read entries of every rule of the page, by target and permission. A rule that is
   * missing has nothing stored any more.
   * @param targets The stored rules, so that one somebody else added can be shown.
   */
  updateStored(
    stored: ReadonlyMap<string, ReadonlyMap<string, ReadonlyArray<CellEntry>>>,
    targets: ReadonlyArray<CreateMenuTarget> = [],
  ): void {
    if (!this._dialog.open) return;
    for (const target of targets) this.#include(target);
    this._rules = observeRules(this._rules, stored);
  }

  /**
   * Shows a rule for a page type the user picked, with nothing set unless the page has it already.
   * @param target The rule.
   */
  addTarget(target: CreateMenuTarget): void {
    this.#include(target);
    void this.updateComplete.then(() => this.#goTo(target.target));
  }

  /**
   * Adds a rule, unless it is there.
   * @param target The rule.
   */
  #include(target: CreateMenuTarget): void {
    if (this._rules.has(target.target)) return;
    this._targets = [...this._targets, target];
    this._rules = addRule(this._rules, target.target, [target.seed]);
  }

  /** Starts at the rule the sidebar was opened for. */
  protected override focusStart(): void {
    this.#goTo(this._input?.startTarget ?? null);
  }

  /**
   * Puts the focus on the current choice of a rule.
   * @param target The rule, or null for the first one.
   * @returns The rule's row, if there is one.
   */
  #focusRule(target: string | null): HTMLElement | null {
    const rows = [...this.renderRoot.querySelectorAll<HTMLElement>('tr[data-target]')];
    const row = rows.find((r) => r.dataset.target === target) ?? rows[0] ?? null;
    row?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus({ preventScroll: true });
    return row;
  }

  /**
   * Goes to a rule and lights it up for a moment.
   * @param target The rule, or null for the first one, which needs no pointing out.
   */
  #goTo(target: string | null): void {
    const row = this.#focusRule(target);
    row?.scrollIntoView({ block: target ? 'center' : 'nearest' });
    if (!target || !row) return;
    // Not part of the template: it has to start over when the same rule is opened again.
    row.classList.remove('arrived');
    void row.offsetWidth;
    row.classList.add('arrived');
  }

  /**
   * Changes a rule.
   * @param target The rule.
   * @param change Works out its new draft.
   */
  #change(target: string, change: (draft: RuleDraft) => RuleDraft): void {
    this._rules = updateRule(this._rules, target, change);
  }

  /**
   * Changes a rule with a button that disappears with it, and gives the focus a place to go: a keyboard user would
   * otherwise be thrown back to the start.
   * @param target The rule.
   * @param change Works out its new draft.
   */
  #settle(target: string, change: (draft: RuleDraft) => RuleDraft): void {
    this.#change(target, change);
    void this.updateComplete.then(() => this.#focusRule(target));
  }

  /** Takes every choice on the page away. */
  #removeAll(): void {
    const isWholeSite = this._input?.isWholeSite === true;
    for (const { target, isDefault } of this._targets) {
      this.#change(target, (draft) => clearCreateDraft(draft, isWholeSite && isDefault));
    }
    void this.updateComplete.then(() => this.#focusRule(null));
  }

  /** Whether no rule of the page has anything set. */
  get #isEmpty(): boolean {
    const isWholeSite = this._input?.isWholeSite === true;
    return this._targets.every(({ target, isDefault }) => {
      const draft = this._rules.get(target);
      return !draft || hasNothingSet(draft, isWholeSite && isDefault);
    });
  }

  /**
   * Renders the heading of a column with choices, with the explanation of the first choice below it.
   * @param heading The heading.
   * @param choice The first choice.
   * @param help What it means, or empty for no explanation.
   * @returns The table header.
   */
  #renderHeading(heading: string, choice: string, help: string): TemplateResult {
    return html`
      <th>
        <span class="heading">
          ${heading}
          ${help ? html`<uap-help-tip label=${this.#term('uap_rulesMeaning', choice)} text=${help}></uap-help-tip>` : nothing}
        </span>
      </th>
    `;
  }

  /**
   * Renders one rule with its choices, and below it the warning if there is one.
   * @param rule The rule.
   * @param sides The columns, with their headings.
   * @param isWholeSite Whether the rule is for the whole site.
   * @returns The table rows.
   */
  #renderRule(rule: CreateMenuTarget, sides: ReadonlyArray<readonly [RuleSide, string]>, isWholeSite: boolean): TemplateResult {
    const cell = this._rules.get(rule.target)?.get(CREATE_VERB);
    if (!cell) return html``;
    const conflict = renderRuleConflict({
      surface: 'create',
      cell,
      term: this.#term,
      useStored: () => this.#settle(rule.target, (d) => useStoredValue(d, CREATE_VERB)),
      keepMine: () => this.#settle(rule.target, (d) => keepOwnChoice(d, CREATE_VERB)),
    });
    return html`
      <tr data-target=${rule.target} class=${conflict === nothing ? '' : 'has-more'}>
        <th scope="row">
          <span class="name ${rule.isDefault ? 'default' : ''}" title=${rule.label}>
            <umb-icon name=${rule.icon} aria-hidden="true"></umb-icon>
            <span>${rule.label}</span>
          </span>
        </th>
        ${sides.map(([side, heading]) => html`
          <td>
            ${renderRuleChoices({
              verb: CREATE_VERB,
              name: rule.label,
              heading,
              sameLabel: this.#term('uap_rulesSame'),
              cell,
              side,
              alwaysSet: isWholeSite && rule.isDefault,
              term: this.#term,
              change: (change) => this.#change(rule.target, change),
            })}
          </td>
        `)}
      </tr>
      ${conflict === nothing ? nothing : html`<tr class="news"><td colspan=${sides.length + 1}>${conflict}</td></tr>`}
    `;
  }

  /**
   * Renders a table with rules.
   * @param rules The rules.
   * @param nameHeader The heading above the names.
   * @param isWholeSite Whether the rules are for the whole site.
   * @returns The table.
   */
  #renderTable(rules: ReadonlyArray<CreateMenuTarget>, nameHeader: string, isWholeSite: boolean): TemplateResult {
    const thisNode = this.#term(isWholeSite ? 'uap_rulesEverywhere' : 'uap_rulesThisNode');
    const below = this.#term('uap_rulesBelow');
    const notSet = this.#term('uap_rulesNotSet');
    // The default behaviour of the whole site is always set.
    const canBeUnset = !isWholeSite || rules.some((rule) => !rule.isDefault);
    // What counts then is the default behaviour for a page type, and what is above the page for that itself.
    const pageText = rules.some((rule) => rule.isDefault) ? 'uap_createMenu_notSetText' : 'uap_createMenu_notSetTypeText';
    const notSetHelp = this.#term(
      'uap_rulesMeans', notSet, this.#term(isWholeSite ? 'uap_createMenu_notSetSiteText' : pageText));
    const sides: ReadonlyArray<readonly [RuleSide, string]> = isWholeSite ? [['node', thisNode]] : [['node', thisNode], ['desc', below]];
    return html`
      <table>
        <thead>
          <tr>
            <th>${nameHeader}</th>
            ${this.#renderHeading(thisNode, notSet, canBeUnset ? notSetHelp : '')}
            ${isWholeSite ? nothing : this.#renderHeading(below, this.#term('uap_rulesSame'), this.#term('uap_rulesSameText'))}
          </tr>
        </thead>
        <tbody>${rules.map((rule) => this.#renderRule(rule, sides, isWholeSite))}</tbody>
      </table>
    `;
  }

  /**
   * Renders the content of the sidebar.
   * @param input What to show.
   * @returns The content, or nothing when the sidebar is closed and has emptied itself.
   */
  #renderContent(input: CreateMenuSidebarInput): TemplateResult | typeof nothing {
    if (this._rules.size === 0) return nothing;
    const byDefault = this._targets.filter((rule) => rule.isDefault);
    const types = this._targets
      .filter((rule) => !rule.isDefault)
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
    const removeLabel = this.#term('uap_createMenu_removeAll');
    return html`
      <uui-box class="permissions" headline=${this.#term('uap_createMenu_default')}>
        <p class="lead">${this.#term('uap_createMenu_defaultText')}</p>
        ${this.#renderTable(byDefault, '', input.isWholeSite)}
      </uui-box>
      <uui-box class="permissions" headline=${this.#term('uap_createMenu_pageTypes')}>
        ${types.length > 0
          ? this.#renderTable(types, this.#term('uap_rulesAppliesTo'), input.isWholeSite)
          : html`<p class="lead none">${this.#term('uap_createMenu_noTypes')}</p>`}
        <uui-button
          class="add"
          look="placeholder"
          label=${this.#term('uap_rulesAddType')}
          @click=${() => this.requestType()}></uui-button>
      </uui-box>
      <uui-button
        slot="footer-info"
        class="remove"
        color="danger"
        look="default"
        label=${removeLabel}
        ?disabled=${this.#isEmpty}
        @click=${() => this.#removeAll()}></uui-button>
    `;
  }

  override render(): TemplateResult {
    const input = this._input;
    return this.renderDialog(input, () => (input ? this.#renderContent(input) : nothing));
  }

  static override styles = [...rulesSidebarStyles, css`
    uui-box + uui-box { margin-top: var(--uui-size-space-5); }
    .lead.none { border-bottom: none; padding-bottom: 0; color: var(--uui-color-text-alt); }

    /* As wide in both tables, whatever the names are, so that the choices line up. */
    .name, .heading { display: flex; align-items: center; gap: var(--uui-size-space-2); }
    .name { width: 260px; }
    .name umb-icon { flex: none; font-size: 16px; }
    .name > span { overflow: hidden; text-overflow: ellipsis; }
    .name.default > span { font-style: italic; }
    .stacked .name { width: auto; max-width: 100%; }

    /* The last line of the table is above a button here. */
    .permissions table + .add { margin-top: var(--uui-size-space-4); }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'uap-create-menu-sidebar': UapCreateMenuSidebarElement;
  }
}

export default UapCreateMenuSidebarElement;
