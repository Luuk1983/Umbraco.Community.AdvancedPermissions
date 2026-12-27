import { html, css, customElement, property, query } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';

/**
 * A question mark that explains the thing next to it. The text opens when it is pointed at and when it is
 * pressed, so that it also works with a keyboard and on a touch screen.
 *
 * It is a popover, and so is drawn above a modal `<dialog>` too.
 */
@customElement('uap-help-tip')
export class UapHelpTipElement extends UmbLitElement {
  /** Names the button for screen readers, such as "What does Publish do?". */
  @property() label = '';

  /** The explanation. */
  @property() text = '';

  @query('#tip') private _tip!: HTMLElement;

  @query('button') private _button!: HTMLButtonElement;

  /** Whether the text is open. */
  get #open(): boolean {
    return this._tip.matches(':popover-open');
  }

  /** Opens the text below the question mark, or above it when there is no room, within the window. */
  #show(): void {
    if (this.#open) return;
    this._tip.showPopover();
    const at = this._button.getBoundingClientRect();
    const size = this._tip.getBoundingClientRect();
    const below = at.bottom + 6;
    this._tip.style.top = `${below + size.height > window.innerHeight ? at.top - size.height - 6 : below}px`;
    this._tip.style.left = `${Math.max(8, Math.min(at.left - 12, window.innerWidth - size.width - 8))}px`;
  }

  /** Closes the text. */
  #hide(): void {
    if (this.#open) this._tip.hidePopover();
  }

  /**
   * Closes only the text on Escape, and not also the dialog it is in.
   * @param e The key event.
   */
  #onKeydown(e: KeyboardEvent): void {
    if (e.key !== 'Escape' || !this.#open) return;
    e.preventDefault();
    e.stopPropagation();
    this.#hide();
  }

  override render() {
    return html`
      <button
        type="button"
        aria-label=${this.label}
        aria-describedby="tip"
        @click=${() => this.#show()}
        @keydown=${(e: KeyboardEvent) => this.#onKeydown(e)}
        @blur=${() => this.#hide()}
        @pointerenter=${(e: PointerEvent) => { if (e.pointerType === 'mouse') this.#show(); }}
        @pointerleave=${(e: PointerEvent) => { if (e.pointerType === 'mouse') this.#hide(); }}>?</button>
      <div id="tip" role="tooltip" popover="manual">${this.text}</div>
    `;
  }

  static override styles = css`
    :host { display: inline-flex; vertical-align: middle; }

    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 18px;
      height: 18px;
      padding: 0;
      border: 1px solid var(--uui-color-border-standalone);
      border-radius: 50%;
      background: none;
      color: var(--uui-color-text-alt);
      font: inherit;
      font-size: 11px;
      font-weight: bold;
      line-height: 1;
      cursor: help;
    }
    button:hover { border-color: var(--uui-color-interactive-emphasis); color: var(--uui-color-interactive-emphasis); }
    button:focus-visible { outline: 2px solid var(--uui-color-focus); outline-offset: 1px; }

    #tip {
      position: fixed;
      inset: auto;
      box-sizing: border-box;
      width: max-content;
      max-width: min(320px, calc(100vw - 16px));
      margin: 0;
      padding: var(--uui-size-space-3) var(--uui-size-space-4);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      color: var(--uui-color-text);
      font-weight: normal;
      line-height: 1.4;
      white-space: normal;
      box-shadow: var(--uui-shadow-depth-3);
    }
  `;
}

declare global {
  interface HTMLElementTagNameMap {
    'uap-help-tip': UapHelpTipElement;
  }
}

export default UapHelpTipElement;
