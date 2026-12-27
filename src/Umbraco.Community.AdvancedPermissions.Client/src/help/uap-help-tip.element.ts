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

  /** Undoes what listens along while the text is open. */
  #listening: AbortController | null = null;

  /** The delayed closing after the mouse left, which gives it time to reach the text. */
  #closing: ReturnType<typeof setTimeout> | undefined = undefined;

  /** Whether the text is open. */
  get #open(): boolean {
    return this.#listening !== null;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#hide();
  }

  /** Opens the text below the question mark, or above it when there is no room, within the window. */
  #show(): void {
    clearTimeout(this.#closing);
    if (this.#open) return;
    this._tip.showPopover();
    const at = this._button.getBoundingClientRect();
    const size = this._tip.getBoundingClientRect();
    const below = at.bottom + 6;
    this._tip.style.top = `${below + size.height > window.innerHeight ? at.top - size.height - 6 : below}px`;
    this._tip.style.left = `${Math.max(8, Math.min(at.left - 12, window.innerWidth - size.width - 8))}px`;

    // On the window and before anything else: the focus may be elsewhere, and not every browser gives a
    // pressed button the focus, so losing it says little.
    this.#listening = new AbortController();
    const options = { capture: true, signal: this.#listening.signal };
    window.addEventListener('keydown', (e) => this.#onKeydown(e), options);
    window.addEventListener('pointerdown', (e) => { if (!e.composedPath().includes(this)) this.#hide(); }, options);
    this.#watch(at, this.#listening.signal);
  }

  /**
   * Closes the text once the question mark is somewhere else, because the text does not move along. Looks at
   * the position itself: scrolling inside another component raises no event out here.
   * @param at Where the question mark was when the text opened.
   * @param signal Tells that the text was closed.
   */
  #watch(at: DOMRect, signal: AbortSignal): void {
    requestAnimationFrame(() => {
      if (signal.aborted) return;
      const now = this._button.getBoundingClientRect();
      if (now.top !== at.top || now.left !== at.left) this.#hide();
      else this.#watch(at, signal);
    });
  }

  /** Closes the text. */
  #hide(): void {
    clearTimeout(this.#closing);
    if (!this.#open) return;
    this.#listening?.abort();
    this.#listening = null;
    if (this._tip.matches(':popover-open')) this._tip.hidePopover();
  }

  /**
   * Closes only the text on Escape, and not also the dialog it is in.
   * @param e The key event.
   */
  #onKeydown(e: KeyboardEvent): void {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    this.#hide();
  }

  /**
   * Opens the text, or closes it when it was opened by pressing before. A mouse has opened it already by
   * pointing at it, so pressing then changes nothing.
   * @param e The click.
   */
  #onClick(e: MouseEvent): void {
    const byMouse = e instanceof PointerEvent && e.pointerType === 'mouse';
    if (this.#open && !byMouse) this.#hide();
    else this.#show();
  }

  /**
   * Follows the mouse over the question mark and the text.
   * @param e The pointer event.
   * @param inside Whether the pointer came in.
   */
  #onPointer(e: PointerEvent, inside: boolean): void {
    if (e.pointerType !== 'mouse') return;
    if (inside) this.#show();
    else this.#closing = setTimeout(() => this.#hide(), 200);
  }

  override render() {
    return html`
      <button
        type="button"
        aria-label=${this.label}
        aria-describedby="tip"
        @click=${(e: MouseEvent) => this.#onClick(e)}
        @blur=${() => this.#hide()}
        @pointerenter=${(e: PointerEvent) => this.#onPointer(e, true)}
        @pointerleave=${(e: PointerEvent) => this.#onPointer(e, false)}>?</button>
      <div
        id="tip"
        role="tooltip"
        popover="manual"
        @pointerenter=${(e: PointerEvent) => this.#onPointer(e, true)}
        @pointerleave=${(e: PointerEvent) => this.#onPointer(e, false)}>${this.text}</div>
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
