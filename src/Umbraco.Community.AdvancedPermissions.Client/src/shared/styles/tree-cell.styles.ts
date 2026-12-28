import { css } from '@umbraco-cms/backoffice/external/lit';

/**
 * Styles for the name cell of a table that shows a tree, with the sizes of Umbraco's own trees: rows of
 * 36px, 12px further in per level, and an arrow of 12px. The first level starts exactly where the cell
 * starts, so that it lines up with the header and the title above it.
 */
export const treeCellStyles = css`
  .node-inner {
    display: flex;
    align-items: center;
    /* 9px further to the left than it looks, so that what is cut off there is not the arrow. */
    margin-left: -9px;
    padding: 0 8px 0 calc(9px + var(--depth, 0) * var(--uui-size-4, 12px));
    overflow: hidden;
    height: var(--uui-size-12, 36px);
    white-space: nowrap;
  }

  /* The arrow and the space before the icon take 15px. The part of the button that can be clicked is 24px
     wide, like Umbraco's, and sticks out to the left. */
  .expander {
    box-sizing: border-box;
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: end;
    width: 24px;
    height: 100%;
    margin: 0 0 0 -9px;
    padding: 0 3px 0 0;
    border: none;
    background: none;
    color: var(--uui-color-interactive);
    font-size: 12px;
  }
  /* The viewers scroll their table in this box, which would cut that part off. */
  .table-wrap {
    margin-left: -9px;
    padding-left: 9px;
  }
  button.expander { cursor: pointer; }
  button.expander:hover { color: var(--uui-color-interactive-emphasis); }
  button.expander:focus-visible { outline: 2px solid var(--uui-color-focus); outline-offset: -2px; }

  .node-inner umb-icon {
    flex: none;
    margin-right: var(--uui-size-2, 6px);
    font-size: 15px;
  }

  .node-name {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .node-name.muted { color: var(--uui-color-text-alt, #888); }
`;
