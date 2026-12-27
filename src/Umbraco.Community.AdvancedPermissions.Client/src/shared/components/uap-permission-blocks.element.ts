import { html, css, nothing, customElement, property } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';

/**
 * Lays out a permissions editor as two blocks: the default permissions, and below them the
 * tree. Each has a title and an explanation.
 *
 * The host puts a table in each slot and styles both with `permissionTableStyles`. This element makes
 * them equally wide and scrolls them sideways together, which with the same header in both tables is
 * what keeps their columns lined up.
 * @slot defaults - The table holding the default row.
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

  override render(): TemplateResult {
    return html`
      <div class="scroller">
        <section class="block">
          <h4>${this.defaultsTitle}</h4>
          <p>${this.defaultsText}</p>
          <slot name="defaults"></slot>
        </section>
        ${this.treeTitle
          ? html`<section class="block">
              <div class="tree-head">
                <h4>${this.treeTitle}</h4>
                <slot name="tree-actions"></slot>
              </div>
              <p>${this.treeText}</p>
              <slot name="tree"></slot>
              <div class="tree-foot"><slot name="tree-footer"></slot></div>
            </section>`
          : nothing}
      </div>
    `;
  }

  static override styles = css`
    /* The container the explanations measure themselves against, see below. */
    :host { display: block; container-type: inline-size; }

    /* A grid, so that both blocks get the width of the widest and their tables are equally wide. */
    .scroller {
      display: grid;
      gap: var(--uui-size-space-5, 18px);
      overflow-x: auto;
    }

    .block {
      box-sizing: border-box;
      min-width: min-content;
      padding: 14px;
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius, 6px);
    }

    /* Stay in view while the tables scroll sideways, and never get wider than what is visible: the
       block itself can be wider than that. 30px is the padding and border on both sides. */
    h4, p {
      position: sticky;
      left: 14px;
      width: fit-content;
      max-width: min(80ch, calc(100cqi - 30px));
    }

    h4 { margin: 0; }

    .tree-head, .tree-foot {
      position: sticky;
      left: 14px;
      width: calc(100cqi - 30px);
    }

    .tree-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--uui-size-space-4, 12px);
    }

    p {
      margin: 4px 0 var(--uui-size-space-4, 12px);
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
