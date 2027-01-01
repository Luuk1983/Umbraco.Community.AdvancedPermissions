import type {
  EffectivePermission,
  PermissionState,
  PermissionScope,
  PathNode,
  ReasoningStep,
  StartNodeAccess,
} from './permission.models.js';

/**
 * Takes the place of the document type in a create rule that is the default behaviour: what counts for every
 * document type without a rule of its own. Must be the constant of the same name on the server.
 */
export const DEFAULT_BEHAVIOUR_KEY = '0fd77936-05ca-496e-b91b-b24a64e06952';

/** A non-element document type listed in the editor's doc-type picker. */
export interface DocTypeListItem {
  key: string;
  alias: string;
  name: string;
  icon: string | null;
}

/** A single stored doc-type permission entry returned from the API. */
export interface DocTypePermissionEntry {
  id: string;
  nodeKey: string;
  contentTypeKey: string;
  roleAlias: string;
  verb: string;
  state: PermissionState;
  scope: PermissionScope;
  /** Priority-override flag — same node-local semantics as `PermissionEntry.isPriorityOverride`. */
  isPriorityOverride: boolean;
}

/** Tuple-style entry shape sent to PUT. */
export interface SaveDocTypePermissionItem {
  verb: string;
  state: PermissionState;
  scope: PermissionScope;
  isPriorityOverride: boolean;
}

/** One row of the new tree-style per-node audit listing. Adds `isInAllowedChildren`. */
export interface DocTypeAuditForNodeRow {
  contentTypeKey: string;
  contentTypeAlias: string;
  contentTypeName: string;
  contentTypeIcon: string | null;
  isAllowed: boolean;
  isExplicit: boolean;
  isInAllowedChildren: boolean;
  reasoning: ReasoningStep[];
  /** True when the priority-override shortcircuit fired for this row's resolution. */
  wasPriorityOverrideActive?: boolean;
  /** Reasoning entries suppressed by the priority override path. */
  suppressedReasoning?: ReasoningStep[];
  /** The default behaviours that gave way to a rule for this document type. Absent when there are none. */
  gaveWayReasoning?: ReasoningStep[] | null;
}

/** Response of `audit-for-node`: a node key plus one row per non-element doc type. */
export interface DocTypeAuditForNodeResponse {
  nodeKey: string;
  results: DocTypeAuditForNodeRow[];
  /**
   * Whether the subject can reach the parent node through its start nodes. For the Library element-type
   * audit it is per subject: `NotVisible` when the subject has no Library access at all.
   */
  startNodeAccess: StartNodeAccess;
  /** Whether the subject may create anything on the page. Absent when that isn't known. */
  createPermission?: EffectivePermission | null;
}

/** A create rule of a user group: for one document type on one page, or the default behaviour there. */
export interface CreateRule {
  /** The page, or VIRTUAL_ROOT_NODE_KEY for the whole site. */
  nodeKey: string;
  /** The document type, or {@link DEFAULT_BEHAVIOUR_KEY}. */
  contentTypeKey: string;
  /** The name of the document type. Null for the default behaviour. */
  name: string | null;
  /** The icon of the document type. Null for the default behaviour, or when there is none. */
  icon: string | null;
  /** Everything a save of this rule replaces. */
  entries: DocTypePermissionEntry[];
  /** The concurrency stamp of the entries. */
  stamp: string;
}

/** A page in a tree narrowed down to the pages with create rules. */
export interface CreateRuleTreeNode {
  /** The page. */
  key: string;
  /** Its name. */
  name: string;
  /** Its icon, if it has one. */
  icon: string | null;
  /** Whether it has pages below it, in this list or not. */
  hasChildren: boolean;
  /** The page above it, which is in the same list, or null at the top. */
  parentKey: string | null;
}

/** A document type to make a create rule for. */
export interface CreateMenuDocumentType extends DocTypeListItem {
  /** Whether Umbraco allows a page of this type anywhere. */
  canBeCreated: boolean;
}

/** A doc-type entry shown along the inheritance path in the reasoning dialog. */
export interface DocTypePathEntry {
  id: string;
  nodeKey: string;
  contentTypeKey: string;
  roleAlias: string;
  verb: string;
  state: PermissionState;
  scope: PermissionScope;
  /** Priority-override flag — surfaced so the reasoning dialog can badge override entries. */
  isPriorityOverride: boolean;
}

/** Response of `path-entries`: inheritance path plus all doc-type entries along it. */
export interface DocTypePathEntriesResponse {
  path: PathNode[];
  entries: DocTypePathEntry[];
}

/**
 * One node's stored entries for the (role, content-type) combination selected in the editor,
 * together with that node's own concurrency stamp.
 *
 * `GetForEditor` returns one of these per node that has any stored entries for the combination —
 * a node with nothing stored has no bucket at all, which the editor treats the same as an empty
 * `entries` list with no stamp available (mirroring `PermissionEntriesWithStamp`'s empty-string
 * convention on the node-permission side).
 */
export interface DocTypeEditorNode {
  /** The content node the entries are scoped to, or VIRTUAL_ROOT_NODE_KEY for the virtual root. */
  nodeKey: string;
  /** This node's stored entries for the requested (role, content-type). */
  entries: DocTypePermissionEntry[];
  /** The concurrency stamp of `entries`, sent back on save. */
  stamp: string;
}

/** One node, user group and document type triple in a batch save, with the stamp the client read. */
export interface BatchSaveDocTypeNode {
  /** The content node key, or VIRTUAL_ROOT_NODE_KEY for the virtual root. */
  nodeKey: string;
  /** The user group alias. */
  roleAlias: string;
  /** The document type the rule is about. */
  contentTypeKey: string;
  /** The replacement entries. An empty list removes all entries for the triple. */
  entries: SaveDocTypePermissionItem[];
  /** The stamp this client was given when it read these entries. */
  expectedStamp: string | undefined;
}

/** One triple's new stamp after a successful batch save. */
export interface BatchSavedDocTypeStamp {
  /** The content node key. */
  nodeKey: string;
  /** The user group alias. */
  roleAlias: string;
  /** The document type. */
  contentTypeKey: string;
  /** The stamp of what was just written. */
  stamp: string;
}

/** One triple the server refused because its stored entries moved. */
export interface BatchSaveDocTypeConflict {
  /** The content node key. */
  nodeKey: string;
  /** The user group alias. */
  roleAlias: string;
  /** The document type. */
  contentTypeKey: string;
  /** What is stored right now — what the dialog shows as "stored". */
  currentEntries: DocTypePermissionEntry[];
  /** The stamp of `currentEntries`, so a resolved conflict can retry without a further read. */
  currentStamp: string;
}

/** The result of a doc-type batch save: either it wrote, or it named what moved. */
export type BatchSaveDocTypeResult =
  | { ok: true; stamps: ReadonlyMap<string, string> }
  | { ok: false; conflicts: BatchSaveDocTypeConflict[] };
