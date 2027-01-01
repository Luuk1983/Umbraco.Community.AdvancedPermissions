/** What a tree shows of a page. */
export interface StructureNode {
  /** The page. */
  key: string;
  /** Its name. */
  name: string;
  /** Its icon, if it has one. */
  icon: string | null;
  /** Whether it has pages below it. */
  hasChildren: boolean;
}

/** A page in a tree that can be opened and closed. */
export interface StructureTreeNode extends StructureNode {
  /** Whether the pages below it are shown. */
  expanded: boolean;
  /** Whether they are being fetched. */
  loading: boolean;
  /** The pages below it, once they were fetched. */
  children?: StructureTreeNode[];
}

/**
 * Takes over freshly read levels of a tree without losing what the user has opened. What is open is looked up now
 * and not when the read began, because the tree stays usable in the meantime.
 *
 * The children of a closed page are dropped; opening it fetches them again.
 * @param current The pages on screen, or null for a first read.
 * @param levels The pages that were read, by the key of the page above them, and null for the top.
 * @param parentKey The page to start below.
 * @returns The new pages.
 */
export function mergeLevels(
  current: ReadonlyArray<StructureTreeNode> | null | undefined,
  levels: ReadonlyMap<string | null, ReadonlyArray<StructureNode>>,
  parentKey: string | null = null,
): StructureTreeNode[] {
  const known = new Map((current ?? []).map((node) => [node.key, node]));
  const level = levels.get(parentKey) ?? current ?? [];

  return level.map(({ key, name, icon, hasChildren }) => {
    const shown = known.get(key);
    const expanded = hasChildren && shown?.expanded === true;
    return {
      key,
      name,
      icon,
      hasChildren,
      expanded,
      loading: shown?.loading === true,
      ...(expanded ? { children: mergeLevels(shown?.children, levels, key) } : {}),
    };
  });
}
