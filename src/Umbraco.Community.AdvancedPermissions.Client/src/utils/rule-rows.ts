/** What {@link buildRuleRows} needs to know about a node. */
export interface RuleRowNode {
  /** The node's key. */
  key: string;
  /** The key of the node above it, or null at the top. */
  parentKey: string | null;
}

/** One row of a tree narrowed down to the nodes with rules. */
export type RuleRow<T> =
  /** Nodes without a rule that lead to one, each the parent of the next, together on one row. */
  | { kind: 'path'; depth: number; nodes: T[] }
  /** A node with a rule. */
  | { kind: 'node'; depth: number; node: T };

/**
 * Works out the rows of a tree that only shows the nodes with rules.
 *
 * The nodes above them are there to show the way, not to be read one by one. A run of them with nothing
 * branching off therefore shares one row, and the indentation counts rows rather than levels, which
 * keeps room for the names however deep the tree is.
 * @template T The node type.
 * @param nodes The nodes, parents before children and siblings in display order.
 * @param hasRule Whether a node has a rule. A branch without any is left out.
 * @returns The rows, top to bottom.
 */
export function buildRuleRows<T extends RuleRowNode>(
  nodes: ReadonlyArray<T>,
  hasRule: (node: T) => boolean,
): RuleRow<T>[] {
  const known = new Set(nodes.map((n) => n.key));
  const children = new Map<string | null, T[]>();
  // From the bottom up, so that a node is only kept once it is known whether anything below it is.
  for (const node of [...nodes].reverse()) {
    if (!hasRule(node) && !children.has(node.key)) continue;
    const parent = node.parentKey !== null && known.has(node.parentKey) ? node.parentKey : null;
    children.set(parent, [node, ...(children.get(parent) ?? [])]);
  }

  const rows: RuleRow<T>[] = [];
  const add = (node: T, depth: number, path: T[]): void => {
    const below = children.get(node.key) ?? [];
    if (hasRule(node)) {
      rows.push({ kind: 'node', depth, node });
    } else {
      const nodesSoFar = [...path, node];
      const [only] = below;
      if (below.length === 1 && only && !hasRule(only)) {
        add(only, depth, nodesSoFar);
        return;
      }
      rows.push({ kind: 'path', depth, nodes: nodesSoFar });
    }
    for (const child of below) add(child, depth + 1, []);
  };
  for (const node of children.get(null) ?? []) add(node, 0, []);
  return rows;
}

/**
 * Adds the nodes an editor can't do without to a freshly read list: a node holding an unsaved change has to
 * stay findable, or a save would skip the change without saying so. A fresh list can lack one when the
 * change was made while the read was under way, or when the node was deleted meanwhile.
 * @template T The node type.
 * @param fresh The nodes as just read.
 * @param known The nodes the editor knew already, parents before children.
 * @param keep The keys of the nodes that have to stay.
 * @returns The fresh nodes, followed by the missing ones with the nodes above them. The same list when
 * nothing is missing.
 */
export function retainNodes<T extends RuleRowNode>(
  fresh: ReadonlyArray<T>,
  known: ReadonlyArray<T>,
  keep: ReadonlySet<string>,
): ReadonlyArray<T> {
  const present = new Set(fresh.map((n) => n.key));
  const byKey = new Map(known.map((n) => [n.key, n]));
  const missing = new Set<string>();
  for (const key of keep) {
    for (let node = byKey.get(key); node && !present.has(node.key); node = byKey.get(node.parentKey ?? '')) {
      missing.add(node.key);
    }
  }
  return missing.size === 0 ? fresh : [...fresh, ...known.filter((n) => missing.has(n.key))];
}

/** What an editor holds of what is stored for a node: the entries, and the stamp they were read under. */
export interface HeldNode<E> {
  /** The entries. */
  entries: E;
  /** Their concurrency stamp. */
  stamp: string;
}

/**
 * Puts freshly read nodes in place without losing what the editor holds for some of them.
 *
 * The entries and the stamp a change was made against have to stay together until the fresh ones have been
 * compared with them. A node that enters a view with a fresh stamp while an unsaved change on it was made
 * against an older one would pass the server's check on the next save, and overwrite somebody else's change
 * that nobody was asked about.
 * @template E The type of the entries.
 * @template T The node type.
 * @param fresh The nodes as just read.
 * @param held What the editor holds for a node it has to compare first, or null to take the fresh values.
 * @returns The nodes.
 */
export function keepHeld<E, T extends HeldNode<E> & { key: string }>(
  fresh: ReadonlyArray<T>,
  held: (key: string) => HeldNode<E> | null,
): T[] {
  return fresh.map((node) => {
    const mine = held(node.key);
    return mine ? { ...node, entries: mine.entries, stamp: mine.stamp } : node;
  });
}
