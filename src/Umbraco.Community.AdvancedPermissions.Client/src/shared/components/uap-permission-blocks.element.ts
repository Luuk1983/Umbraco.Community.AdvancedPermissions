import { html, css, nothing, customElement, property } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';

/**
 * Lays out a permissions editor as two boxes: the default permissions, and below them the
 * tree. Each has a title and an explanation.
 *
 * The host puts a table in each slot and styles both with `permissionTableStyles`. This element makes
 * them equally wide and scrolls them sideways together, which with the same header in both tables is
 * what keeps their columns lined up.
 * @slot defaults - The table holding the default row.
 * @slot defaults-footer - Optional controls below the default permissions, as wide as what is visible.
 * @slot tree - The table holding the tree, or a text when it is empty.
 * @slot tree-actions - Optional controls at the end of the tree's title.
 * @slot tree-footer - Optional controls below the tree, as wide as what is visible.
 */
@customElement('uap-permission-blocks')
export class UapPermissionBlocksElement extends UmbLitElement {
  /** Title of the default permissions block. */
  @property() defaultsTitle = '';

  /** Explains what the default permissions do. */
  @property() defaultsText = '';

  /** Title of the tree block. Leave it empty when there is nothing in the tree; the block is then left out. */
  @property() treeTitle = '';

  /** Explains what the permissions in the tree do. */
  @property() treeText = '';

  /**
   * Scrolls the other table along when one is scrolled sideways.
   * @param e The scroll event.
   */
  #onScroll(e: Event): void {
    const { scrollLeft } = e.currentTarget as HTMLElement;
    // Setting the position it already has raises no event, so this does not go back and forth.
    for (const scroller of this.renderRoot.querySelectorAll('.scroller')) scroller.scrollLeft = scrollLeft;
  }

  override render(): TemplateResult {
    return html`
      <uui-box headline=${this.defaultsTitle}>
        <p>${this.defaultsText}</p>
        <div class="scroller" @scroll=${(e: Event) => this.#onScroll(e)}><slot name="defaults"></slot></div>
        <slot name="defaults-footer"></slot>
      </uui-box>
      ${this.treeTitle
        ? html`<uui-box headline=${this.treeTitle}>
            <slot name="tree-actions" slot="header-actions"></slot>
            <p>${this.treeText}</p>
            <div class="scroller" @scroll=${(e: Event) => this.#onScroll(e)}><slot name="tree"></slot></div>
            <slot name="tree-footer"></slot>
          </uui-box>`
        : nothing}
    `;
  }

  static override styles = css`
    :host {
      /* The padding of the boxes. The tables use it too, to stay in line with the text while scrolling. */
      --uap-block-padding: var(--uui-size-space-5, 18px);
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--uui-size-space-5, 18px);
      /* The container that a row wider than what is visible measures itself against. */
      container-type: inline-size;
    }

    uui-box { --uui-box-default-padding: var(--uap-block-padding); }

    /* Up to the edges of the box, so that the table scrolls below them and not halfway. */
    .scroller {
      overflow-x: auto;
      margin: 0 calc(-1 * var(--uap-block-padding));
      padding: 0 var(--uap-block-padding);
    }

    p {
      max-width: 80ch;
      margin: 0 0 var(--uui-size-space-4, 12px);
      color: var(--uui-color-text-alt);
      line-height: 1.5;
    }
  `;
}

declare global {
  interface HTMLElementTagNameMap {
    'uap-permission-blocks': UapPermissionBlocksElement;
  }
}

export default UapPermissionBlocksElement;
