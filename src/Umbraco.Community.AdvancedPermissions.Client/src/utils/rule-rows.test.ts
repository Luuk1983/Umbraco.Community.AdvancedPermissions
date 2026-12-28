import { describe, expect, it } from 'vitest';
import { buildRuleRows, keepHeld, retainNodes } from './rule-rows.js';

/**
 * Builds nodes from paths, depth-first as given. A name ending in `*` has a rule.
 * @param paths The paths, with their parts separated by a slash.
 * @returns The nodes.
 */
function nodes(...paths: string[]): Array<{ key: string; parentKey: string | null; rule: boolean }> {
  const rules = new Set(paths.flatMap((p) => p.split('/')).filter((n) => n.endsWith('*')).map((n) => n.slice(0, -1)));
  const out = new Map<string, { key: string; parentKey: string | null; rule: boolean }>();
  for (const path of paths) {
    let parentKey: string | null = null;
    for (const part of path.split('/')) {
      const key = part.replace(/\*$/, '');
      if (!out.has(key)) out.set(key, { key, parentKey, rule: rules.has(key) });
      parentKey = key;
    }
  }
  return [...out.values()];
}

/** The rows as text: the depth, then the names; a path row between brackets. */
const rows = (...paths: string[]): string[] =>
  buildRuleRows(nodes(...paths), (n) => n.rule).map((row) =>
    row.kind === 'path' ? `${row.depth} [${row.nodes.map((n) => n.key).join(' > ')}]` : `${row.depth} ${row.node.key}`);

describe('buildRuleRows', () => {
  it('puts pages without a rule on one row until the tree branches or a rule follows', () => {
    expect(rows('Home/Products/Clothing/Men/T-shirts*/Tattoo*', 'Home/Blog*')).toEqual([
      '0 [Home]', '1 [Products > Clothing > Men]', '2 T-shirts', '3 Tattoo', '1 Blog',
    ]);
  });

  it('puts the whole way to a single rule on one row', () => {
    expect(rows('Home/About/Careers*')).toEqual(['0 [Home > About]', '1 Careers']);
  });

  it('starts a new path row below a page with a rule', () => {
    expect(rows('Home*/Products/T-shirts*')).toEqual(['0 Home', '1 [Products]', '2 T-shirts']);
  });

  it('shows nothing when nothing has a rule', () => {
    expect(rows('Home/Products')).toEqual([]);
  });

  it('leaves out a branch without rules, also when deciding where the tree branches', () => {
    expect(rows('Home/News/Archive', 'Home/Blog/Post*')).toEqual(['0 [Home > Blog]', '1 Post']);
  });

  it('keeps several top pages apart', () => {
    expect(rows('A*', 'B*')).toEqual(['0 A', '0 B']);
  });

  it('treats a page whose parent is not in the list as a top page', () => {
    const orphan = [{ key: 'Post', parentKey: 'gone', rule: true }];
    expect(buildRuleRows(orphan, (n) => n.rule)).toEqual([{ kind: 'node', depth: 0, node: orphan[0] }]);
  });
});

describe('retainNodes', () => {
  const known = nodes('Home/Blog/Post', 'Home/About');
  const keys = (list: ReadonlyArray<{ key: string }>): string[] => list.map((n) => n.key);

  it('is the fresh list when it has every node that has to stay', () => {
    const fresh = nodes('Home/Blog/Post');
    expect(retainNodes(fresh, known, new Set(['Post']))).toBe(fresh);
  });

  it('keeps a node that has to stay but was not returned, with the way to it', () => {
    const fresh = nodes('Home');
    expect(keys(retainNodes(fresh, known, new Set(['Post'])))).toEqual(['Home', 'Blog', 'Post']);
  });

  it('does not keep anything else', () => {
    expect(keys(retainNodes([], known, new Set(['About'])))).toEqual(['Home', 'About']);
  });

  it('ignores a node nobody knows', () => {
    expect(retainNodes([], known, new Set(['gone']))).toEqual([]);
  });
});

describe('keepHeld', () => {
  const read = (key: string, value: string) => ({ key, name: key, entries: [value], stamp: `stamp of ${value}` });

  it('keeps what the editor holds for a node with unsaved work, stamp included', () => {
    // Taking the fresh stamp would let the next save pass the server's check and overwrite a change by
    // somebody else that the user was never asked about.
    const fresh = [read('Blog', 'theirs'), read('About', 'theirs')];
    const held = new Map([['Blog', read('Blog', 'loaded')], ['About', read('About', 'loaded')]]);

    const nodes = keepHeld(fresh, (key) => (key === 'Blog' ? held.get(key) ?? null : null));

    expect(nodes.map((n) => [n.key, n.entries, n.stamp])).toEqual([
      ['Blog', ['loaded'], 'stamp of loaded'],
      ['About', ['theirs'], 'stamp of theirs'],
    ]);
  });

  it('takes everything else about the node from the fresh read', () => {
    const [node] = keepHeld([{ ...read('Blog', 'theirs'), name: 'Renamed' }], () => read('Blog', 'loaded'));
    expect(node!.name).toBe('Renamed');
  });
});
