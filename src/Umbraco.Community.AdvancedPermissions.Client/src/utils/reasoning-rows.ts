import type { PermissionEntry, ReasoningStep } from '../models/permission.models.js';

/** One line of the explanation: what one rule sets on a page. */
export interface ReasoningRoleEntries {
  /** The alias of the user group. */
  role: string;
  /** The entries of the rule. */
  entries: PermissionEntry[];
  /** The document type the rule is limited to. Absent for a rule for every type. */
  contentTypeKey?: string;
}

/** What the lines are built from. */
export interface ReasoningInput {
  /** The general entries on the path to the page, of every user group. */
  general: ReadonlyArray<PermissionEntry>;
  /** The entries of rules for the page's own document type on that path. */
  forType: ReadonlyArray<PermissionEntry>;
  /** That document type, or null when the page has none. */
  contentTypeKey: string | null;
  /** The page that is explained. */
  targetKey: string;
  /** The user groups that have a say for the subject. */
  roles: ReadonlySet<string>;
}

/** The explanation of one permission on one page. */
export interface ReasoningRows {
  /** The lines per page on the path. */
  byNode: Map<string, ReasoningRoleEntries[]>;
  /** Whether rules on one page disagree, so that it is worth pointing out which one decided. */
  showStars: boolean;
}

/**
 * Whether an entry reaches the page, seen from where it is set.
 * @param entry The entry.
 * @param targetKey The page.
 * @returns `true` when it does.
 */
function reaches(entry: PermissionEntry, targetKey: string): boolean {
  return entry.nodeKey === targetKey ? entry.scope !== 'DescendantsOnly' : entry.scope !== 'ThisNodeOnly';
}

/**
 * Whether different rules on one page disagree. A single rule that says something else for the page than for what
 * is below it does not disagree with itself.
 * @param rows The lines of the page.
 * @returns `true` when one allows and another denies.
 */
function disagree(rows: ReadonlyArray<ReasoningRoleEntries>): boolean {
  const says = (state: 'Allow' | 'Deny'): boolean => rows.some((row) => row.entries.some((e) => e.state === state));
  return rows.length > 1 && says('Allow') && says('Deny');
}

/**
 * Works out the lines of the explanation: per page on the path, one for every rule that reaches the page. A user
 * group can have two rules on a page, a general one and one for the page's document type. The latter comes first,
 * because it goes first.
 * @param input What is known.
 * @returns The lines.
 */
export function buildReasoningRows({ general, forType, contentTypeKey, targetKey, roles }: ReasoningInput): ReasoningRows {
  const byNode = new Map<string, ReasoningRoleEntries[]>();

  const add = (entries: ReadonlyArray<PermissionEntry>, typeKey: string | null): void => {
    for (const entry of entries) {
      if (!roles.has(entry.roleAlias) || !reaches(entry, targetKey)) continue;

      const rows = byNode.get(entry.nodeKey) ?? [];
      byNode.set(entry.nodeKey, rows);
      const row = rows.find((r) => r.role === entry.roleAlias && (r.contentTypeKey ?? null) === typeKey);
      if (row) row.entries.push(entry);
      else rows.push({ role: entry.roleAlias, entries: [entry], ...(typeKey === null ? {} : { contentTypeKey: typeKey }) });
    }
  };
  if (contentTypeKey !== null) add(forType, contentTypeKey);
  add(general, null);

  return { byNode, showStars: [...byNode.values()].some(disagree) };
}

/**
 * Whether a line is the rule that decided the result.
 * @param row The line.
 * @param nodeKey The page it is on.
 * @param step The deciding step, as the server reports it first.
 * @returns `true` when it is.
 */
export function isDeterminingRow(
  row: ReasoningRoleEntries,
  nodeKey: string,
  step: Pick<ReasoningStep, 'contributingRole' | 'sourceNodeKey' | 'contentTypeKey'> | undefined,
): boolean {
  return step !== undefined
    && step.contributingRole === row.role
    && step.sourceNodeKey === nodeKey
    && (step.contentTypeKey ?? null) === (row.contentTypeKey ?? null);
}
