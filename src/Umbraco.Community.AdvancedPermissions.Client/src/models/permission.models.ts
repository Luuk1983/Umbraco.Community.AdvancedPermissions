/** State of a single permission entry. */
export type PermissionState = 'Allow' | 'Deny';

/** Scope of a single permission entry relative to the node it is set on. */
export type PermissionScope = 'ThisNodeOnly' | 'ThisNodeAndDescendants' | 'DescendantsOnly';

/**
 * Sentinel GUID used as the NodeKey for virtual-root (default) permission entries.
 * Replaces null to make the column non-nullable and eliminate the risk of accidental null matches.
 */
export const VIRTUAL_ROOT_NODE_KEY = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

/** A stored permission entry returned from the API. */
export interface PermissionEntry {
  id: string;
  nodeKey: string;
  roleAlias: string;
  verb: string;
  state: PermissionState;
  scope: PermissionScope;
  /**
   * Priority-override flag. When true on an entry that applies at the node being resolved
   * (depth 0), the resolver considers only flagged entries on that node when aggregating
   * across the user's user groups — a CSS `!important`-style escape hatch for cross-role
   * Explicit Deny. Node-local, verb-local: does NOT inherit and has NO effect on other
   * verbs or other nodes.
   */
  isPriorityOverride: boolean;
}

/** A content tree node with stored permission entries for a given role. */
export interface TreeNode {
  key: string;
  name: string;
  icon: string | null;
  hasChildren: boolean;
  entries: PermissionEntry[];
  /** The concurrency stamp of this node's entries, sent back on save. */
  stamp: string;
}

/**
 * A node in the tree narrowed down to the nodes a role has permission entries on. They come as a flat
 * list, parents before children; the nodes that only lead to another one have no entries.
 */
export interface RuleTreeNode extends TreeNode {
  /** The key of the node above it in the same list, or null at the top. */
  parentKey: string | null;
}

/** A tree node augmented with client-side expand/load state. */
export interface TreeNodeState extends TreeNode {
  children?: TreeNodeState[];
  expanded: boolean;
  loading: boolean;
}

/** A single step in the reasoning chain explaining an effective permission result. */
export interface ReasoningStep {
  contributingRole: string;
  state: string;
  isExplicit: boolean;
  sourceNodeKey: string;
  sourceScope: string | null;
  isFromGroupDefault: boolean;
  /** True if this contribution came from an entry flagged with priority override. */
  isPriorityOverride: boolean;
  /** The document type the contributing rule is limited to; null for a rule for every document type. */
  contentTypeKey?: string | null;
}

/** Fully resolved permission for a single verb at a node, with reasoning. */
export interface EffectivePermission {
  verb: string;
  isAllowed: boolean;
  isExplicit: boolean;
  reasoning: ReasoningStep[];
  /**
   * True when the priority-override shortcircuit fired — at least one applicable entry on
   * the resolved node carried the override flag and the resolver considered only flagged
   * entries when aggregating across the user's user groups.
   */
  wasPriorityOverrideActive?: boolean;
  /**
   * Reasoning entries that would have applied under normal resolution but were suppressed
   * by the priority override path. Empty/undefined when no override fired.
   */
  suppressedReasoning?: ReasoningStep[];
  /**
   * General rules that gave way to a rule for the page's document type, which was set on the same node or closer
   * to the page. Absent when nothing gave way. Can overlap with `suppressedReasoning`: such a rule would have given
   * way without the priority override too.
   */
  gaveWayReasoning?: ReasoningStep[];
}

/** The effective permissions of a subject at a node, plus whether start nodes let it reach the node. */
export interface EffectivePermissions {
  nodeKey: string;
  permissions: EffectivePermission[];
  /** Whether the subject can reach the node through its start nodes. */
  startNodeAccess: StartNodeAccess;
  /**
   * Content nodes only: the subject's Document Blueprint access through Document Blueprint start
   * nodes, which creating a blueprint from a document also needs. Null for Library nodes and when the
   * subject could not be found.
   */
  documentBlueprintAccess?: StartNodeSubjectState | null;
}

/** Which start nodes apply: the content tree's or the Library's. */
export type StartNodeTree = 'content' | 'library';

/** Whether a subject can reach a node through its start nodes. */
export type StartNodeAccess = 'Accessible' | 'PathOnly' | 'NotVisible';

/** The overall start-node situation of a subject. */
export type StartNodeSubjectState = 'NotApplicable' | 'RootAccess' | 'Restricted' | 'NoAccess';

/** What became of one configured start node after Umbraco combined them. */
export type StartNodeSourceStatus =
  | 'InUse'
  | 'NoStartNode'
  | 'NotSet'
  | 'CoveredBy'
  | 'ReplacedByUserStartNode'
  | 'NarrowedBy'
  | 'Ignored'
  | 'NotApplied';

/** One effective start node. */
export interface StartNodeItem {
  key: string;
  name: string;
}

/** One configured start node and what became of it. */
export interface StartNodeSourceItem {
  kind: 'UserGroup' | 'User';
  userGroupAlias: string | null;
  userGroupName: string | null;
  startNodeKey: string | null;
  startNodeName: string | null;
  isRoot: boolean;
  status: StartNodeSourceStatus;
  relatedNodeKey: string | null;
  relatedNodeName: string | null;
  relatedIsRoot: boolean;
}

/** The start nodes of a user or user group, for the start-node card. */
export interface StartNodesResponse {
  state: StartNodeSubjectState;
  startNodes: StartNodeItem[];
  sources: StartNodeSourceItem[];
}

/** A permission verb with its display name. */
export interface VerbInfo {
  verb: string;
  displayName: string;
}

/** A role (user group or $everyone) available for permission assignment. */
export interface RoleInfo {
  alias: string;
  name: string;
  isEveryone: boolean;
}

/** A user item for display in the user picker. */
export interface UserItem {
  unique: string;
  name: string;
  avatarUrls: string[];
}

/** A node in the inheritance path from root to target. */
export interface PathNode {
  key: string;
  name: string;
  icon: string | null;
}

/** Response from the permissions-for-path endpoint. */
export interface PathEntriesResponse {
  path: PathNode[];
  entries: PermissionEntry[];
}

/**
 * Stored entries for a node+role pair, together with their concurrency stamp.
 * The stamp comes from the response's `ETag` header rather than the JSON body — see
 * `getPermissionsWithStamp` in the API layer for why. An empty `stamp` means the server sent no
 * `ETag`, and the caller must treat that as "no stamp available" rather than a real value.
 */
export interface PermissionEntriesWithStamp {
  entries: PermissionEntry[];
  stamp: string;
}

/** A pending verb-level change for a node in the Security Editor. */
export interface PendingVerbChange {
  /** Entries to set for this verb. Empty array means "clear/inherit". */
  entries: Array<{ state: PermissionState; scope: PermissionScope; isPriorityOverride: boolean }>;
}

/** One node-and-user-group pair in a batch save, with the stamp the client read. */
export interface BatchSaveNode {
  /** The content node key, or VIRTUAL_ROOT_NODE_KEY for the virtual root. */
  nodeKey: string;
  /** The user group alias. */
  roleAlias: string;
  /** The replacement entries. An empty list removes all entries for the pair. */
  entries: Array<{ verb: string; state: PermissionState; scope: PermissionScope; isPriorityOverride: boolean }>;
  /** The stamp this client was given when it read these entries. */
  expectedStamp: string | undefined;
}

/** A role's stored rule for one document type on a node. */
export interface ContentTypeRule {
  /** The content node key, or VIRTUAL_ROOT_NODE_KEY for the defaults. */
  nodeKey: string;
  /** The document type. */
  contentTypeKey: string;
  /** The name of the document type. */
  name: string;
  /** The icon of the document type, if it has one. */
  icon: string | null;
  /** The stored entries, with the ordinary verbs. */
  entries: PermissionEntry[];
  /** The concurrency stamp of the entries. */
  stamp: string;
}

/** The rules for one document type that take part in one permission on a node. */
export interface ContentTypeRulesForPath {
  /** The document type of the node, or null when it has none. */
  contentTypeKey: string | null;
  /** The name of that document type. */
  contentTypeName: string | null;
  /** The entries above the node and in the defaults, of every role. */
  entries: PermissionEntry[];
}

/** One rule in a save of rules, with the stamp the client read. */
export interface SaveRule extends BatchSaveNode {
  /** The document type the rule is for, or null for the general rule. */
  contentTypeKey: string | null;
}

/** One rule the server refused because its stored entries moved. */
export interface SaveRuleConflict extends BatchSaveConflict {
  /** The document type the rule is for, or null for the general rule. */
  contentTypeKey: string | null;
}

/** One rule that was saved. */
export interface SavedRule {
  /** The content node key. */
  nodeKey: string;
  /** The document type the rule is for, or null for the general rule. */
  contentTypeKey: string | null;
  /** The stamp of what was just written. */
  stamp: string;
}

/** The result of a save of rules: either everything was written, or the server named what moved. */
export type SaveRulesResult =
  | { ok: true; saved: SavedRule[] }
  | { ok: false; conflicts: SaveRuleConflict[] };

/** One pair's new stamp after a successful batch save. */
export interface BatchSavedStamp {
  /** The content node key. */
  nodeKey: string;
  /** The user group alias. */
  roleAlias: string;
  /** The stamp of what was just written. */
  stamp: string;
}

/** One pair the server refused because its stored entries moved. */
export interface BatchSaveConflict {
  /** The content node key. */
  nodeKey: string;
  /** The user group alias. */
  roleAlias: string;
  /** What is stored right now — what the dialog shows as "stored". */
  currentEntries: PermissionEntry[];
  /** The stamp of `currentEntries`, so a resolved conflict can retry without a further read. */
  currentStamp: string;
}

/** The result of a batch save: either it wrote, or it named what moved. */
export type BatchSaveResult =
  | { ok: true; stamps: ReadonlyMap<string, string> }
  | { ok: false; conflicts: BatchSaveConflict[] };
