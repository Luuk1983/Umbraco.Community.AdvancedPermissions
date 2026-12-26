import { css } from '@umbraco-cms/backoffice/external/lit';

/**
 * Styles for the tables an editor puts in `uap-permission-blocks`.
 *
 * Shared because the default row and the tree are two tables that must line up, in three editors. An
 * editor adjusts the widths with `--uap-name-width` and `--uap-table-min-width`.
 */
export const permissionTableStyles = css`
  /* Fixed layout with the same header row and the same width gives both tables the same columns. */
  table {
    /* The background of a row. Opaque, because the name cells stay put and the rest scrolls under them. */
    --uap-row-surface: var(--uui-color-surface, #fff);
    width: 100%;
    min-width: var(--uap-table-min-width, 860px);
    border-collapse: collapse;
    table-layout: fixed;
  }

  /* The default permissions block is grey. */
  table[slot='defaults'] { --uap-row-surface: var(--uui-color-surface-alt, #f3f3f5); }

  th {
    padding: 6px 4px;
    text-align: center;
    border-bottom: 1px solid var(--uui-color-border, #ddd);
    font-weight: 600;
    line-height: 1.3;
    background-color: var(--uap-row-surface);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--uui-color-text-alt, #666);
  }

  /* Above the permission blocks, which are positioned themselves and would be drawn over the name. */
  .node-header, .node-cell {
    position: sticky;
    left: 0;
    z-index: 1;
  }

  th.node-header {
    width: var(--uap-name-width, 40%);
    text-align: left;
    padding-left: 8px;
    color: var(--uui-color-text, #333);
  }

  td { border-bottom: 1px solid var(--uui-color-border, #f0f0f0); }

  td.node-cell {
    padding: 0;
    background-color: var(--uap-row-surface);
    vertical-align: middle;
  }

  tr:hover td { background-color: var(--uui-color-surface-emphasis, #fafafa); }

  tr.row-pending td {
    background-color: color-mix(in srgb, oklch(85% 0.15 90) 12%, var(--uap-row-surface));
  }

  .node-inner {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0 8px 0 calc(var(--depth, 0) * 18px + 8px);
    height: 32px;
    white-space: nowrap;
    overflow: hidden;
  }

  /* Invisible clone of the expand toggle: leaf rows reserve the exact same width as expandable
     rows, so the node icon and label stay aligned whether or not a row has an expander. */
  .expand-spacer { visibility: hidden; }

  .node-name {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* The name of a node that opens it. Looks like plain text, but works with the keyboard. */
  .node-button {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    padding: 2px 4px;
    margin-left: -4px;
    border: none;
    border-radius: 3px;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .node-button umb-icon { flex-shrink: 0; }
  .node-button:hover .node-name { text-decoration: underline; }
  .node-button:focus-visible { outline: 2px solid var(--uui-color-focus); outline-offset: -2px; }

  tr.row-open { cursor: pointer; }

  /* A node without a rule has no cells. They show faintly on the row that is pointed at, so that one
     permission can still be set with a single click. */
  .ghost uap-perm-block { opacity: 0; }
  tr:hover .ghost uap-perm-block, tr:focus-within .ghost uap-perm-block { opacity: 0.5; }

  /* Nodes without a rule on the way to one that has one. */
  .row-path td { background-color: var(--uap-row-surface); color: var(--uui-color-text-alt); }
  /* As wide as what is visible of the block, less its padding and border. */
  .row-path .node-inner {
    position: sticky;
    left: 0;
    box-sizing: border-box;
    width: fit-content;
    max-width: calc(100cqi - 30px);
  }
  /* With several names in a row, the long ones give way first. */
  .row-path .node-button:not(:only-of-type) .node-name { max-width: 26ch; }

  .perm-td {
    padding: 3px;
    text-align: center;
    vertical-align: middle;
  }

  /* Width and offset together fit the padding of the cell, so the name cell covers none of it. */
  .perm-td.conflicted uap-perm-block {
    outline: 2px solid var(--uui-color-danger);
    outline-offset: 1px;
  }
`;
