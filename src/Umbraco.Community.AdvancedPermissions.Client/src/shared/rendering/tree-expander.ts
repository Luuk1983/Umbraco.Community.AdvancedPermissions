import { html } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';

/** What the expander of a row needs to know about its node. */
export interface TreeExpanderNode {
  /** The node's name. */
  name: string;
  /** Whether the node has children on the server. */
  hasChildren: boolean;
  /** Whether its children are shown. */
  expanded?: boolean;
  /** Whether its children are being loaded. */
  loading?: boolean;
  /** The children loaded so far. */
  children?: ReadonlyArray<unknown> | null | undefined;
}

/**
 * Renders the arrow that opens and closes a node, the same one as in Umbraco's own trees. A node without
 * children gets an empty space of the same width, so that the icons line up. Styled by `treeCellStyles`.
 * @param node The node.
 * @param term Translates a term.
 * @param toggle Opens or closes the node.
 * @returns The arrow, or the empty space.
 */
export function renderTreeExpander(
  node: TreeExpanderNode,
  term: (key: string) => string,
  toggle: (e: Event) => void,
): TemplateResult {
  if (!node.hasChildren && !node.children) return html`<span class="expander"></span>`;
  const open = node.expanded === true;
  return html`
    <button
      type="button"
      class="expander"
      aria-expanded=${open ? 'true' : 'false'}
      aria-label=${`${term(open ? 'uap_collapse' : 'uap_expand')} ${node.name}`}
      @click=${toggle}>
      ${node.loading
        ? html`<uui-loader-circle></uui-loader-circle>`
        : html`<uui-symbol-expand aria-hidden="true" ?open=${open}></uui-symbol-expand>`}
    </button>
  `;
}
