import { css } from '@umbraco-cms/backoffice/external/lit';
import { treeCellStyles } from './tree-cell.styles.js';

/**
 * Styles for the tables an editor puts in `uap-permission-blocks`.
 *
 * Shared because the default row and the tree are two tables that must line up, in three editors. An
 * editor adjusts the widths with `--uap-name-width` and `--uap-table-min-width`.
 */
export const permissionTableStyles = [treeCellStyles, css`
  /* Fixed layout with the same header row and the same width gives both tables the same columns. */
  table {
    width: 100%;
    min-width: var(--uap-table-min-width, 860px);
    border-collapse: collapse;
    table-layout: fixed;
  }

  th {
    padding: 6px 4px;
    text-align: center;
    border-bottom: 1px solid var(--uui-color-border, #ddd);
    font-weight: 600;
    line-height: 1.3;
    /* Opaque, like the name cells: those stay put and the rest scrolls under them. */
    background-color: var(--uui-color-surface, #fff);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--uui-color-text-alt, #666);
  }

  /* Above the permission blocks, which are positioned themselves and would be drawn over the name. */
  /* 0 is where the padding of the scrolling box ends, so the names stay below its title. */
  .node-header, .node-cell {
    position: sticky;
    left: 0;
    z-index: 1;
  }
  /* Covers what scrolls past in that padding. */
  .node-header::before, .node-cell::before {
    content: '';
    position: absolute;
    z-index: -1;
    inset: 0 100% 0 calc(-1 * var(--uap-block-padding));
    background-color: var(--uui-color-surface, #fff);
  }

  th.node-header {
    width: var(--uap-name-width, 40%);
    text-align: left;
    /* In line with the title of the block. */
    padding-left: 0;
    overflow: visible;
    color: var(--uui-color-text, #333);
  }

  td { border-bottom: 1px solid var(--uui-color-border, #f0f0f0); }

  td.node-cell {
    padding: 0;
    background-color: var(--uui-color-surface, #fff);
    vertical-align: middle;
  }

  tr:hover td { background-color: var(--uui-color-surface-emphasis, #fafafa); }

  tr.row-pending td {
    background-color: color-mix(in srgb, oklch(85% 0.15 90) 12%, var(--uui-color-surface, #fff));
  }

  /* The name of a node that opens it. Looks like plain text, but works with the keyboard. */
  .node-button {
    display: inline-flex;
    align-items: center;
    min-width: 0;
    padding: 2px 4px 2px 0;
    border: none;
    border-radius: 3px;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .node-button:hover .node-name { text-decoration: underline; }
  .node-button:focus-visible { outline: 2px solid var(--uui-color-focus); outline-offset: -2px; }

  tr.row-open { cursor: pointer; }

  /* Nodes without a rule on the way to one that has one. */
  .row-path td { padding: 0; background-color: var(--uui-color-surface, #fff); color: var(--uui-color-text-alt); }
  /* As wide as what is visible of the box, less its padding and border. */
  .row-path .node-inner {
    gap: 4px;
    margin-left: 0;
    padding-left: calc(var(--depth, 0) * var(--uui-size-4, 12px));
    position: sticky;
    left: 0;
    box-sizing: border-box;
    width: fit-content;
    max-width: calc(100cqi - 2 * var(--uap-block-padding) - 2px);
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
`];

/** The width of a table with a column "Applies to", below which it scrolls. */
const APPLIES_TO_TABLE = 1000;

/** How much of that the names get, in percent. */
const APPLIES_TO_NAMES = 27;

/**
 * Styles for a table where a node can have several rules, each on a row of its own. A second column says what
 * the rule applies to. Goes with {@link permissionTableStyles}; the tables without that column don't use it.
 */
export const appliesToStyles = css`
  :host {
    --uap-table-min-width: ${APPLIES_TO_TABLE}px;
    --uap-name-width: ${APPLIES_TO_NAMES}%;
  }

  th.for-header { width: 160px; padding-left: 0; text-align: left; color: var(--uui-color-text, #333); }
  td.for-cell { padding: 0 8px 0 0; background-color: var(--uui-color-surface, #fff); }

  /* Next to the names, which are this wide whenever there is something to scroll. */
  .for-header, .for-cell {
    position: sticky;
    left: ${(APPLIES_TO_TABLE * APPLIES_TO_NAMES) / 100}px;
    z-index: 1;
  }
  /* The two together would leave little to scroll. */
  @media (max-width: 999px) {
    .for-header, .for-cell { position: static; }
  }

  /* Cut off rather than wider, so that the columns are the same for every name. */
  .for-name { display: flex; align-items: center; min-width: 0; height: var(--uui-size-12, 36px); white-space: nowrap; }
  .for-name .node-button { max-width: 100%; }
  .for-name umb-icon { flex: none; margin-right: var(--uui-size-2, 6px); font-size: 15px; }

  /* The rules of one node belong together: no line between them below the name. */
  .more-rules td.node-cell { border-bottom-color: transparent; }
`;
