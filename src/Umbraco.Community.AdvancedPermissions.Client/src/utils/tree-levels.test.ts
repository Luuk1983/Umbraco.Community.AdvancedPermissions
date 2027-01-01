import { describe, expect, it } from 'vitest';
import { mergeLevels, type StructureNode } from './tree-levels.js';

const page = (key: string, hasChildren = false): StructureNode => ({ key, name: key, icon: null, hasChildren });
const shown = (key: string, changes: object = {}): object => ({ ...page(key), expanded: false, loading: false, ...changes });

describe('mergeLevels', () => {
  it('builds a first tree with everything closed', () => {
    expect(mergeLevels(null, new Map([[null, [page('home', true), page('settings')]]])))
      .toEqual([shown('home', { hasChildren: true }), shown('settings')]);
  });

  it('takes over new, renamed and removed pages, and keeps what is open', () => {
    const current = [
      { ...page('home', true), expanded: true, loading: false, children: [{ ...page('old'), expanded: false, loading: false }] },
      { ...page('gone'), expanded: false, loading: false },
    ];
    const levels = new Map([
      [null, [{ ...page('home', true), name: 'Homepage' }]],
      ['home', [page('new')]],
    ]);

    expect(mergeLevels(current, levels)).toEqual([
      shown('home', { name: 'Homepage', hasChildren: true, expanded: true, children: [shown('new')] }),
    ]);
  });

  it('keeps a page that was opened or closed while the read was out', () => {
    const child = { ...page('child'), expanded: false, loading: false };
    const opened = [{ ...page('home', true), expanded: true, loading: false, children: [child] }];
    const closed = [{ ...page('home', true), expanded: false, loading: false, children: [child] }];

    // Opened meanwhile: its children were not asked for, so the ones on screen stay.
    expect(mergeLevels(opened, new Map([[null, [page('home', true)]]]))).toEqual(opened);
    // Closed meanwhile: it stays closed, and opening it reads the children again.
    expect(mergeLevels(closed, new Map([[null, [page('home', true)]], ['home', [page('child')]]])))
      .toEqual([shown('home', { hasChildren: true })]);
  });

  it('keeps the loader of a page that is being opened', () => {
    const current = [{ ...page('home', true), expanded: false, loading: true }];
    expect(mergeLevels(current, new Map([[null, [page('home', true)]]]))).toEqual(current);
  });

  it('closes a page that has nothing below it any more', () => {
    const current = [{ ...page('home', true), expanded: true, loading: false, children: [{ ...page('child'), expanded: false, loading: false }] }];
    expect(mergeLevels(current, new Map([[null, [page('home')]], ['home', []]]))).toEqual([shown('home')]);
  });
});
