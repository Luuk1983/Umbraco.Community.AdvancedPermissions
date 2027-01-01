import { describe, expect, it } from 'vitest';
import type { DocTypeAuditForNodeRow } from '../models/doc-type-permission.models.js';
import type { EffectivePermission } from '../models/permission.models.js';
import { createMenuOf, type CreateMenu } from './create-menu.js';

const type = (name: string, changes: Partial<DocTypeAuditForNodeRow> = {}): DocTypeAuditForNodeRow => ({
  contentTypeKey: name.toUpperCase(),
  contentTypeAlias: name,
  contentTypeName: name,
  contentTypeIcon: null,
  isAllowed: true,
  isExplicit: false,
  isInAllowedChildren: true,
  reasoning: [],
  ...changes,
});

const types = (count: number): DocTypeAuditForNodeRow[] =>
  Array.from({ length: count }, (_, i) => type(`Type ${String.fromCharCode(65 + i)}`));

const create = (isAllowed: boolean): EffectivePermission =>
  ({ verb: 'Umb.Document.Create', isAllowed, isExplicit: false, reasoning: [] });

const menu = (rows: DocTypeAuditForNodeRow[], changes: { create?: EffectivePermission | null; chosen?: string[]; unfolded?: boolean } = {}): CreateMenu =>
  createMenuOf(rows, changes.create === undefined ? create(true) : changes.create, new Set(changes.chosen ?? []), changes.unfolded ?? false);

/** The names, with a minus in front of the hidden ones. */
const names = (result: CreateMenu): string[] =>
  (result.kind === 'types' ? result.shown.map(({ row, hidden }) => (hidden ? `-${row.contentTypeName}` : row.contentTypeName)) : [result.kind]);

describe('createMenuOf', () => {
  it('gives what is in the menu first, then what the filter hides, each by name', () => {
    const rows = [type('Product', { isAllowed: false }), type('news item'), type('Blog', { isAllowed: false }), type('Event')];
    expect(names(menu(rows))).toEqual(['Event', 'news item', '-Blog', '-Product']);
  });

  it('leaves out the types Umbraco does not allow there', () => {
    expect(names(menu([type('Event'), type('Home', { isInAllowedChildren: false })]))).toEqual(['Event']);
  });

  it('folds from ten types', () => {
    const nine = menu(types(9));
    expect(nine).toMatchObject({ kind: 'types', more: 0 });
    expect(names(nine)).toHaveLength(9);

    const ten = menu(types(10));
    expect(ten).toMatchObject({ kind: 'types', more: 2 });
    expect(names(ten)).toHaveLength(8);

    expect(menu(types(10), { unfolded: true })).toMatchObject({ kind: 'types', more: 0 });
    expect(names(menu(types(10), { unfolded: true }))).toHaveLength(10);
  });

  it('says so when Umbraco allows nothing, also without the Create permission', () => {
    const rows = [type('Home', { isInAllowedChildren: false })];
    expect(menu(rows)).toEqual({ kind: 'nothingAllowed' });
    expect(menu(rows, { create: create(false) })).toEqual({ kind: 'nothingAllowed' });
    expect(menu(rows, { chosen: ['home'] })).toEqual({ kind: 'nothingAllowed' });
    expect(menu([])).toEqual({ kind: 'nothingAllowed' });
  });

  it('says so when there is no Create permission, whatever the filter does', () => {
    expect(menu([type('Event')], { create: create(false) })).toEqual({ kind: 'noPermission' });
  });

  it('shows the types when it is not known whether creating is allowed', () => {
    expect(names(menu([type('Event')], { create: null }))).toEqual(['Event']);
  });

  it('narrows down to the chosen types, whatever the casing of their keys', () => {
    const rows = [type('Event'), type('Blog', { isAllowed: false }), type('Product')];
    expect(names(menu(rows, { chosen: ['event', 'blog'] }))).toEqual(['Event', '-Blog']);
  });

  it('does not claim that Umbraco allows nothing when only the chosen types are not possible', () => {
    const rows = [type('Event'), type('Home', { isInAllowedChildren: false })];
    expect(menu(rows, { chosen: ['home'] })).toEqual({ kind: 'notChosen' });
  });
});
