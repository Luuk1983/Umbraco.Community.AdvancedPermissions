import {
  html,
  css,
  nothing,
  customElement,
  property,
  state,
  query,
} from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UmbLocalizationController } from '@umbraco-cms/backoffice/localization-api';
import { composeEntries, type PendingVerbEntries } from '../../utils/compose-entries.js';
import type { CellInfo } from '../../utils/cell-info.js';
import type { PermissionScope } from '../../models/permission.models.js';
import { scopeStateFromEntries, type ScopeState, type TriState } from '../../utils/scope-dialog-state.js';
import type { CellEntry } from '../../live/conflict.js';
import { acceptStored, canApply, keepMine, observeStored, openCell, type OpenCell } from '../../live/open-cell.js';
import './uap-perm-block.element.js';
import '../../help/uap-info-icon.element.js';

/** What `uap-scope-apply` carries. */
export interface UapScopeApplyDetail {
  /** The entries the user chose; empty for "inherit". */
  entries: PendingVerbEntries;
  /** What the dialog last knew to be stored for the cell, or undefined when it did not know. */
  stored: ReadonlyArray<CellEntry> | undefined;
}

/**
 * Shared scope-picker dialog used by both the Permissions Editor and the new doc-type
 * Permissions Editor. The dialog owns its in-progress state (`_nodeState`, `_descState`,
 * `_sameAsNode`). The parent opens it via `open()` after setting the initial-state props,
 * and listens for the `uap-scope-apply` custom event to receive the composed entries.
 *
 * While it is open the parent reports every fresh read of the cell through `updateStored()`. When
 * somebody else changed the cell, the dialog shows what is stored now and refuses to apply until the
 * user has chosen between that and their own selection. The grid behind the dialog has by then
 * adopted the other person's value and its concurrency stamp, so this is the only point at which
 * overwriting it can still be a decision rather than an accident.
 */
@customElement('uap-permission-scope-dialog')
export class UapPermissionScopeDialogElement extends UmbLitElement {
  #localize = new UmbLocalizationController(this);

  /** The action label used in the dialog headline ("Read", "Create News Article", …). */
  @property() verb = '';

  /** The node name used in the dialog headline. */
  @property() nodeName = '';

  /**
   * When true, the dialog renders the simple virtual-root layout (one row of three tiles).
   * When false, it renders the full node + descendants layout.
   */
  @property({ type: Boolean }) isVirtualRoot = false;

  /**
   * Label override for the non-virtual-root "Inherit" tile. Defaults to the `uap_inherit`
   * localization. The doc-type editor passes `"Not set"` instead because doc-type rows
   * don't inherit through the content tree the way node-level rows do.
   */
  @property() inheritLabel = '';

  /**
   * Optional override for the dialog headline. When empty the standard
   * "Set {verb} permission for '{nodeName}'" headline is used. Callers with a different framing
   * (e.g. the library element-type editor: "Create '{type}' in the Library") supply their own.
   */
  @property() headlineOverride = '';

  /**
   * Optional overrides for the three single-row tile labels (single/virtual-root layout only). When empty
   * each falls back to the virtual-root label (in virtual-root mode) or the plain Inherit/Allow/Deny label.
   * Kept domain-agnostic: the library element-type editor passes Library-appropriate wording, but the
   * dialog itself stays free of element-type knowledge.
   */
  @property() singleInheritLabel = '';
  @property() singleAllowLabel = '';
  @property() singleDenyLabel = '';

  /**
   * Optional overrides for the single-row result-preview text. <see cref="singlePreviewSet"/> builds the
   * Allow/Deny description from the localized action word; <see cref="singlePreviewInherit"/> is the
   * Inherit description. Both apply only in virtual-root single mode; empty/undefined keeps the defaults.
   */
  @property({ attribute: false }) singlePreviewSet: ((action: string) => string) | undefined = undefined;
  @property() singlePreviewInherit = '';

  /**
   * Whether the "this node" side can be set. Defaults to true. The library editor sets this false for
   * element-only verbs on a folder (the folder itself isn't an element, but the rule still applies to
   * the elements inside it), collapsing the dialog to a single descendants-scoped choice.
   */
  @property({ type: Boolean }) nodeApplicable = true;

  /**
   * Whether the "descendants" side can be set. Defaults to true. The library editor sets this false for
   * leaf elements (which have no descendants), collapsing the dialog to a single this-node choice.
   */
  @property({ type: Boolean }) descApplicable = true;

  /**
   * Initial state pushed from the parent each time the dialog opens. Internal state is
   * resynced from these in `open()`, so the parent can mutate them between opens.
   */
  @property({ attribute: false }) initialNodeState: TriState = 'inherit';
  @property({ attribute: false }) initialDescState: TriState = 'inherit';
  @property({ attribute: false }) initialSameAsNode = true;

  /**
   * Initial values of the per-column priority-override checkboxes. Each side can be flagged
   * independently. A side's checkbox is only enabled when that side actually has a rule
   * (its tri-state isn't Inherit, and for the descendant side, only when it differs from the node).
   */
  @property({ attribute: false }) initialNodeIsPriorityOverride = false;
  @property({ attribute: false }) initialDescIsPriorityOverride = false;

  @state() private _nodeState: TriState = 'inherit';
  @state() private _descState: TriState = 'inherit';
  @state() private _sameAsNode = true;
  @state() private _nodeIsPriorityOverride = false;
  @state() private _descIsPriorityOverride = false;

  /** What is stored for the open cell, and whether a change to it is waiting for a decision. */
  @state() private _cell: OpenCell = openCell(undefined);

  @query('dialog') private _dialog!: HTMLDialogElement;

  /**
   * Opens the modal. Call after setting the initial-state properties so the dialog reflects
   * the cell that was just clicked. The working state is resynced from the initial-state
   * properties on every open (see {@link #syncFromInitial}) so a previous, unapplied
   * selection never leaks into a freshly opened cell.
   * @param stored What is stored for the cell, which is not necessarily what the dialog starts on:
   * a cell with an unsaved edit starts on that. Undefined when the caller does not know, which is
   * the case for a flagged cell, whose baseline is frozen.
   */
  open(stored: ReadonlyArray<CellEntry> | undefined): void {
    this._cell = openCell(stored);
    this.#syncFromInitial();
    void this.updateComplete.then(() => this._dialog.showModal());
  }

  /**
   * Tells the dialog what is stored for its cell now. Call after every refresh; a value the dialog
   * already knows changes nothing. Harmless while the dialog is closed, because {@link open} starts
   * afresh.
   * @param theirs The cell's freshly-read entries.
   */
  updateStored(theirs: ReadonlyArray<CellEntry>): void {
    this._cell = observeStored(this._cell, theirs);
  }

  /** Puts the stored value in the dialog in place of the user's selection. It can still be changed. */
  #useStored(): void {
    const state = scopeStateFromEntries(this._cell.stored ?? [], this);
    this._nodeState = state.nodeState;
    this._descState = state.descState;
    this._sameAsNode = state.sameAsNode;
    this._nodeIsPriorityOverride = state.nodeOverride;
    this._descIsPriorityOverride = state.descOverride;
    this._cell = acceptStored(this._cell);
  }

  /** Leaves the user's selection as it is, now that they know what it replaces. */
  #keepMine(): void {
    this._cell = keepMine(this._cell);
  }

  /**
   * Resets the in-progress working state (`_nodeState`, `_descState`, `_sameAsNode`, and the two
   * priority-override flags) from the `initial*` properties. Called from {@link open} so the dialog
   * always reflects the clicked cell's stored state — including when the incoming values are identical
   * to the previous open (e.g. two different "inherit" cells), where relying on Lit's property-change
   * detection would skip the resync and leave the previous selection on screen.
   */
  #syncFromInitial(): void {
    this._nodeState = this.initialNodeState;
    this._descState = this.initialDescState;
    this._sameAsNode = this.initialSameAsNode;
    this._nodeIsPriorityOverride = this.initialNodeIsPriorityOverride;
    this._descIsPriorityOverride = this.initialDescIsPriorityOverride;
  }

  /**
   * Whether the dialog renders a single row of tiles rather than the node + descendants split. True for
   * the virtual root and for any cell where only one side applies (a leaf element, or an element-only
   * verb on a folder).
   */
  get #isSingle(): boolean {
    return this.isVirtualRoot || !this.nodeApplicable || !this.descApplicable;
  }

  /**
   * The scope a single-row choice maps to: the virtual root and leaf elements use
   * <c>ThisNodeAndDescendants</c> / <c>ThisNodeOnly</c>; an element-only verb on a folder applies to the
   * items inside, so it uses <c>DescendantsOnly</c>.
   */
  get #singleScope(): PermissionScope {
    if (this.isVirtualRoot) return 'ThisNodeAndDescendants';
    if (!this.descApplicable) return 'ThisNodeOnly';
    return 'DescendantsOnly';
  }

  /**
   * True when the dialog represents an element-only verb on a folder: the verb has no meaning on the
   * folder node itself, so the single choice applies to the elements inside it (descendants only). This
   * drives both the two-part (N/A on the folder + chosen state on the items inside) result preview and
   * the wording, so it doesn't read as an ordinary "no permission set on this node".
   */
  get #isElementOnlyFolder(): boolean {
    return !this.isVirtualRoot && !this.nodeApplicable && this.descApplicable;
  }

  /**
   * Builds the entries the parent should persist and emits them on `uap-scope-apply`.
   * Single-row layouts emit one entry with `#singleScope`; the split layout uses `composeEntries`.
   * Does nothing while a change to the stored value is waiting for a decision.
   */
  #apply(): void {
    if (!canApply(this._cell)) return;

    // A side's flag is only meaningful when that side has a rule. Force false otherwise.
    const nodeFlag = this._nodeState === 'inherit' ? false : this._nodeIsPriorityOverride;
    const descEnabled = !this._sameAsNode && this._descState !== 'inherit';
    const descFlag = descEnabled ? this._descIsPriorityOverride : false;

    let entries: PendingVerbEntries;
    if (this.#isSingle) {
      entries = this._nodeState === 'inherit'
        ? []
        : [{
            state: this._nodeState === 'allow' ? 'Allow' : 'Deny',
            scope: this.#singleScope,
            isPriorityOverride: nodeFlag,
          }];
    } else {
      entries = composeEntries(this._nodeState, this._descState, this._sameAsNode, nodeFlag, descFlag);
    }

    this.dispatchEvent(new CustomEvent<UapScopeApplyDetail>('uap-scope-apply', {
      detail: { entries, stored: this._cell.stored },
      bubbles: true,
      composed: true,
    }));
    this._dialog.close();
  }

  /**
   * Computes the preview cell info from the current dialog state.
   */
  #previewInfo(): CellInfo {
    const nodeOverride = this._nodeState !== 'inherit' && this._nodeIsPriorityOverride;
    const descEnabled = !this._sameAsNode && this._descState !== 'inherit';
    const descOverride = descEnabled && this._descIsPriorityOverride;

    if (this.#isSingle) {
      // Element-only verb on a folder: the result is genuinely two-part — N/A on the folder itself,
      // the chosen state on the items inside — so mirror that here instead of a single uniform block.
      if (this.#isElementOnlyFolder) {
        return { split: true, nodeNa: true, nodeClass: 'inherit', descClass: this._nodeState, descOverride: nodeOverride };
      }
      return { split: false, nodeClass: this._nodeState, descClass: this._nodeState, nodeOverride, descOverride: nodeOverride };
    }
    const effectiveDesc = this._sameAsNode ? this._nodeState : this._descState;
    const effectiveDescOverride = this._sameAsNode ? nodeOverride : descOverride;
    // Uniform only when state AND override flag match; otherwise the two sides are distinct.
    if (this._nodeState === effectiveDesc && nodeOverride === effectiveDescOverride) {
      return { split: false, nodeClass: this._nodeState, descClass: this._nodeState, nodeOverride, descOverride: nodeOverride };
    }
    return { split: true, nodeClass: this._nodeState, descClass: effectiveDesc, nodeOverride, descOverride: effectiveDescOverride };
  }

  /**
   * Builds the human-readable description of a dialog state: the current selection in the result
   * preview, or the stored value in the conflict warning.
   * @param state The state to describe.
   * @returns The localized sentence.
   */
  #describe(state: ScopeState): string {
    const { nodeState, descState, sameAsNode } = state;
    const nodeOverride = nodeState !== 'inherit' && state.nodeOverride;

    if (this.#isSingle) {
      if (nodeState === 'inherit') {
        if (this.#isElementOnlyFolder) return this.#localize.term('uap_previewElementFolderInherit');
        if (this.isVirtualRoot && this.singlePreviewInherit) return this.singlePreviewInherit;
        return this.#localize.term(this.isVirtualRoot ? 'uap_previewVirtualInherit' : 'uap_previewBothInherit');
      }
      const action = nodeState === 'allow'
        ? this.#localize.term('uap_allow')
        : this.#localize.term('uap_deny');
      let base: string;
      if (this.isVirtualRoot && this.singlePreviewSet) base = this.singlePreviewSet(action);
      else if (this.isVirtualRoot) base = this.#localize.term('uap_previewVirtualSet', action);
      else if (this.#isElementOnlyFolder) base = this.#localize.term('uap_previewElementFolderSet', action);
      else if (!this.descApplicable) base = this.#localize.term('uap_previewNodeOnly', action);
      else base = this.#localize.term('uap_previewDescOnly', action);
      return this.#appendOverrideNote(base, nodeOverride, nodeOverride);
    }

    const effectiveDesc = sameAsNode ? nodeState : descState;
    const descEnabled = !sameAsNode && descState !== 'inherit';
    const descOverride = descEnabled && state.descOverride;
    const effectiveDescOverride = sameAsNode ? nodeOverride : descOverride;

    if (nodeState === 'inherit' && effectiveDesc === 'inherit') {
      return this.#localize.term('uap_previewBothInherit');
    }

    const stateLabel = (s: string) => s === 'allow'
      ? this.#localize.term('uap_allow')
      : this.#localize.term('uap_deny');

    let base: string;
    if (nodeState === effectiveDesc && nodeOverride === effectiveDescOverride) {
      base = this.#localize.term('uap_previewUniform', stateLabel(nodeState));
    } else if (nodeState !== 'inherit' && effectiveDesc === 'inherit') {
      base = this.#localize.term('uap_previewNodeOnly', stateLabel(nodeState));
    } else if (nodeState === 'inherit' && effectiveDesc !== 'inherit') {
      base = this.#localize.term('uap_previewDescOnly', stateLabel(effectiveDesc));
    } else {
      base = this.#localize.term('uap_previewSplit', stateLabel(nodeState), stateLabel(effectiveDesc));
    }

    return this.#appendOverrideNote(base, nodeOverride, effectiveDescOverride);
  }

  /** The user's selection as it stands. */
  get #selection(): ScopeState {
    return {
      nodeState: this._nodeState,
      descState: this._descState,
      sameAsNode: this._sameAsNode,
      nodeOverride: this._nodeIsPriorityOverride,
      descOverride: this._descIsPriorityOverride,
    };
  }

  /**
   * Appends a priority-override clarification to the preview description, naming which side(s)
   * carry the flag. Returns the base unchanged when neither side is flagged.
   */
  #appendOverrideNote(base: string, nodeOverride: boolean, descOverride: boolean): string {
    let note = '';
    if (nodeOverride && descOverride) note = this.#localize.term('uap_previewPriorityBoth');
    else if (nodeOverride) note = this.#localize.term('uap_previewPriorityNode');
    else if (descOverride) note = this.#localize.term('uap_previewPriorityDesc');
    return note ? `${base} ${note}` : base;
  }

  /**
   * Renders one option tile (Inherit / Allow / Deny) with its icon and label.
   */
  #renderTile(
    type: TriState,
    selected: boolean,
    onClick: () => void,
    label?: string,
  ): TemplateResult {
    const icons: Record<TriState, string> = {
      inherit: '—',
      allow: '✓',
      deny: '✗',
    };
    const defaultLabels: Record<TriState, string> = {
      inherit: this.inheritLabel || this.#localize.term('uap_inherit'),
      allow: this.#localize.term('uap_allow'),
      deny: this.#localize.term('uap_deny'),
    };
    return html`
      <button
        class="perm-option ${type}${selected ? ' selected' : ''}"
        type="button"
        @click=${onClick}>
        <span class="perm-option-icon">${icons[type]}</span>
        <span class="perm-option-label">${label ?? defaultLabels[type]}</span>
      </button>
    `;
  }

  /**
   * Renders the single-row layout (one row of three tiles + preview), used by the virtual root and by
   * cells where only one side applies. Virtual-root cells use the "(all content)" labels; other single
   * cells use the plain Inherit/Allow/Deny labels.
   */
  #renderSingleOptions(): TemplateResult {
    const vr = this.isVirtualRoot;
    const inheritLabel = this.singleInheritLabel || (vr ? this.#localize.term('uap_virtualRootInherit') : undefined);
    const allowLabel = this.singleAllowLabel || (vr ? this.#localize.term('uap_virtualRootAllow') : undefined);
    const denyLabel = this.singleDenyLabel || (vr ? this.#localize.term('uap_virtualRootDeny') : undefined);
    return html`
      <div class="dialog-options">
        <div class="perm-options">
          ${this.#renderTile('inherit', this._nodeState === 'inherit',
            () => { this._nodeState = 'inherit'; }, inheritLabel)}
          ${this.#renderTile('allow', this._nodeState === 'allow',
            () => { this._nodeState = 'allow'; }, allowLabel)}
          ${this.#renderTile('deny', this._nodeState === 'deny',
            () => { this._nodeState = 'deny'; }, denyLabel)}
        </div>
        ${this.#renderOverrideCheckbox('node')}
      </div>
      <div class="dialog-result">
        <h4>${this.#localize.term('uap_dialogResult')}</h4>
        ${this.#renderPreview()}
      </div>
    `;
  }

  /**
   * Renders the full layout with separate node + descendants sections.
   */
  #renderNodeOptions(): TemplateResult {
    const descSelected: TriState | null = this._sameAsNode ? null : this._descState;
    return html`
      <div class="dialog-sections">
        <div class="dialog-section">
          <h4 class="dialog-section-title" title=${this.nodeName}>${this.nodeName}</h4>
          <div class="perm-options">
            ${this.#renderTile('inherit', this._nodeState === 'inherit',
              () => { this._nodeState = 'inherit'; })}
            ${this.#renderTile('allow', this._nodeState === 'allow',
              () => { this._nodeState = 'allow'; })}
            ${this.#renderTile('deny', this._nodeState === 'deny',
              () => { this._nodeState = 'deny'; })}
          </div>
          ${this.#renderOverrideCheckbox('node')}
        </div>
        <div class="dialog-section">
          <h4>
            ${this.#localize.term('uap_descendantsSection')}
            <uap-info-icon text=${this.#localize.term('uap_help_concept_scope_tip')}></uap-info-icon>
          </h4>
          <div class="perm-options">
            ${this.#renderTile('inherit', descSelected === 'inherit', () => {
              if (descSelected === 'inherit') { this._sameAsNode = true; }
              else { this._sameAsNode = false; this._descState = 'inherit'; }
            })}
            ${this.#renderTile('allow', descSelected === 'allow', () => {
              if (descSelected === 'allow') { this._sameAsNode = true; }
              else { this._sameAsNode = false; this._descState = 'allow'; }
            })}
            ${this.#renderTile('deny', descSelected === 'deny', () => {
              if (descSelected === 'deny') { this._sameAsNode = true; }
              else { this._sameAsNode = false; this._descState = 'deny'; }
            })}
          </div>
          ${this.#renderOverrideCheckbox('desc')}
        </div>
      </div>
      <div class="dialog-result">
        <h4>${this.#localize.term('uap_dialogResult')}</h4>
        ${this.#renderPreview()}
      </div>
    `;
  }

  /**
   * Renders the folder + element-only-verb layout. It keeps the familiar two-panel shape, but the node
   * (left) panel can't be set — it carries an N/A message explaining the verb doesn't apply to a folder —
   * while the descendants (right) panel offers the direct Inherit/Allow/Deny choice that applies to the
   * elements inside the folder. The chosen value lives in `_nodeState` (the single-choice field) and is
   * persisted as a DescendantsOnly entry by {@link #apply}; there is no "same as node" toggle because
   * there's no node rule for the descendants to match.
   */
  #renderElementFolderOptions(): TemplateResult {
    return html`
      <div class="dialog-sections">
        <div class="dialog-section">
          <h4 class="dialog-section-title" title=${this.nodeName}>${this.nodeName}</h4>
          <div class="na-panel">
            <span class="na-chip">${this.#localize.term('uap_naChip')}</span>
            <p class="na-text">${this.#localize.term('uap_dialogElementFolderNote', this.verb)}</p>
          </div>
        </div>
        <div class="dialog-section">
          <h4>${this.#localize.term('uap_elementFolderDescSection')}</h4>
          <div class="perm-options">
            ${this.#renderTile('inherit', this._nodeState === 'inherit',
              () => { this._nodeState = 'inherit'; })}
            ${this.#renderTile('allow', this._nodeState === 'allow',
              () => { this._nodeState = 'allow'; })}
            ${this.#renderTile('deny', this._nodeState === 'deny',
              () => { this._nodeState = 'deny'; })}
          </div>
          ${this.#renderOverrideCheckbox('node')}
        </div>
      </div>
      <div class="dialog-result">
        <h4>${this.#localize.term('uap_dialogResult')}</h4>
        ${this.#renderPreview()}
      </div>
    `;
  }

  /**
   * Renders the preview block + description.
   */
  #renderPreview(): TemplateResult {
    return html`
      <div class="preview-content">
        <div class="preview-block-wrapper">
          <uap-perm-block .info=${this.#previewInfo()}></uap-perm-block>
        </div>
        <p class="preview-desc">${this.#describe(this.#selection)}</p>
      </div>
    `;
  }

  /**
   * Renders the news that somebody else changed the cell: the choice to make while it is open, and
   * afterwards, if the user kept their own selection, a reminder of what applying it replaces.
   * @returns The warning, or nothing when there is no such news.
   */
  #renderConflict(): TemplateResult | typeof nothing {
    const { status, stored } = this._cell;
    if (status === 'current' || stored === undefined) return nothing;

    const storedText = this.#describe(scopeStateFromEntries(stored, this));
    if (status === 'keeping') {
      // Nothing is replaced when both people picked the same value.
      if (storedText === this.#describe(this.#selection)) return nothing;
      return html`<p class="conflict-note">${this.#localize.term('uap_scopeConflictKeeping', storedText)}</p>`;
    }

    return html`
      <div class="conflict" role="alert">
        <uui-icon class="conflict-icon" name="icon-alert" aria-hidden="true"></uui-icon>
        <div>
          <p class="conflict-title">${this.#localize.term('uap_scopeConflictTitle')}</p>
          <p class="conflict-stored">${this.#localize.term('uap_scopeConflictStored', storedText)}</p>
          <p class="conflict-hint">${this.#localize.term('uap_scopeConflictHint')}</p>
          <div class="conflict-actions">
            <uui-button
              look="primary"
              compact
              label=${this.#localize.term('uap_scopeConflictUseStored')}
              @click=${() => this.#useStored()}>
              ${this.#localize.term('uap_scopeConflictUseStored')}
            </uui-button>
            <uui-button
              look="outline"
              compact
              label=${this.#localize.term('uap_scopeConflictKeepMine')}
              @click=${() => this.#keepMine()}>
              ${this.#localize.term('uap_scopeConflictKeepMine')}
            </uui-button>
          </div>
        </div>
      </div>
    `;
  }

  override render(): TemplateResult {
    return html`
      <dialog class="scope-dialog">
        <uui-dialog-layout
          headline=${this.headlineOverride || this.#localize.term('uap_dialogHeadline', this.verb, this.nodeName)}>
          ${this.#renderConflict()}
          ${!this.#isSingle
            ? html`<p class="dialog-instructions">${this.#localize.term('uap_dialogInstructions')}</p>`
            : nothing}
          ${this.#isElementOnlyFolder
            ? this.#renderElementFolderOptions()
            : this.#isSingle
              ? this.#renderSingleOptions()
              : this.#renderNodeOptions()}

          <div slot="actions">
            <uui-button label=${this.#localize.term('uap_cancel')} look="outline" @click=${() => this._dialog.close()}>
              ${this.#localize.term('uap_cancel')}
            </uui-button>
            <uui-button label=${this.#localize.term('uap_apply')} look="primary" color="positive" ?disabled=${!canApply(this._cell)} @click=${() => this.#apply()}>
              ${this.#localize.term('uap_apply')}
            </uui-button>
          </div>
        </uui-dialog-layout>
      </dialog>
    `;
  }

  /**
   * Renders the per-side "Priority override" checkbox. Each side is independent:
   * - 'node': enabled when the node tri-state isn't Inherit.
   * - 'desc': enabled only when there's a distinct descendant rule (not "same as node" and not Inherit).
   * A disabled checkbox is greyed because the flag has no rule to attach to on that side.
   */
  #renderOverrideCheckbox(side: 'node' | 'desc'): TemplateResult {
    const disabled = side === 'node'
      ? this._nodeState === 'inherit'
      : (this._sameAsNode || this._descState === 'inherit');
    const checked = !disabled && (side === 'node' ? this._nodeIsPriorityOverride : this._descIsPriorityOverride);
    return html`
      <div class="priority-override ${checked ? 'active' : ''}">
        <label class="po-row ${disabled ? 'disabled' : ''}">
          <input
            type="checkbox"
            .checked=${checked}
            ?disabled=${disabled}
            @change=${(e: Event) => {
              const value = (e.target as HTMLInputElement).checked;
              if (side === 'node') { this._nodeIsPriorityOverride = value; }
              else { this._descIsPriorityOverride = value; }
            }} />
          <span class="po-label">${this.#localize.term('uap_priorityOverride')}</span>
          <uap-info-icon text=${this.#localize.term('uap_help_concept_priorityOverride_tip')}></uap-info-icon>
        </label>
      </div>
    `;
  }

  static override styles = css`
    :host { display: contents; }

    .scope-dialog {
      border: none;
      background: var(--uui-color-surface);
      color: var(--uui-color-text);
      border-radius: 8px;
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.25);
      padding: 0;
      min-width: 420px;
      max-width: 540px;
    }
    .scope-dialog::backdrop {
      background: rgba(0, 0, 0, 0.4);
    }

    /* ── Conflict warning ──
       The same tinted look as the grid's live banner, so the two read as the same kind of news. */
    .conflict {
      display: flex;
      align-items: flex-start;
      gap: var(--uui-size-space-4);
      margin: 0 0 16px;
      padding: var(--uui-size-space-4);
      background: var(--uui-color-surface-alt);
      background: color-mix(in srgb, var(--uui-color-warning) 16%, var(--uui-color-surface));
      color: var(--uui-color-text);
      border: 1px solid var(--uui-color-border);
      border-left: 4px solid var(--uui-color-warning-standalone);
      border-radius: var(--uui-border-radius);
      font-size: 13px;
      line-height: 1.5;
    }
    .conflict p { margin: 0; }
    .conflict-icon {
      flex-shrink: 0;
      margin-top: 1px;
      font-size: var(--uui-type-h5-size);
      color: var(--uui-color-warning-standalone);
    }
    .conflict .conflict-title { font-weight: 700; }
    .conflict .conflict-stored { margin-top: 4px; }
    .conflict .conflict-hint { color: var(--uui-color-text-alt); }
    .conflict-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-2);
      margin-top: var(--uui-size-space-3);
    }
    .conflict-note {
      margin: 0 0 16px;
      padding-left: var(--uui-size-space-3);
      border-left: 4px solid var(--uui-color-warning-standalone);
      font-size: 13px;
      line-height: 1.5;
      color: var(--uui-color-text);
    }

    .dialog-instructions {
      margin: 0 0 16px;
      font-size: 13px;
      color: var(--uui-color-text-alt, #666);
      line-height: 1.5;
    }

    .dialog-options { margin-bottom: 8px; }

    .dialog-sections {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      margin-bottom: 8px;
    }

    .dialog-section h4 {
      margin: 0 0 4px;
      font-size: 13px;
      font-weight: 600;
      color: var(--uui-color-text, #333);
    }

    .dialog-section-title {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 100%;
    }

    /* ── Not-applicable node panel (folder + element-only verb) ──
       Replaces the option tiles on the node side: a hatched, muted panel that mirrors the N/A cell
       treatment and explains why the verb can't be set on the folder itself. */
    .na-panel {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 12px 10px;
      border: 1px dashed var(--uui-color-border, #ddd);
      border-radius: 6px;
      background: repeating-linear-gradient(
        45deg,
        transparent,
        transparent 5px,
        color-mix(in srgb, var(--uui-color-text-alt, #aaa) 6%, transparent) 5px,
        color-mix(in srgb, var(--uui-color-text-alt, #aaa) 6%, transparent) 10px
      );
    }

    .na-chip {
      align-self: flex-start;
      padding: 2px 8px;
      border-radius: 4px;
      border: 1px solid var(--uui-color-border, #ddd);
      background: var(--uui-color-surface, #fff);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.5px;
      color: var(--uui-color-text-alt, #888);
    }

    .na-text {
      margin: 0;
      font-size: 12px;
      line-height: 1.4;
      color: var(--uui-color-text-alt, #777);
    }

    /* ── Option tiles ─────────────────────────────────────────── */
    .perm-options {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .perm-option {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 6px 10px;
      border: 2px solid var(--uui-color-border, #ddd);
      border-radius: 6px;
      cursor: pointer;
      background: none;
      width: 100%;
      text-align: left;
      font-family: inherit;
      transition: border-color 0.15s, background-color 0.15s;
    }

    .perm-option:hover {
      border-color: var(--uui-color-border-emphasis, #bbb);
    }

    .perm-option-icon {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 24px;
      border-radius: 4px;
      font-size: 14px;
      font-weight: 700;
      border: 1px solid var(--uui-color-border, #ddd);
      flex-shrink: 0;
    }

    .perm-option.inherit .perm-option-icon {
      color: var(--uui-color-text-alt, #ccc);
      border-color: var(--uui-color-border, #e8e8e8);
    }

    .perm-option.allow .perm-option-icon {
      background: color-mix(in srgb, var(--uui-color-positive, #34a853) 14%, transparent);
      color: color-mix(in srgb, var(--uui-color-positive, #1e7e34) 80%, #000);
      border-color: color-mix(in srgb, var(--uui-color-positive, #34a853) 30%, transparent);
    }

    .perm-option.deny .perm-option-icon {
      background: color-mix(in srgb, var(--uui-color-danger, #ea4335) 12%, transparent);
      color: color-mix(in srgb, var(--uui-color-danger, #c5221f) 80%, #000);
      border-color: color-mix(in srgb, var(--uui-color-danger, #ea4335) 25%, transparent);
    }

    .perm-option-label {
      font-size: 13px;
      color: var(--uui-color-text, #333);
    }

    .perm-option.selected {
      border-color: var(--uui-color-default-standalone, #1b264f);
      background: var(--uui-color-surface-emphasis, #fafafa);
    }

    .perm-option.selected.allow {
      border-color: var(--uui-color-positive, #34a853);
      background: color-mix(in srgb, var(--uui-color-positive, #34a853) 6%, transparent);
    }

    .perm-option.selected.deny {
      border-color: var(--uui-color-danger, #ea4335);
      background: color-mix(in srgb, var(--uui-color-danger, #ea4335) 4%, transparent);
    }

    /* ── Preview ──────────────────────────────────────────────── */
    .dialog-result {
      margin-top: 16px;
      padding-top: 16px;
      border-top: 1px solid var(--uui-color-border, #eee);
    }

    .dialog-result h4 {
      margin: 0 0 8px;
      font-size: 13px;
      font-weight: 600;
      color: var(--uui-color-text, #333);
    }

    .preview-block-wrapper {
      width: 64px;
      --uap-perm-block-height: 32px;
    }

    .preview-content {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .preview-desc {
      margin: 0;
      font-size: 13px;
      color: var(--uui-color-text, #333);
      line-height: 1.4;
    }

    /* ── Priority override checkbox ───────────────────────────── */
    .priority-override {
      margin-top: 16px;
      padding: 10px 12px;
      border-top: 1px solid var(--uui-color-border, #eee);
      transition: background-color 0.15s;
    }

    .priority-override.active {
      background: color-mix(in srgb, var(--uui-color-warning, #f5a524) 8%, transparent);
      border-radius: 0 0 8px 8px;
    }

    .po-row {
      display: flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      font-size: 13px;
      color: var(--uui-color-text, #333);
    }

    .po-row.disabled {
      cursor: not-allowed;
      color: var(--uui-color-text-alt, #888);
    }

    .po-row input[type="checkbox"] {
      margin: 0;
      cursor: inherit;
    }

    .po-label {
      flex: 1;
      font-weight: 500;
    }

    .po-help {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: var(--uui-color-surface-emphasis, #f0f0f0);
      color: var(--uui-color-text-alt, #666);
      font-size: 11px;
      font-weight: 700;
      cursor: help;
      user-select: none;
    }

    .po-warning {
      margin: 6px 0 0;
      padding-left: 22px;
      font-size: 12px;
      color: color-mix(in srgb, var(--uui-color-warning, #b87013) 85%, #000);
      line-height: 1.4;
    }
  `;
}

declare global {
  interface HTMLElementTagNameMap {
    'uap-permission-scope-dialog': UapPermissionScopeDialogElement;
  }
}

export default UapPermissionScopeDialogElement;
