import { html, css, nothing, customElement, property } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';

/** One selectable thing (a picker). */
export interface UapSelector {
  /** Stable id forwarded in the uap-selector-click event (e.g. 'group', 'user', 'docType'). */
  id: string;
  /** Localized "Choose …" placeholder shown on the unselected button. */
  label: string;
  /** Umbraco icon name (e.g. 'icon-users'). */
  icon: string;
  /** Set when this option is the active selection. */
  selectedName?: string;
}

/** A required selection slot. One option = a single picker; 2+ options = mutually exclusive. */
export interface UapSelectorGroup {
  options: UapSelector[];
}

/**
 * Selection-and-results container. While the selection is incomplete it renders a centered
 * call-to-action (icon + prompt + the needed picker buttons). Once every group has a selection
 * it renders label-less selection pills (icon + name) at the top-left, an actions slot on the
 * right, and the default slot (the results) below. Picker activations are delegated to the host
 * via the `uap-selector-click` event.
 *
 * @fires uap-selector-click - detail `{ id }` when a picker button or pill is activated.
 * @slot - the results, shown only when the selection is complete.
 * @slot actions - right-aligned actions in the complete-state bar (e.g. save/discard).
 */
@customElement('uap-selection-panel')
export class UapSelectionPanelElement extends UmbLitElement {
  /** The required selection groups. */
  @property({ attribute: false }) groups: UapSelectorGroup[] = [];

  /** Prompt sentence shown in the call-to-action. */
  @property() promptText = '';

  /** Umbraco icon name shown above the call-to-action prompt. */
  @property() ctaIcon = 'icon-document';

  /** Localized separator between mutually-exclusive options (e.g. "or"). */
  @property() orLabel = 'or';

  /** When true, a "Clear selection" button is offered whenever at least one option is selected. */
  @property({ type: Boolean }) clearable = false;

  /** Localized label for the clear-selection button. */
  @property() clearLabel = '';

  /**
   * When true, the results are placed below the box with the selection instead of in it, for results that
   * come in boxes of their own.
   */
  @property({ type: Boolean }) detached = false;

  /** True when every group has a selected option. */
  get #complete(): boolean {
    return this.groups.length > 0 && this.groups.every((g) => g.options.some((o) => !!o.selectedName));
  }

  /** Emits the clear event for the host to reset and forget its selection. */
  #clear(): void {
    this.dispatchEvent(new CustomEvent('uap-selection-clear', { bubbles: true, composed: true }));
  }

  /** Renders the compact, borderless "Clear selection" action shown beside the chips in the results bar. */
  #clearButton(): TemplateResult {
    return html`
      <uui-button class="clear-btn" compact look="default" label=${this.clearLabel} @click=${() => this.#clear()}>
        <umb-icon name="icon-delete"></umb-icon>
        <span>${this.clearLabel}</span>
      </uui-button>
    `;
  }

  /**
   * True when the call-to-action should stack each group on its own row: only for a genuine
   * and/or mix — more than one group AND at least one group is mutually exclusive (has an "or").
   * Simple cases (a single group, or several both-required single-option groups) stay inline.
   */
  get #stacked(): boolean {
    return this.groups.length > 1 && this.groups.some((g) => g.options.length > 1);
  }

  /** Emits the selector-click event for the host to open the matching picker. */
  #click(id: string): void {
    this.dispatchEvent(new CustomEvent('uap-selector-click', { detail: { id }, bubbles: true, composed: true }));
  }

  /** Renders a selected option as a chip (icon + name). Clicking it reopens the picker to change it. */
  #pill(o: UapSelector): TemplateResult {
    return html`
      <uui-button look="outline" compact title=${o.label} label=${o.selectedName ?? o.label} @click=${() => this.#click(o.id)}>
        <umb-icon name=${o.icon}></umb-icon>
        <span class="pill-name">${o.selectedName}</span>
      </uui-button>
    `;
  }

  /** Renders an unselected option as a placeholder "Choose …" button. */
  #placeholder(o: UapSelector): TemplateResult {
    return html`
      <uui-button look="placeholder" label=${o.label} @click=${() => this.#click(o.id)}>${o.label}</uui-button>
    `;
  }

  /**
   * Renders a group's controls. When nothing is selected, every option is a "Choose …" button
   * joined by the "or" separator. When an option IS selected, its pill is shown — plus, for a
   * mutually-exclusive group, the remaining option(s) as "Choose …" buttons so the user can still
   * switch type (e.g. swap a chosen user for a user group) in both the empty and the results view.
   */
  #groupControls(g: UapSelectorGroup): TemplateResult {
    const selected = g.options.find((o) => o.selectedName);
    if (!selected) {
      return html`${g.options.map(
        (o, i) => html`${i > 0 ? html`<span class="or">${this.orLabel}</span>` : nothing}${this.#placeholder(o)}`,
      )}`;
    }
    const others = g.options.filter((o) => o !== selected);
    return html`${this.#pill(selected)}${others.map(
      (o) => html`<span class="or">${this.orLabel}</span>${this.#placeholder(o)}`,
    )}`;
  }

  override render() {
    if (!this.#complete) {
      return html`
        <uui-box>
          <div class="cta">
            <umb-icon name=${this.ctaIcon} class="cta-icon"></umb-icon>
            <p class="cta-text">${this.promptText}</p>
            <div class="cta-ctrls ${this.#stacked ? 'stacked' : ''}">
              ${this.groups.map((g) => html`<div class="cta-slot">${this.#groupControls(g)}</div>`)}
            </div>
          </div>
        </uui-box>
      `;
    }
    return html`
      <uui-box class=${this.detached ? 'detached' : ''}>
        <div class="bar">
          <div class="pills">
            ${this.groups.map((g) => this.#groupControls(g))}
            ${this.clearable ? html`<span class="clear-divider" aria-hidden="true"></span>${this.#clearButton()}` : nothing}
          </div>
          <div class="actions">
            <slot name="actions"></slot>
          </div>
        </div>
        ${this.detached ? nothing : html`<slot></slot>`}
      </uui-box>
      ${this.detached ? html`<div class="results"><slot></slot></div>` : nothing}
    `;
  }

  static override styles = css`
    :host { display: block; }
    .cta {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--uui-size-space-4, 12px);
      padding: var(--uui-size-layout-1, 24px) var(--uui-size-space-4, 12px);
      text-align: center;
    }
    .cta-icon { font-size: 2rem; color: var(--uui-color-text-alt); }
    .cta-text { margin: 0; color: var(--uui-color-text); max-width: 44ch; }
    .cta-ctrls {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3, 9px);
      flex-wrap: wrap;
      justify-content: center;
    }
    .cta-ctrls.stacked { flex-direction: column; }
    .cta-slot {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3, 9px);
      flex-wrap: wrap;
      justify-content: center;
    }
    .or { color: var(--uui-color-text-alt); font-size: 0.85rem; }
    .bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--uui-size-space-3, 9px);
      flex-wrap: wrap;
      margin-bottom: var(--uui-size-space-4, 12px);
      padding-bottom: var(--uui-size-space-3, 9px);
      border-bottom: 1px solid var(--uui-color-divider);
    }
    .detached { --uui-box-default-padding: var(--uui-size-space-4, 12px) var(--uui-size-space-5, 18px); }
    .detached .bar { margin: 0; padding: 0; border: none; }
    .results { margin-top: var(--uui-size-space-5, 18px); }
    .pills { display: flex; align-items: center; gap: var(--uui-size-space-2, 6px); flex-wrap: wrap; }
    .actions { display: flex; gap: var(--uui-size-space-2, 6px); }
    .pill-name { margin: 0 2px; }
    .clear-divider {
      width: 1px;
      height: 20px;
      background: var(--uui-color-divider);
      margin: 0 var(--uui-size-space-2, 6px);
      flex-shrink: 0;
    }
    .clear-btn { color: var(--uui-color-text-alt); }
  `;
}

declare global {
  interface HTMLElementTagNameMap {
    'uap-selection-panel': UapSelectionPanelElement;
  }
}

export default UapSelectionPanelElement;
