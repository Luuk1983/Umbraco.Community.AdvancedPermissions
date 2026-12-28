import { html, nothing } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';

/** A node in a path row. */
export interface PathRowNode {
  /** The node's key. */
  key: string;
  /** The node's name. */
  name: string;
  /** The node's icon, if it has one. */
  icon: string | null;
}

/**
 * Renders the row for nodes that are only there to show the way to a node with a rule. It has no cells, so
 * the names may use the whole width, and each opens its own node. Styled by `permissionTableStyles`.
 * @param nodes The nodes, from the top down.
 * @param depth How far to indent the row.
 * @param columns How many columns the table has.
 * @param editLabel Names the button for a node, given the node's name.
 * @param open Opens a node, given its key.
 * @returns The table row.
 */
export function renderPathRow(
  nodes: ReadonlyArray<PathRowNode>,
  depth: number,
  columns: number,
  editLabel: (name: string) => string,
  open: (key: string) => void,
): TemplateResult {
  return html`
    <tr class="row-path">
      <td colspan=${columns}>
        <div class="node-inner" style="--depth: ${depth}">
          ${nodes.map((node, i) => html`
            ${i > 0 ? html`<span aria-hidden="true">›</span>` : nothing}
            <button type="button" class="node-button" aria-label=${editLabel(node.name)} title=${node.name} @click=${() => open(node.key)}>
              <umb-icon name=${node.icon ?? 'icon-document'}></umb-icon>
              <span class="node-name">${node.name}</span>
            </button>
          `)}
        </div>
      </td>
    </tr>
  `;
}
