import type { DocTypeAuditForNodeRow } from '../models/doc-type-permission.models.js';
import type { EffectivePermission } from '../models/permission.models.js';

/** From this many page types on, the ones of a page are folded. */
const FOLD_FROM = 10;

/** How many page types are left when they are folded. */
const SHOWN_WHEN_FOLDED = 8;

/** What the viewer shows for the create menu of one page. */
export type CreateMenu =
  /** The page types Umbraco allows there, and how many of them are folded away. */
  | { kind: 'types'; shown: Array<{ row: DocTypeAuditForNodeRow; hidden: boolean }>; more: number }
  /** Umbraco allows no page type at all there. */
  | { kind: 'nothingAllowed' }
  /** The subject may not create anything there. */
  | { kind: 'noPermission' }
  /** Umbraco allows page types there, but none of the chosen ones. */
  | { kind: 'notChosen' };

/**
 * Works out what the create menu of a page looks like: first what is in it, then what the filter took out.
 * @param rows What the server says about every document type.
 * @param createPermission Whether the subject may create anything on the page, or null when that isn't known.
 * @param chosen The keys of the document types to narrow down to, in lower case; empty for all of them.
 * @param unfolded Whether to show all types, however many there are.
 * @returns What to show.
 */
export function createMenuOf(
  rows: ReadonlyArray<DocTypeAuditForNodeRow>,
  createPermission: EffectivePermission | null,
  chosen: ReadonlySet<string>,
  unfolded: boolean,
): CreateMenu {
  const possible = rows.filter((row) => row.isInAllowedChildren);
  if (possible.length === 0) return { kind: 'nothingAllowed' };
  if (createPermission?.isAllowed === false) return { kind: 'noPermission' };

  const wanted = possible
    .filter((row) => chosen.size === 0 || chosen.has(row.contentTypeKey.toLowerCase()))
    .map((row) => ({ row, hidden: !row.isAllowed }))
    .sort((a, b) => Number(a.hidden) - Number(b.hidden)
      || a.row.contentTypeName.localeCompare(b.row.contentTypeName, undefined, { sensitivity: 'base' }));
  if (wanted.length === 0) return { kind: 'notChosen' };

  const shown = unfolded || wanted.length < FOLD_FROM ? wanted : wanted.slice(0, SHOWN_WHEN_FOLDED);
  return { kind: 'types', shown, more: wanted.length - shown.length };
}
