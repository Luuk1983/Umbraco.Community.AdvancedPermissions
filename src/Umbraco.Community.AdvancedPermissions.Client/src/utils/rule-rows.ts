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
