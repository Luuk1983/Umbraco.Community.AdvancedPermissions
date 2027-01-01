import { html, css, nothing, customElement, state } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import type { CellEntry } from '../../live/conflict.js';
import { scopeStateInfo } from '../../utils/cell-info.js';
import {
  clearDraft,
  isDraftEmpty,
  keepOwnChoice,
  useStoredValue,
  type DraftCell,
  type DraftSeed,
  type RuleDraft,
} from '../../utils/rule-draft.js';
import { addRule, createRules, observeRules, updateRule, waitsForDecision } from '../../utils/rules-draft.js';
import type { RuleSurface } from '../../utils/rule-wording.js';
import { isSingleChoice } from '../../utils/scope-dialog-state.js';
import { verbHelpKey, verbName } from '../../utils/verb-name.js';
import { renderRuleChoices, renderRuleConflict, type RuleSide } from '../rendering/rule-choices.js';
import { rulesSidebarStyles, UapRulesSidebarBase, type RulesSidebarHeader } from './rules-sidebar.base.js';
import '../../help/uap-help-tip.element.js';
import './uap-perm-block.element.js';

export type { UapRulesAddDetail, UapRulesApplyDetail } from './rules-sidebar.base.js';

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
export interface RulesSidebarInput extends RulesSidebarHeader {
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
 * How it opens, closes and hands over the changes is in {@link UapRulesSidebarBase}.
 * @fires uap-rules-apply - The user applied one or more changes.
 * @fires uap-rules-add - The user wants a rule for another page type. The host asks which one and answers with
 * {@link addTarget}.
 * @fires uap-rules-closed - The sidebar closed, whether or not anything was applied.
 */
@customElement('uap-permission-rules-sidebar')
export class UapPermissionRulesSidebarElement extends UapRulesSidebarBase {
  protected override readonly helpConcept = 'allow-deny';
  protected override readonly discardTerm = 'uap_rulesDiscardBody';

  /** What is shown, or null before the first time it is opened. */
  @state() private _input: RulesSidebarInput | null = null;

  /** The rules in the list, the general one first and the others by name. */
  @state() private _targets: ReadonlyArray<RuleTarget> = [];

  /** The rule whose permissions are shown. */
  @state() private _chosen = '';

  /** Looks up a localized text. */
  #term = (key: string, ...args: unknown[]): string => this.localizer.term(key, ...args);

  /**
   * Opens the sidebar.
   * @param input What to show.
   */
  open(input: RulesSidebarInput): void {
    this._input = input;
    this._targets = input.targets;
    this._rules = createRules(input.targets);
    this._chosen = input.startTarget;
    this.show();
  }

  override updated(changed: Map<PropertyKey, unknown>): void {
    super.updated(changed);
    // Another rule can have more columns, and a warning can add a scrollbar that takes room.
    if (changed.has('_rules') || changed.has('_chosen')) this.refit();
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
  protected override focusStart(): void {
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

  /**
   * Which columns there are: one when no permission has two sides, as for the defaults, for a page type and for
   * an item nothing can lie below.
   * @param draft The permissions of the rule.
   * @returns The columns.
   */
  #sidesOf(draft: RuleDraft): RuleSide[] {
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
  #renderSide(rule: RuleTarget, verb: string, name: string, cell: DraftCell, side: RuleSide, single: boolean): TemplateResult {
    const { layout } = cell;
    const heading = side === 'node' ? rule.nodeLabel : rule.belowLabel;
    const applies = layout.isVirtualRoot || single || (side === 'node' ? layout.nodeApplicable : layout.descApplicable);
    if (!applies) {
      return html`<td><span class="na" data-heading=${heading} title=${rule.notApplicableTitle?.(name) ?? ''}>${this.localizer.term('uap_naChip')}</span></td>`;
    }

    return html`
      <td>
        ${renderRuleChoices({
          verb,
          name,
          heading,
          sameLabel: rule.sameLabel,
          cell,
          side,
          term: this.#term,
          change: (change) => this.#change(change),
        })}
      </td>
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
    const help = rule.verbHelp?.[verb] ?? (key ? this.localizer.term(key) : '');
    return html`
      <th scope="row">
        <span class="verb">
          ${name}
          ${help ? html`<uap-help-tip label=${this.localizer.term('uap_rulesHelp', name)} text=${help}></uap-help-tip>` : nothing}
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
  #renderVerb(rule: RuleTarget, verb: string, name: string, sides: ReadonlyArray<RuleSide>): TemplateResult {
    const cell = this._rules.get(rule.target)?.get(verb);
    if (!cell) {
      const notApplicable = this.localizer.term('uap_naChip');
      const why = rule.notApplicableHelp?.[verb];
      return html`
        <tr>
          ${this.#renderName(rule, verb, name)}
          <td colspan=${sides.length}>
            <span class="na">
              ${notApplicable}
              ${why ? html`<uap-help-tip label=${this.localizer.term('uap_rulesMeaning', notApplicable)} text=${why}></uap-help-tip>` : nothing}
            </span>
          </td>
        </tr>
      `;
    }

    const conflict = renderRuleConflict({
      surface: rule.surface,
      cell,
      term: this.#term,
      useStored: () => this.#settle((d) => useStoredValue(d, verb), verb),
      keepMine: () => this.#settle((d) => keepOwnChoice(d, verb), verb),
    });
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
  #renderHeading(rule: RuleTarget, side: RuleSide): TemplateResult {
    const [heading, help, choice] = side === 'node'
      ? [rule.nodeLabel, rule.nodeHelp, this.localizer.term('uap_rulesNotSet')]
      : [rule.belowLabel, rule.belowHelp, rule.sameLabel];
    return html`
      <th>
        <span class="verb">
          ${heading}
          <uap-help-tip label=${this.localizer.term('uap_rulesMeaning', choice)} text=${help}></uap-help-tip>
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
              ? html`<uui-icon class="waits" name="icon-alert" title=${this.localizer.term('uap_scopeConflictTitle')}></uui-icon>`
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
            <td title=${cell ? verbName(this.localizer, verb, displayName) : (rule.notApplicableHelp?.[verb] ?? '')} @click=${go}>
              ${cell
                ? html`<uap-perm-block
                    .info=${scopeStateInfo(cell.choice, cell.layout)}
                    priority-override-title=${this.localizer.term('uap_priorityOverrideBadgeTitle')}></uap-perm-block>`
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
                <th class="who">${this.localizer.term('uap_rulesAppliesTo')}</th>
                ${input.verbs.map((v) => html`<th title=${verbName(this.localizer, v.verb, v.displayName)}>${v.displayName}</th>`)}
                <td class="end"></td>
              </tr>
            </thead>
            <tbody>${this._targets.map((rule) => this.#renderRule(rule, input))}</tbody>
          </table>
        </div>
        ${input.addLabel
          ? html`<uui-button class="add" look="placeholder" label=${input.addLabel} @click=${() => this.requestType()}></uui-button>`
          : nothing}
      </uui-box>
    `;
  }

  /**
   * Renders the content of the sidebar.
   * @param input What to show.
   * @returns The content, or nothing when there is nothing to show.
   */
  #renderContent(input: RulesSidebarInput): TemplateResult | typeof nothing {
    const rule = this._targets.find((t) => t.target === this._chosen) ?? this._targets[0];
    const draft = rule ? this._rules.get(rule.target) : undefined;
    // The sidebar is closed, and empties itself.
    if (!rule || !draft) return nothing;
    const sides = this.#sidesOf(draft);
    const removeLabel = this._targets.length > 1 ? (rule.removeAmongLabel ?? rule.removeLabel) : rule.removeLabel;
    return html`
      ${this.#renderList(input)}
      <uui-box class="permissions" headline=${rule.label}>
        ${rule.text ? html`<p class="lead">${rule.text}</p>` : nothing}
        <table>
          <thead>
            <tr>
              <th>${this.localizer.term('uap_rulesPermission')}</th>
              ${sides.map((side) => this.#renderHeading(rule, side))}
            </tr>
          </thead>
          <tbody>
            ${input.verbs.map((v) => this.#renderVerb(rule, v.verb, verbName(this.localizer, v.verb, v.displayName), sides))}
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
    `;
  }

  override render(): TemplateResult {
    const input = this._input;
    return this.renderDialog(input, () => (input ? this.#renderContent(input) : nothing));
  }

  static override styles = [...rulesSidebarStyles, css`
    .rules { --uui-box-default-padding: 0; margin-bottom: var(--uui-size-space-5); }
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
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'uap-permission-rules-sidebar': UapPermissionRulesSidebarElement;
  }
}

export default UapPermissionRulesSidebarElement;
