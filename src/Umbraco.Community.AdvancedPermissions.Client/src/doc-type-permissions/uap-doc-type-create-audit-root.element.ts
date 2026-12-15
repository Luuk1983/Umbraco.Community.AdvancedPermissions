import { html, css, nothing, customElement, state, query } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UmbLocalizationController } from '@umbraco-cms/backoffice/localization-api';
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification';
import { UMB_MODAL_MANAGER_CONTEXT } from '@umbraco-cms/backoffice/modal';
import type {
  RoleInfo,
  UserItem,
  PathNode,
  PermissionEntry,
  StartNodeAccess,
} from '../models/permission.models.js';
import { getRoles, getTreeRoot, getTreeChildren, getStartNodes } from '../api/advanced-permissions.api.js';
import { blockedPlaceholderPermission, isBlocked, rowBadge } from '../start-nodes/start-node-display.js';
import { StartNodesLoader } from '../start-nodes/start-nodes-loader.js';
import {
  getDocTypes,
  getDocTypeAuditForNode,
  getDocTypePathEntries,
} from '../api/doc-type-permissions.api.js';
import type {
  DocTypeListItem,
  DocTypeAuditForNodeRow,
} from '../models/doc-type-permission.models.js';
import { updateNode, findNode } from '../utils/tree-ops.js';
import { loadSelection, saveSelection, clearSelection } from '../utils/selection-store.js';
import type { CellInfo } from '../utils/cell-info.js';
import { clearEffectivePermissionCache } from '../conditions/document-user-permission.condition.js';
import { UAP_ROLE_PICKER_MODAL } from '../access-viewer/role-picker-modal.token.js';
import { UAP_USER_PICKER_MODAL } from '../access-viewer/user-picker-modal.token.js';
import { UMB_DOCUMENT_TYPE_PICKER_MODAL } from '@umbraco-cms/backoffice/document-type';
import { UapSecurityEventsController, UAP_EVENT_SOURCES } from '../live/security-events.controller.js';
import type { UapRefreshPhase } from '../live/refresh-phase.js';
import '../live/uap-live-refresh.element.js';
import '../shared/components/uap-perm-block.element.js';
import '../shared/components/uap-reasoning-dialog.element.js';
import '../start-nodes/uap-start-node-badge.element.js';
import '../start-nodes/uap-start-node-strip.element.js';
import '../help/uap-page-intro.element.js';
import '../help/uap-selection-panel.element.js';
import type { UapSelectorGroup } from '../help/uap-selection-panel.element.js';
import type {
  UapReasoningDialogElement,
  ReasoningRoleEntries,
} from '../shared/components/uap-reasoning-dialog.element.js';
import { describeError } from '../utils/describe-error.js';

/**
 * Verb columns shown by the audit. v1 ships only one verb; the list exists so future of-type
 * verbs become additional columns by simply appending here.
 */
const VERBS: ReadonlyArray<{ verb: string; labelKey: string }> = [
  { verb: 'Umb.Document.CreateOfType', labelKey: 'uap_docTypePermissions_verbInsert' },
];

/** Stable identifier used to key this surface's remembered selection (issue #46). */
const SURFACE_ID = 'doc-type-create-audit';

/**
 * Tree node augmented with audit data: a map of doc-type-key → audit row, plus the standard
 * lazy-load flags. Mirrors the Access Viewer's `ViewerTreeNode`.
 */
interface AuditTreeNode {
  /** The content node's key. */
  key: string;
  /** The content node's display name. */
  name: string;
  /** The content node's icon, if it has one. */
  icon: string | null;
  /** Whether the node has children to fetch when it is expanded. */
  hasChildren: boolean;
  /** Whether the node's children are showing. */
  expanded: boolean;
  /** Whether the node's children are being fetched. */
  loading: boolean;
  /** Map of contentTypeKey → audit row (null = not yet loaded). */
  auditResults: Map<string, DocTypeAuditForNodeRow> | null;
  /** Whether the subject can reach the node through its start nodes (null = not yet loaded). */
  startNodeAccess: StartNodeAccess | null;
  /** The loaded children, once the node has been expanded. */
  children?: AuditTreeNode[];
}

/**
 * Document-type Create Audit workspace.
 *
 * Mirrors the Access Viewer: dual subject picker (role OR user), lazy-loaded tree, and a
 * reasoning dialog. The columns are non-element doc types (instead of verbs) and the cells
 * show `allow` / `deny` / `n/a` (when the doc type isn't in the parent's allowed-children list)
 * / `loading`.
 *
 * Like the Access Viewer it is a viewer: it holds nothing of the user's, so a live or manual
 * refresh simply makes it correct again, in place, without a loader and without asking anything.
 */
@customElement('uap-doc-type-create-audit-root')
export class UapDocTypeCreateAuditRootElement extends UmbLitElement {
  #localize = new UmbLocalizationController(this);

  // ── Metadata ────────────────────────────────────────────────────────────
  /** Every non-element document type, used to map the picker's chosen key back to a name and icon. */
  @state() private _docTypes: DocTypeListItem[] = [];
  /** Maps role alias → display name (for the reasoning dialog). */
  #roleNames = new Map<string, string>();

  // ── Subject selection ────────────────────────────────────────────────────
  /** The user group being audited, when the subject is a group. */
  @state() private _selectedRole: RoleInfo | null = null;
  /** The user being audited, when the subject is a user. */
  @state() private _selectedUser: UserItem | null = null;
  /** Whichever subject was picked last drives the tree. */
  @state() private _activeSubject: 'role' | 'user' | null = null;

  /**
   * The doc-type whose effective permissions to audit. Required: the audit table only renders
   * once both a subject and a doc-type are picked. Columns are verbs (currently just "Insert");
   * cells show the effective state for (subject, node, doc-type, verb).
   */
  @state() private _selectedDocType: DocTypeListItem | null = null;

  // ── Tree ─────────────────────────────────────────────────────────────────
  /** The loaded tree, with each node's audit rows; rows swap their data in place on a refresh. */
  @state() private _treeNodes: AuditTreeNode[] = [];
  /** True only for a first load or a subject change, which hides the grid behind the loader. A live refresh never sets it. */
  @state() private _loading = false;
  /** The last load failure, shown above the grid. */
  @state() private _error: string | null = null;

  // ── Reasoning dialog ─────────────────────────────────────────────────────
  /** The node whose cell opened the reasoning dialog. */
  @state() private _reasoningNode: AuditTreeNode | null = null;
  /** The document type whose cell opened the reasoning dialog. */
  @state() private _reasoningContentTypeKey: string | null = null;
  /** The ancestor chain, root first, that the dialog walks through. */
  @state() private _dialogPath: PathNode[] = [];
  /** nodeKey → the user groups' entries at that node that contributed to the result. */
  @state() private _dialogEntriesByNode: Map<string, ReasoningRoleEntries[]> = new Map();
  /** True while the dialog's inheritance path is being fetched. */
  @state() private _dialogLoading = false;
  /** Whether the dialog should show stars on deny entries (deny trumping allow). */
  @state() private _dialogShowStars = false;

  /** Where the refresh control is: idle, refreshing, or briefly confirming an update. */
  @state() private _refreshPhase: UapRefreshPhase = 'idle';

  @query('uap-reasoning-dialog') private _reasoningDialog!: UapReasoningDialogElement;

  #notificationContext: typeof UMB_NOTIFICATION_CONTEXT.TYPE | undefined = undefined;
  #modalManager: typeof UMB_MODAL_MANAGER_CONTEXT.TYPE | undefined = undefined;
  #loadAbortController: AbortController | null = null;

  /** The subject's start nodes and their load state, for the strip and the blocked dialog. */
  #startNodes = new StartNodesLoader(this, (subject, signal) => getStartNodes(subject, signal));

  /** Live-event subscription; also the entry point for the manual refresh control. */
  #liveEvents: UapSecurityEventsController;

  constructor() {
    super();
    this.consumeContext(UMB_NOTIFICATION_CONTEXT, (ctx) => {
      this.#notificationContext = ctx ?? undefined;
    });
    this.consumeContext(UMB_MODAL_MANAGER_CONTEXT, (ctx) => {
      this.#modalManager = ctx ?? undefined;
    });

    // A viewer holds nothing of the user's, so it never asks and never flags - it just becomes
    // correct again. The keys are ignored deliberately: a permission written on an ancestor moves
    // what every descendant on screen resolves to, so there is no subset worth refetching.
    // Sources: Shows who may create which document type where, resolved from the document-type store along
    // the content path, so it listens for `docTypePermissions` plus `access` (group membership, group
    // deletion, and content moves or deletes all change the resolution). It must NOT listen to
    // `elementTypePermissions`, which is the other editor's half of the same table. Content-node and
    // library writes do not feed this resolution.
    this.#liveEvents = new UapSecurityEventsController(
      this,
      async () => {
        if (!this.#subject) return;
        // Whatever the backoffice remembers about effective permissions may be what just changed;
        // dropped first so nothing refetched here is answered from it.
        clearEffectivePermissionCache();
        // Background: the grid stays on screen and each row swaps in place as its answer arrives.
        await this.#reloadAudit(true);
      },
      (phase) => { this._refreshPhase = phase; },
      [
        UAP_EVENT_SOURCES.docTypePermissions,
        UAP_EVENT_SOURCES.access,
      ],
    );
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#loadMeta();
    this.#restoreSelection();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#loadAbortController?.abort();
  }

  /** Restores the last-used subject and document type; loads the tree once a subject is present. */
  #restoreSelection(): void {
    const stored = loadSelection(SURFACE_ID);
    if (stored?.docType) this._selectedDocType = stored.docType;
    if (stored?.subjectKind === 'role' && stored.role) {
      this._selectedRole = stored.role;
      this._activeSubject = 'role';
      void this.#loadTree();
    } else if (stored?.subjectKind === 'user' && stored.user) {
      this._selectedUser = stored.user;
      this._activeSubject = 'user';
      void this.#loadTree();
    }
  }

  /** Persists the selection only when complete (subject + document type); otherwise forgets it. */
  #persistSelection(): void {
    if (this._activeSubject === 'role' && this._selectedRole && this._selectedDocType) {
      saveSelection(SURFACE_ID, { subjectKind: 'role', role: this._selectedRole, docType: this._selectedDocType });
    } else if (this._activeSubject === 'user' && this._selectedUser && this._selectedDocType) {
      saveSelection(SURFACE_ID, { subjectKind: 'user', user: this._selectedUser, docType: this._selectedDocType });
    } else {
      clearSelection(SURFACE_ID);
    }
  }

  /** Clears the current selection, resets the view, and forgets the stored selection. */
  #onClearSelection(): void {
    this.#loadAbortController?.abort();
    this._selectedRole = null;
    this._selectedUser = null;
    this._activeSubject = null;
    this._selectedDocType = null;
    this._treeNodes = [];
    this._error = null;
    // A stale strip must not outlive the subject it described; this also discards a load in flight.
    this.#startNodes.clear();
    clearSelection(SURFACE_ID);
  }

  // ── Data loading ────────────────────────────────────────────────────────

  /**
   * Starts loading the subject's start nodes into the loader the strip and the blocked dialog read.
   * Fire and forget: the grid does not depend on it, and the loader reports its own failure.
   * @param signal Aborts when the selection changes.
   * @param background True for a live refresh: keep the current strip until the new one arrives.
   */
  #loadStartNodes(signal: AbortSignal, background = false): void {
    const subject = this.#subject;
    if (subject) void this.#startNodes.load(subject, signal, background);
  }

  /** Loads the document-type list and the user-group display names used by the reasoning dialog. */
  async #loadMeta(): Promise<void> {
    try {
      const [docTypes, roles] = await Promise.all([getDocTypes(), getRoles()]);
      this._docTypes = docTypes;
      for (const r of roles) {
        this.#roleNames.set(r.alias, r.name);
      }
    } catch (err) {
      this._error = describeError(err);
    }
  }

  /** Returns the audited subject as a discriminated object for the API helpers. */
  get #subject(): { userKey: string } | { roleAlias: string } | null {
    if (this._activeSubject === 'role' && this._selectedRole) return { roleAlias: this._selectedRole.alias };
    if (this._activeSubject === 'user' && this._selectedUser) return { userKey: this._selectedUser.unique };
    return null;
  }

  /** Returns the role display name (used by the reasoning dialog). */
  #roleName = (alias: string): string => this.#roleNames.get(alias) ?? alias;

  /**
   * Builds the tree from scratch for the current subject and loads the audit rows for the root
   * level. Used for the first load and whenever there is no tree to reload into.
   */
  async #loadTree(): Promise<void> {
    const subject = this.#subject;
    if (!subject) return;

    this.#loadAbortController?.abort();
    const controller = new AbortController();
    this.#loadAbortController = controller;
    this.#loadStartNodes(controller.signal);

    this._loading = true;
    this._error = null;
    this._treeNodes = [];

    try {
      // Tree structure only — entries come per node via audit-for-node
      const nodes = await getTreeRoot('$everyone', controller.signal);
      if (controller.signal.aborted) return;

      this._treeNodes = nodes.map((n) => ({
        key: n.key,
        name: n.name,
        icon: n.icon,
        hasChildren: n.hasChildren,
        expanded: false,
        loading: false,
        auditResults: null,
        startNodeAccess: null,
      }));

      await this.#loadAuditBatch(this._treeNodes, controller.signal);
    } catch (err) {
      if (controller.signal.aborted) return;
      this._error = describeError(err);
    } finally {
      if (!controller.signal.aborted) this._loading = false;
    }
  }

  /**
   * Reloads audit results for all loaded nodes without rebuilding the tree. Preserves expanded
   * state and children.
   *
   * Two modes, because they answer different questions. A subject change (`background` false)
   * blanks the grid and shows the loader: the rows on screen describe somebody else, so leaving
   * them up would be wrong. A live or manual refresh (`background` true) is the same subject asked
   * again, so the current values stay on screen, the loader stays away, and each row swaps in place
   * only when its new answer has arrived. That keeps the reader's place on the page instead of
   * flashing the whole grid for a refresh they never asked for.
   * @param background True to refresh in place without any loading state.
   * @returns A promise that resolves when done. In background mode it rejects if the refresh did
   * not complete, so the refresh control does not claim the data was updated.
   */
  async #reloadAudit(background = false): Promise<void> {
    if (!this.#subject || this._treeNodes.length === 0) return;

    this.#loadAbortController?.abort();
    const controller = new AbortController();
    this.#loadAbortController = controller;
    // Reloaded in the same pass, so a live event or a subject change refreshes the strip too. The
    // strip reports its own failure; it does not count towards whether the grid refreshed.
    this.#loadStartNodes(controller.signal, background);

    let complete = true;
    if (!background) {
      this._loading = true;
      this._error = null;
      this.#clearAuditRecursive(this._treeNodes);
      this._treeNodes = [...this._treeNodes];
    }

    try {
      complete = (await this.#loadAuditBatch(this._treeNodes, controller.signal)) && complete;
      if (controller.signal.aborted) return;
      complete = (await this.#reloadExpandedChildren(this._treeNodes, controller.signal)) && complete;
    } catch (err) {
      if (controller.signal.aborted) return;
      this._error = describeError(err);
      if (background) throw err;
    } finally {
      // Cleared by whichever load finishes un-superseded, background included. A background
      // refresh aborts a subject-change load that was still showing the loader, and that load's
      // own `finally` then skips clearing it, so leaving this to foreground loads would strand the
      // grid behind the loader for good.
      if (!controller.signal.aborted) this._loading = false;
    }

    if (background && !complete && !controller.signal.aborted) {
      throw new Error('Refreshing the document type audit failed for one or more rows.');
    }
  }

  /**
   * Blanks the audit rows of every loaded node so a subject change never shows the previous
   * subject's values while the new ones load.
   * @param nodes The nodes to clear, recursing into their loaded children.
   */
  #clearAuditRecursive(nodes: AuditTreeNode[]): void {
    for (const node of nodes) {
      node.auditResults = null;
      node.startNodeAccess = null;
      if (node.children) this.#clearAuditRecursive(node.children);
    }
  }

  /**
   * Reloads the audit rows of every expanded node's children, depth first.
   * @param nodes The nodes to walk.
   * @param signal Aborts the walk when the load it belongs to is superseded.
   * @returns True if every row loaded.
   */
  async #reloadExpandedChildren(nodes: AuditTreeNode[], signal: AbortSignal): Promise<boolean> {
    let ok = true;
    for (const node of nodes) {
      if (node.children && node.expanded) {
        ok = (await this.#loadAuditBatch(node.children, signal)) && ok;
        if (signal.aborted) return ok;
        ok = (await this.#reloadExpandedChildren(node.children, signal)) && ok;
        if (signal.aborted) return ok;
      }
    }
    return ok;
  }

  /**
   * Batched audit loading — caps simultaneous in-flight requests to avoid overwhelming the server.
   * @param nodes The nodes to load audit rows for.
   * @param signal Aborts the loading when the load it belongs to is superseded.
   * @returns True if every node loaded.
   */
  async #loadAuditBatch(nodes: AuditTreeNode[], signal: AbortSignal): Promise<boolean> {
    const batchSize = 8;
    let ok = true;
    for (let i = 0; i < nodes.length; i += batchSize) {
      if (signal.aborted) return ok;
      const batch = nodes.slice(i, i + batchSize);
      const results = await Promise.all(batch.map((n) => this.#loadAuditForNode(n, signal)));
      ok = results.every(Boolean) && ok;
    }
    return ok;
  }

  /**
   * Loads one node's audit rows and swaps them in when they arrive.
   *
   * Written through the key-based `#updateNode` rather than onto the node object it was handed:
   * expanding or collapsing a node while a refresh is running replaces that node's object, and a
   * result written onto the old one would be lost, leaving the row showing the previous answer.
   * @param node The node to load for.
   * @param signal Aborts the request when the load it belongs to is superseded.
   * @returns False if the request failed; true otherwise (including when superseded).
   */
  async #loadAuditForNode(node: AuditTreeNode, signal?: AbortSignal): Promise<boolean> {
    const subject = this.#subject;
    if (!subject) return true;
    try {
      const result = await getDocTypeAuditForNode(subject, node.key, signal);
      if (signal?.aborted) return true;

      const map = new Map<string, DocTypeAuditForNodeRow>();
      for (const row of result.results) {
        map.set(row.contentTypeKey, row);
      }
      this.#updateNode(node.key, { auditResults: map, startNodeAccess: result.startNodeAccess });
      return true;
    } catch {
      // Non-fatal: a first load leaves auditResults null (shows the loading indicator); a
      // background refresh leaves the previous rows in place. Reported so a refresh can say so.
      return false;
    }
  }

  /**
   * Expands or collapses a node, fetching its children and their audit rows the first time.
   * @param node The node whose toggle was clicked.
   */
  async #toggleExpand(node: AuditTreeNode): Promise<void> {
    if (node.expanded) {
      this.#updateNode(node.key, { expanded: false });
      return;
    }
    if (node.children) {
      this.#updateNode(node.key, { expanded: true });
      return;
    }
    this.#updateNode(node.key, { loading: true });
    try {
      const children = await getTreeChildren(node.key, '$everyone');
      const childNodes: AuditTreeNode[] = children.map((c) => ({
        key: c.key,
        name: c.name,
        icon: c.icon,
        hasChildren: c.hasChildren,
        expanded: false,
        loading: false,
        auditResults: null,
        startNodeAccess: null,
      }));
      this.#updateNode(node.key, { expanded: true, loading: false, children: childNodes });
      await this.#loadAuditBatch(childNodes, this.#loadAbortController?.signal ?? new AbortController().signal);
    } catch (err) {
      this.#updateNode(node.key, { loading: false });
      this.#notificationContext?.peek('danger', { data: { message: describeError(err) } });
    }
  }

  /**
   * Immutably updates the node with the given key. Reassigns `_treeNodes` so Lit picks up the
   * change. Delegates the recursive walk to the shared `updateNode` helper.
   * @param key The key of the node to change.
   * @param changes The fields to merge into it.
   */
  #updateNode(key: string, changes: Partial<AuditTreeNode>): void {
    this._treeNodes = updateNode(this._treeNodes, key, changes);
  }

  // ── Subject pickers ──────────────────────────────────────────────────────

  /** Lets the user pick a user group as the subject, then loads (or reloads) the grid for it. */
  async #openRolePicker(): Promise<void> {
    if (!this.#modalManager) return;
    const modal = this.#modalManager.open(this, UAP_ROLE_PICKER_MODAL, {
      data: { ...(this._selectedRole ? { currentRole: this._selectedRole.alias } : {}) },
    });
    const result = await modal.onSubmit().catch(() => undefined);
    if (!result) return;

    const hadTree = this._treeNodes.length > 0 && this._activeSubject === 'role';
    this._selectedRole = result.role;
    this._selectedUser = null;
    this._activeSubject = 'role';
    this.#persistSelection();
    if (hadTree) void this.#reloadAudit();
    else void this.#loadTree();
  }

  /** Lets the user pick a user as the subject, then loads (or reloads) the grid for them. */
  async #openUserPicker(): Promise<void> {
    if (!this.#modalManager) return;
    const modal = this.#modalManager.open(this, UAP_USER_PICKER_MODAL, {
      data: { ...(this._selectedUser ? { currentUser: this._selectedUser.unique } : {}) },
    });
    const result = await modal.onSubmit().catch(() => undefined);
    if (!result) return;

    const hadTree = this._treeNodes.length > 0 && this._activeSubject === 'user';
    this._selectedUser = result.user;
    this._selectedRole = null;
    this._activeSubject = 'user';
    this.#persistSelection();
    if (hadTree) void this.#reloadAudit();
    else void this.#loadTree();
  }

  // ── Reasoning dialog ─────────────────────────────────────────────────────

  /**
   * Opens the reasoning dialog for a (node, content-type) pair. Fetches the inheritance path
   * + doc-type entries along it, filters to roles relevant for the current subject, and shapes
   * the result for `<uap-reasoning-dialog>`.
   * @param node The node whose cell was clicked.
   * @param contentTypeKey The document type whose cell was clicked.
   */
  async #openReasoning(node: AuditTreeNode, contentTypeKey: string): Promise<void> {
    this._reasoningNode = node;
    this._reasoningContentTypeKey = contentTypeKey;
    this._dialogPath = [];
    this._dialogEntriesByNode = new Map();
    this._dialogLoading = true;
    this._dialogShowStars = false;

    void this.updateComplete.then(() => this._reasoningDialog.open());

    try {
      const result = await getDocTypePathEntries(node.key, contentTypeKey);

      this._dialogPath = result.path;
      const targetKey = node.key;

      // Determine which roles are relevant for the current subject — same logic as the Access Viewer.
      let relevantRoles: Set<string>;
      if (this._activeSubject === 'role') {
        relevantRoles = new Set([this._selectedRole!.alias]);
      } else {
        relevantRoles = new Set(['$everyone']);
        const row = node.auditResults?.get(contentTypeKey);
        if (row) {
          for (const step of row.reasoning) {
            relevantRoles.add(step.contributingRole);
          }
          // Include roles suppressed by a priority override so they still appear in the chain.
          for (const step of row.suppressedReasoning ?? []) {
            relevantRoles.add(step.contributingRole);
          }
        }
      }

      // Group entries by nodeKey → role, applying the same scope-filtering rule used by the
      // node-level reasoning dialog: ancestors contribute via ThisNodeAndDescendants /
      // DescendantsOnly; the target contributes via ThisNodeOnly / ThisNodeAndDescendants.
      const byNode = new Map<string, Map<string, PermissionEntry[]>>();
      for (const entry of result.entries) {
        if (!relevantRoles.has(entry.roleAlias)) continue;
        const isTarget = entry.nodeKey === targetKey;
        if (isTarget && entry.scope === 'DescendantsOnly') continue;
        if (!isTarget && entry.scope === 'ThisNodeOnly') continue;

        const roleMap = byNode.get(entry.nodeKey) ?? new Map<string, PermissionEntry[]>();
        const list = roleMap.get(entry.roleAlias) ?? [];
        list.push({
          id: entry.id,
          nodeKey: entry.nodeKey,
          roleAlias: entry.roleAlias,
          verb: entry.verb,
          state: entry.state,
          scope: entry.scope,
          isPriorityOverride: entry.isPriorityOverride,
        });
        roleMap.set(entry.roleAlias, list);
        byNode.set(entry.nodeKey, roleMap);
      }

      const display = new Map<string, ReasoningRoleEntries[]>();
      for (const [nodeKey, roleMap] of byNode) {
        const rows: ReasoningRoleEntries[] = [];
        for (const [role, entries] of roleMap) {
          rows.push({ role, entries });
        }
        display.set(nodeKey, rows);
      }
      this._dialogEntriesByNode = display;

      // Star calculation — same approach as the Access Viewer.
      let showStars = false;
      for (const [, roleMap] of byNode) {
        if (roleMap.size < 2) continue;
        let allow = false;
        let deny = false;
        for (const [, entries] of roleMap) {
          const a = entries.some((e) => e.state === 'Allow');
          const d = entries.some((e) => e.state === 'Deny');
          if (a) allow = true;
          if (d) deny = true;
        }
        if (allow && deny) { showStars = true; break; }
      }
      this._dialogShowStars = showStars;
    } catch {
      // Non-fatal: dialog shows the loading-cleared empty state
    } finally {
      this._dialogLoading = false;
    }
  }

  /** Resets the reasoning dialog's state when it closes, so it never opens showing the previous cell's chain. */
  #onReasoningClose = (): void => {
    this._reasoningNode = null;
    this._reasoningContentTypeKey = null;
    this._dialogPath = [];
    this._dialogEntriesByNode = new Map();
    this._dialogShowStars = false;
  };

  // ── Selection panel ──────────────────────────────────────────────────────

  /** The selector options for the selection panel: user group or user (mutually exclusive), then the document type. */
  get #selectionGroups(): UapSelectorGroup[] {
    return [
      {
        options: [
          { id: 'group', label: this.#localize.term('uap_chooseRole'), icon: 'icon-users', ...(this._activeSubject === 'role' && this._selectedRole ? { selectedName: this._selectedRole.name } : {}) },
          { id: 'user', label: this.#localize.term('uap_chooseUser'), icon: 'icon-user', ...(this._activeSubject === 'user' && this._selectedUser ? { selectedName: this._selectedUser.name } : {}) },
        ],
      },
      {
        options: [
          { id: 'docType', label: this.#localize.term('uap_chooseDocType'), icon: this._selectedDocType?.icon ?? 'icon-document', ...(this._selectedDocType ? { selectedName: this._selectedDocType.name } : {}) },
        ],
      },
    ];
  }

  /**
   * Routes a click on one of the selection panel's controls to its picker.
   * @param id The id of the selector option that was clicked.
   */
  #onSelectorClick(id: string): void {
    if (id === 'group') void this.#openRolePicker();
    else if (id === 'user') void this.#openUserPicker();
    else if (id === 'docType') void this.#openDocTypePicker();
  }

  // ── Rendering ────────────────────────────────────────────────────────────

  /**
   * Renders a level of the tree and, for expanded nodes, everything beneath it.
   *
   * Recursive and private, so the return type is annotated explicitly (CLAUDE.md #4).
   * @param nodes The sibling nodes to render.
   * @param depth The nesting depth, used for indentation.
   * @returns One row per visible node, parents before children.
   */
  #renderRows(nodes: AuditTreeNode[], depth: number): TemplateResult[] {
    return nodes.flatMap((node) => [
      this.#renderRow(node, depth),
      ...(node.expanded && node.children ? this.#renderRows(node.children, depth + 1) : []),
    ]);
  }

  /**
   * Renders one node's row: its expander, icon and name, then one audit cell per verb.
   * @param node The node to render.
   * @param depth The nesting depth, used for indentation.
   * @returns The table row.
   */
  #renderRow(node: AuditTreeNode, depth: number): TemplateResult {
    return html`
      <tr>
        <td class="node-cell">
          <div class="node-inner" style="--depth: ${depth}">
            ${node.hasChildren || node.children
              ? html`<uui-button compact look="default"
                  label=${node.expanded ? this.#localize.term('uap_collapse') : this.#localize.term('uap_expand')}
                  @click=${() => void this.#toggleExpand(node)}>
                  ${node.loading ? html`<uui-loader-circle></uui-loader-circle>` : node.expanded ? '▾' : '▸'}
                </uui-button>`
              : html`<uui-button compact look="default" class="expand-spacer" disabled aria-hidden="true" label="">▸</uui-button>`}
            <umb-icon name=${node.icon ?? 'icon-document'}></umb-icon>
            <span class="node-name ${node.startNodeAccess === 'NotVisible' ? 'muted' : ''}">${node.name}</span>
            <uap-start-node-badge .badge=${rowBadge(node.key, node.startNodeAccess, this.#startNodes.data)}></uap-start-node-badge>
          </div>
        </td>
        ${VERBS.map((v) => this.#renderCell(node, v.verb))}
      </tr>
    `;
  }

  /**
   * Renders one cell for the (node, verb) pair given the currently selected doc-type. v1 has
   * only one verb so `verb` is unused for the lookup but still flows through for future-proofing
   * when more of-type verbs land.
   * @param node The node the cell belongs to.
   * @param _verb The verb the cell is for; unused while there is only one.
   * @returns The table cell.
   */
  #renderCell(node: AuditTreeNode, _verb: string): TemplateResult {
    const ctKey = this._selectedDocType?.key;
    if (!ctKey) return html`<td class="perm-td"></td>`;

    if (!node.auditResults) {
      return html`
        <td class="perm-td">
          <uap-perm-block loading></uap-perm-block>
        </td>
      `;
    }

    if (isBlocked(node.startNodeAccess)) {
      return html`
        <td class="perm-td" @click=${() => void this.#openReasoning(node, ctKey)}>
          <uap-perm-block blocked blocked-title=${this.#localize.term('uap_startNodes_blockedCellTitle')}></uap-perm-block>
        </td>
      `;
    }

    const row = node.auditResults.get(ctKey);
    // Genuine fallback only: every non-element doc type should have a row, so a missing row is
    // an unexpected edge case (e.g. a stale doc-type list) — keep the striped N/A for it.
    if (!row) {
      return html`<td class="perm-td"><uap-perm-block na></uap-perm-block></td>`;
    }

    const cls: 'allow' | 'deny' = row.isAllowed ? 'allow' : 'deny';
    const wasOverride = row.wasPriorityOverrideActive === true;
    const info: CellInfo = { split: false, nodeClass: cls, descClass: cls, nodeOverride: wasOverride, descOverride: wasOverride };
    // When the doc type isn't currently an insert option on this node we still show its real
    // allow/deny (dimmed + dashed) and keep it clickable — the resolution is informative even
    // though Umbraco wouldn't currently offer it here.
    const outside = !row.isInAllowedChildren;
    const title = outside
      ? this.#localize.term('uap_notAnInsertOption')
      : this.#localize.term('uap_clickForReasoning', row.isAllowed ? this.#localize.term('uap_allow') : this.#localize.term('uap_deny'));
    return html`
      <td class="perm-td"
        title=${title}
        @click=${() => void this.#openReasoning(node, ctKey)}>
        <uap-perm-block
          .info=${info}
          ?outside-allowed=${outside}
          priority-override-title=${this.#localize.term('uap_priorityOverrideWonTitle')}></uap-perm-block>
      </td>
    `;
  }

  /**
   * The start-node access of the node the dialog is open for, read from the live tree like
   * {@link #reasoningRow}, so a refresh while the dialog is open shows the new verdict.
   * @returns The node's access; `Accessible` when no dialog is open or the node is not loaded.
   */
  #reasoningAccess(): StartNodeAccess {
    if (!this._reasoningNode) return 'Accessible';
    return findNode(this._treeNodes, this._reasoningNode.key)?.startNodeAccess ?? 'Accessible';
  }

  /**
   * The audit row behind the cell the reasoning dialog was opened from, read from the tree as it
   * is now rather than from the node object captured when the dialog opened. A refresh replaces
   * rows in place, so the captured node would go on showing the answer from before it.
   * @returns The row, or `null` when no dialog is open or its node is no longer loaded.
   */
  #reasoningRow(): DocTypeAuditForNodeRow | null {
    if (!this._reasoningNode || !this._reasoningContentTypeKey) return null;
    const node = findNode(this._treeNodes, this._reasoningNode.key);
    return node?.auditResults?.get(this._reasoningContentTypeKey) ?? null;
  }

  /**
   * The effective permission shown in the reasoning dialog banner.
   * @returns The banner's data, or `null` when no dialog is open or its row is not loaded.
   */
  #currentEffective() {
    const row = this.#reasoningRow();
    if (!row) {
      // A blocked cell can be clicked without a row (a stale doc-type list); the dialog needs a
      // permission to draw its blocked banner and note.
      return isBlocked(this.#reasoningAccess())
        ? blockedPlaceholderPermission('Umb.Document.CreateOfType')
        : null;
    }
    return {
      verb: 'Umb.Document.CreateOfType',
      isAllowed: row.isAllowed,
      isExplicit: row.isExplicit,
      reasoning: row.reasoning,
      wasPriorityOverrideActive: row.wasPriorityOverrideActive,
      suppressedReasoning: row.suppressedReasoning,
    };
  }

  /** True when the reasoning dialog's doc type isn't an insert option on the target node. */
  #currentOutsideAllowed(): boolean {
    const row = this.#reasoningRow();
    return row ? !row.isInAllowedChildren : false;
  }

  /** The audited subject's display name, shown in the reasoning dialog banner. */
  #currentSubjectName(): string {
    if (this._activeSubject === 'role') return this._selectedRole?.name ?? '';
    if (this._activeSubject === 'user') return this._selectedUser?.name ?? '';
    return '';
  }

  /**
   * Verb label shown in the reasoning dialog banner. v1 always returns "Insert" because there's
   * only one of-type verb; when future verbs land this should return the verb the user clicked.
   */
  #currentVerbLabel(): string {
    return this.#localize.term('uap_docTypePermissions_verbInsert');
  }

  /**
   * Opens Umbraco's built-in document-type tree picker, excluding element types and folders.
   * The picked GUID is mapped back to a `DocTypeListItem` (for its name/icon) via the already
   * loaded `_docTypes` list. The audit table re-renders off `_selectedDocType` — no tree reload
   * is needed here since the columns are doc-type-driven, not subject-driven.
   */
  async #openDocTypePicker(): Promise<void> {
    if (!this.#modalManager) return;
    const modal = this.#modalManager.open(this, UMB_DOCUMENT_TYPE_PICKER_MODAL, {
      data: {
        hideTreeRoot: true,
        pickableFilter: (item) => !item.isFolder && item.isElement === false,
      },
      value: { selection: this._selectedDocType ? [this._selectedDocType.key] : [] },
    });
    const value = await modal.onSubmit().catch(() => undefined);
    if (!value) return;

    const key = value.selection?.[0];
    this._selectedDocType = key
      ? (this._docTypes.find((d) => d.key.toLowerCase() === key.toLowerCase()) ?? null)
      : null;
    this.#persistSelection();
  }

  override render(): TemplateResult {
    return html`
      <umb-body-layout headline=${this.#localize.term('uap_docTypePermissions_auditTitle')}>
      <uap-page-intro
        surface="uap-doc-type-create-audit"
        headline=${this.#localize.term('uap_docTypePermissions_auditTitle')}>
      </uap-page-intro>

      <uap-selection-panel
        .groups=${this.#selectionGroups}
        promptText=${this.#localize.term('uap_docTypePermissions_pickToStart')}
        ctaIcon="icon-diploma"
        orLabel=${this.#localize.term('uap_subjectOr')}
        ?clearable=${true}
        clearLabel=${this.#localize.term('uap_clearSelection')}
        @uap-selector-click=${(e: CustomEvent<{ id: string }>) => this.#onSelectorClick(e.detail.id)}
        @uap-selection-clear=${() => this.#onClearSelection()}>

        <uap-live-refresh
          slot="actions"
          .phase=${this._refreshPhase}
          @uap-live-refresh=${() => void this.#liveEvents.refresh()}>
        </uap-live-refresh>

        ${this._error ? html`<p class="error-msg">⚠ ${this._error}</p>` : nothing}
        ${this._activeSubject
          ? html`<uap-start-node-strip
              .data=${this.#startNodes.data}
              ?loading=${this.#startNodes.loading}
              ?error=${this.#startNodes.error}
              subject-kind=${this._activeSubject}></uap-start-node-strip>`
          : nothing}
        ${this._loading ? html`<div class="loading"><uui-loader></uui-loader></div>` : nothing}

        ${!this._loading && this._treeNodes.length > 0
          ? html`
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th class="node-header">${this.#localize.term('uap_contentNodeHeader')}</th>
                      ${VERBS.map((v) =>
                        html`<th class="verb-header" title=${v.verb}>${this.#localize.term(v.labelKey)}</th>`,
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    ${this.#renderRows(this._treeNodes, 0)}
                  </tbody>
                </table>
              </div>
            `
          : nothing}
      </uap-selection-panel>
      </umb-body-layout>

      <uap-reasoning-dialog
        .path=${this._dialogPath}
        .entriesByNode=${this._dialogEntriesByNode}
        .showStars=${this._dialogShowStars}
        .effectivePerm=${this.#currentEffective()}
        .subjectName=${this.#currentSubjectName()}
        .verbLabel=${this.#currentVerbLabel()}
        .nodeName=${this._reasoningNode?.name ?? ''}
        .loading=${this._dialogLoading}
        .defaultState=${'allow'}
        .startNodeAccess=${this.#reasoningAccess()}
        .startNodes=${this.#startNodes.data}
        .outsideAllowed=${this.#currentOutsideAllowed()}
        .roleNameLookup=${this.#roleName}
        @uap-reasoning-close=${this.#onReasoningClose}>
      </uap-reasoning-dialog>
    `;
  }

  static override styles = css`
    :host { display: block; height: 100%; }

    .loading { display: flex; justify-content: center; padding: 32px; }
    .error-msg { padding: 12px 18px; color: var(--uui-color-danger, #b91c1c); }

    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    thead { position: sticky; top: 0; z-index: 2; }
    th {
      padding: 6px 4px;
      text-align: center;
      border-bottom: 1px solid var(--uui-color-border, #ddd);
      font-weight: 600;
      line-height: 1.3;
      background: var(--uui-color-surface, #fff);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      color: var(--uui-color-text-alt, #666);
    }
    th.node-header {
      width: 40%;
      text-align: left;
      padding-left: 8px;
      position: sticky;
      left: 0;
      z-index: 3;
      color: var(--uui-color-text, #333);
    }

    td { border-bottom: 1px solid var(--uui-color-border, #f0f0f0); }
    tr:hover td { background-color: var(--uui-color-surface-emphasis, #fafafa); }

    td.node-cell {
      padding: 0;
      position: sticky;
      left: 0;
      background: inherit;
      vertical-align: middle;
    }
    .node-inner {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 0 8px 0 calc(var(--depth, 0) * 18px + 8px);
      height: 32px;
      white-space: nowrap;
      overflow: hidden;
    }
    /* Invisible clone of the expand toggle; reserves equal width so leaf icons stay aligned. */
    .expand-spacer { visibility: hidden; }
    .node-name { overflow: hidden; text-overflow: ellipsis; }
    .node-name.muted { color: var(--uui-color-text-alt, #888); }

    .perm-td { padding: 3px; text-align: center; vertical-align: middle; }
  `;
}

declare global {
  interface HTMLElementTagNameMap {
    'uap-doc-type-create-audit-root': UapDocTypeCreateAuditRootElement;
  }
}

export default UapDocTypeCreateAuditRootElement;
