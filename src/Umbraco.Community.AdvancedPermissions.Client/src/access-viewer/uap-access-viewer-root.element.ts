import { html, css, nothing, customElement, state, query } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UmbLocalizationController } from '@umbraco-cms/backoffice/localization-api';
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification';
import { UMB_MODAL_MANAGER_CONTEXT } from '@umbraco-cms/backoffice/modal';
import type {
  VerbInfo,
  RoleInfo,
  UserItem,
  EffectivePermission,
  PathNode,
  PermissionEntry,
  StartNodeAccess,
  StartNodeSubjectState,
} from '../models/permission.models.js';
import { getVerbs, getRoles, getTreeRoot, getTreeChildren, getEffectiveForUser, getEffectiveForRole, getPermissionsForPath, getStartNodes } from '../api/advanced-permissions.api.js';
import { blockedPlaceholderPermission, isBlocked, rowBadge } from '../start-nodes/start-node-display.js';
import { StartNodesLoader } from '../start-nodes/start-nodes-loader.js';
import { blueprintAccessNote, lacksBlueprintAccess } from '../start-nodes/blueprint-access.js';
import type { BlueprintAccessNote } from '../start-nodes/blueprint-access.js';

import { UAP_ROLE_PICKER_MODAL } from './role-picker-modal.token.js';
import { UAP_USER_PICKER_MODAL } from './user-picker-modal.token.js';
import type { CellInfo } from '../utils/cell-info.js';
import { updateNode } from '../utils/tree-ops.js';
import { loadSelection, saveSelection, clearSelection } from '../utils/selection-store.js';
import { clearEffectivePermissionCache } from '../conditions/document-user-permission.condition.js';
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
import type { UapReasoningDialogElement } from '../shared/components/uap-reasoning-dialog.element.js';

/** Client-side tree node with effective permissions for all verbs. */
interface ViewerTreeNode {
  key: string;
  name: string;
  icon: string | null;
  hasChildren: boolean;
  expanded: boolean;
  loading: boolean;
  /** Map of verb → resolved effective permission (null = not yet loaded). */
  effectivePerms: Map<string, EffectivePermission> | null;
  /** Whether the subject can reach the node through its start nodes (null = not yet loaded). */
  startNodeAccess: StartNodeAccess | null;
  /** The subject's Document Blueprint access, as reported with the node's answer (null = unknown). */
  documentBlueprintAccess: StartNodeSubjectState | null;
  children?: ViewerTreeNode[];
}

/** Stable identifier used to key this surface's remembered selection (issue #46). */
const SURFACE_ID = 'access-viewer';

/**
 * Access Viewer workspace element.
 * Shows fully resolved (effective) permissions for a user or role at each content node,
 * including reasoning that traces inherited permissions back to their source.
 */
@customElement('uap-access-viewer-root')
export class UapAccessViewerRootElement extends UmbLitElement {
  #localize = new UmbLocalizationController(this);

  // ── Metadata ────────────────────────────────────────────────────────────
  /** The permission verbs, one per grid column; empty until the metadata request lands. */
  @state() private _verbs: VerbInfo[] = [];
  /** Maps role alias → display name for showing friendly role names in the dialog. */
  #roleNames = new Map<string, string>();

  // ── Subject selection ────────────────────────────────────────────────────
  /** The user group being inspected, when the subject is a group. */
  @state() private _selectedRole: RoleInfo | null = null;
  /** The user being inspected, when the subject is a user. */
  @state() private _selectedUser: UserItem | null = null;
  /** Which subject was most recently picked; determines the tree view mode. */
  @state() private _activeSubject: 'role' | 'user' | null = null;

  // ── Tree ─────────────────────────────────────────────────────────────────
  /** The loaded tree, with each node's effective permissions; rows swap their data in place on a refresh. */
  @state() private _treeNodes: ViewerTreeNode[] = [];
  /** True only for a first load or a selection change, which hides the grid behind the loader. A live refresh never sets it. */
  @state() private _loading = false;
  /** The last load failure, shown above the grid. */
  @state() private _error: string | null = null;

  // ── Reasoning dialog ─────────────────────────────────────────────────────
  /** The node whose cell opened the reasoning dialog. */
  @state() private _reasoningNode: ViewerTreeNode | null = null;
  /** The verb whose cell opened the reasoning dialog. */
  @state() private _reasoningVerb: string | null = null;
  /** The ancestor chain, root first, that the dialog walks through. */
  @state() private _dialogPath: PathNode[] = [];
  /** nodeKey → array of {roleAlias, entries for the verb} for roles that have entries at that node. */
  @state() private _dialogEntriesByNode: Map<string, Array<{ role: string; entries: PermissionEntry[] }>> = new Map();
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

    // A viewer holds nothing of the user's, so it never asks and never flags — it just becomes
    // correct again. The keys are ignored deliberately: a permission written on an ancestor moves
    // what every descendant on screen resolves to, so there is no subset worth refetching.
    // Sources: Listens for content-node permission writes and for the changes that move a content node's
    // effective permissions without touching the store: user or user group edits, group deletion
    // (which also wipes the group's entries) and content moves or deletes. It reads nothing from the
    // library or document-type stores, so those sources are left out.
    this.#liveEvents = new UapSecurityEventsController(
      this,
      async () => {
        if (!this._activeSubject) return;
        // The client-side effective-permission cache would otherwise hand the refetch back the
        // value it already had.
        clearEffectivePermissionCache();
        // Background: the grid stays on screen and each row swaps in place as its answer arrives.
        await this.#reloadEffective(true);
      },
      (phase) => { this._refreshPhase = phase; },
      [
        UAP_EVENT_SOURCES.nodePermissions,
        UAP_EVENT_SOURCES.access,
      ],
    );
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#loadMeta();
    this.#restoreSelection();
  }

  /** Restores the last-used subject (user group or user) from per-user storage and loads its tree. */
  #restoreSelection(): void {
    const stored = loadSelection(SURFACE_ID);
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

  /** Persists the current subject selection to per-user storage. */
  #persistSelection(): void {
    if (this._activeSubject === 'role' && this._selectedRole) {
      saveSelection(SURFACE_ID, { subjectKind: 'role', role: this._selectedRole });
    } else if (this._activeSubject === 'user' && this._selectedUser) {
      saveSelection(SURFACE_ID, { subjectKind: 'user', user: this._selectedUser });
    }
  }

  /** Clears the current selection, resets the view, and forgets the stored selection. */
  #onClearSelection(): void {
    this.#loadAbortController?.abort();
    this._selectedRole = null;
    this._selectedUser = null;
    this._activeSubject = null;
    this._treeNodes = [];
    this._error = null;
    // A stale strip must not outlive the subject it described; this also discards a load in flight.
    this.#startNodes.clear();
    clearSelection(SURFACE_ID);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#loadAbortController?.abort();
  }

  // ── Data loading ─────────────────────────────────────────────────────────

  /** Loads the verb list (grid columns) and the user-group display names used by the reasoning dialog. */
  async #loadMeta(): Promise<void> {
    try {
      const [verbs, roles] = await Promise.all([getVerbs(), getRoles()]);
      this._verbs = verbs;
      for (const r of roles) {
        this.#roleNames.set(r.alias, r.name);
      }
    } catch (err) {
      this._error = String(err);
    }
  }

  /** Returns the display name for a role alias, falling back to the alias itself. */
  #roleName(alias: string): string {
    return this.#roleNames.get(alias) ?? alias;
  }

  /** The key of the current subject (group alias or user key), or an empty string when nothing is selected. */
  get #subject(): string {
    if (this._activeSubject === 'role') return this._selectedRole?.alias ?? '';
    if (this._activeSubject === 'user') return this._selectedUser?.unique ?? '';
    return '';
  }

  /**
   * Builds the tree from scratch for the current subject and loads effective permissions for the
   * root level. Used for the first load and whenever there is no tree to reload into.
   */
  async #loadTree(): Promise<void> {
    if (!this.#subject) return;

    // Cancel any in-flight load from a previous selection
    this.#loadAbortController?.abort();
    const controller = new AbortController();
    this.#loadAbortController = controller;
    this.#loadStartNodes(controller.signal);

    this._loading = true;
    this._error = null;
    this._treeNodes = [];

    try {
      // Use security editor tree endpoint to get root nodes (entries not needed, just structure)
      const nodes = await getTreeRoot('$everyone', controller.signal);
      if (controller.signal.aborted) return;

      this._treeNodes = nodes.map((n) => ({
        key: n.key,
        name: n.name,
        icon: n.icon,
        hasChildren: n.hasChildren,
        expanded: false,
        loading: false,
        effectivePerms: null,
        startNodeAccess: null,
        documentBlueprintAccess: null,
      }));
      // Load effective permissions for root nodes in batches to avoid request flooding
      await this.#loadEffectiveBatch(this._treeNodes, controller.signal);
    } catch (err) {
      if (controller.signal.aborted) return;
      this._error = String(err);
    } finally {
      if (!controller.signal.aborted) this._loading = false;
    }
  }

  /**
   * Starts loading the subject's start nodes into the loader the strip and the blocked dialog read.
   * Fire and forget: the grid does not depend on it, and the loader reports its own failure.
   * @param signal Aborts when the selection changes.
   * @param background True for a live refresh: keep the current strip until the new one arrives.
   */
  #loadStartNodes(signal: AbortSignal, background = false): void {
    const subject = this._activeSubject === 'role'
      ? (this._selectedRole ? { roleAlias: this._selectedRole.alias } : null)
      : (this._selectedUser ? { userKey: this._selectedUser.unique } : null);
    if (subject) void this.#startNodes.load(subject, signal, background);
  }

  /**
   * Reloads effective permissions for all loaded nodes without rebuilding the tree.
   * Preserves expanded state and children.
   *
   * Two modes, because they answer different questions. A selection change (`background` false)
   * blanks the grid and shows the loader: the rows on screen describe somebody else, so leaving
   * them up would be wrong. A live or manual refresh (`background` true) is the same subject
   * asked again, so the current values stay on screen, the loader stays away, and each row swaps
   * in place only when its new answer has arrived. That keeps the reader's place on the page
   * instead of flashing the whole grid for a refresh they never asked for.
   * @param background True to refresh in place without any loading state.
   * @returns A promise that resolves when done. In background mode it rejects if the refresh did
   * not complete, so the refresh control does not claim the data was updated.
   */
  async #reloadEffective(background = false): Promise<void> {
    if (!this.#subject || this._treeNodes.length === 0) return;

    // Cancel any in-flight load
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

      // Clear effective permissions on all loaded nodes
      this.#clearEffectiveRecursive(this._treeNodes);
      this._treeNodes = [...this._treeNodes]; // trigger re-render to show loading state
    }

    try {
      // Reload effective permissions for root nodes
      complete = (await this.#loadEffectiveBatch(this._treeNodes, controller.signal)) && complete;
      if (controller.signal.aborted) return;

      // Reload for any expanded children
      complete = (await this.#reloadExpandedChildren(this._treeNodes, controller.signal)) && complete;
    } catch (err) {
      if (controller.signal.aborted) return;
      this._error = String(err);
      if (background) throw err;
    } finally {
      // Cleared by whichever load finishes un-superseded, background included. A background
      // refresh aborts a selection load that was still showing the loader, and that load's own
      // `finally` then skips clearing it, so leaving this to foreground loads would strand the
      // grid behind the loader for good.
      if (!controller.signal.aborted) this._loading = false;
    }

    if (background && !complete && !controller.signal.aborted) {
      throw new Error('Refreshing effective permissions failed for one or more rows.');
    }
  }

  /**
   * Blanks the effective permissions of every loaded node so a selection change never shows the
   * previous subject's values while the new ones load.
   * @param nodes The nodes to clear, recursing into their loaded children.
   */
  #clearEffectiveRecursive(nodes: ViewerTreeNode[]): void {
    for (const node of nodes) {
      node.effectivePerms = null;
      node.startNodeAccess = null;
      node.documentBlueprintAccess = null;
      if (node.children) this.#clearEffectiveRecursive(node.children);
    }
  }

  /**
   * Reloads the effective permissions of every expanded node's children, depth first.
   * @param nodes The nodes to walk.
   * @param signal Aborts the walk when the load it belongs to is superseded.
   * @returns True if every row loaded.
   */
  async #reloadExpandedChildren(nodes: ViewerTreeNode[], signal: AbortSignal): Promise<boolean> {
    let ok = true;
    for (const node of nodes) {
      if (node.children && node.expanded) {
        ok = (await this.#loadEffectiveBatch(node.children, signal)) && ok;
        if (signal.aborted) return ok;
        ok = (await this.#reloadExpandedChildren(node.children, signal)) && ok;
        if (signal.aborted) return ok;
      }
    }
    return ok;
  }

  /**
   * Loads effective permissions for a batch of nodes, throttled to avoid
   * flooding the server with too many simultaneous requests.
   * @returns True if every node loaded.
   */
  async #loadEffectiveBatch(nodes: ViewerTreeNode[], signal: AbortSignal): Promise<boolean> {
    const batchSize = 8;
    let ok = true;
    for (let i = 0; i < nodes.length; i += batchSize) {
      if (signal.aborted) return ok;
      const batch = nodes.slice(i, i + batchSize);
      const results = await Promise.all(batch.map((n) => this.#loadEffective(n, signal)));
      ok = results.every(Boolean) && ok;
    }
    return ok;
  }

  /**
   * Loads one node's effective permissions and swaps them in when they arrive.
   * @returns False if the request failed; true otherwise (including when superseded).
   */
  async #loadEffective(node: ViewerTreeNode, signal?: AbortSignal): Promise<boolean> {
    if (!this.#subject) return true;
    try {
      const result =
        this._activeSubject === 'role'
          ? await getEffectiveForRole(this._selectedRole!.alias, node.key, signal)
          : await getEffectiveForUser(this._selectedUser!.unique, node.key, signal);

      if (signal?.aborted) return true;

      const permsMap = new Map<string, EffectivePermission>();
      for (const p of result.permissions) {
        permsMap.set(p.verb, p);
      }
      node.effectivePerms = permsMap;
      node.startNodeAccess = result.startNodeAccess;
      node.documentBlueprintAccess = result.documentBlueprintAccess ?? null;
      this._treeNodes = [...this._treeNodes]; // trigger re-render
      return true;
    } catch {
      // Non-fatal: a first load leaves effectivePerms null (shows loading indicator); a
      // background refresh leaves the previous values in place. Reported so a refresh can say so.
      return false;
    }
  }

  /**
   * Expands or collapses a node, fetching its children and their effective permissions the first time.
   * @param node The node whose toggle was clicked.
   */
  async #toggleExpand(node: ViewerTreeNode): Promise<void> {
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
      const childNodes: ViewerTreeNode[] = children.map((c) => ({
        key: c.key,
        name: c.name,
        icon: c.icon,
        hasChildren: c.hasChildren,
        expanded: false,
        loading: false,
        effectivePerms: null,
        startNodeAccess: null,
        documentBlueprintAccess: null,
      }));
      this.#updateNode(node.key, { expanded: true, loading: false, children: childNodes });
      // Load effective permissions in batches
      await this.#loadEffectiveBatch(childNodes, this.#loadAbortController?.signal ?? new AbortController().signal);
    } catch (err) {
      this.#updateNode(node.key, { loading: false });
      this.#notificationContext?.peek('danger', { data: { message: String(err) } });
    }
  }

  /**
   * Wrapper over the shared `updateNode` tree-op helper.
   * @param key The key of the node to change.
   * @param changes The fields to merge into it.
   */
  #updateNode(key: string, changes: Partial<ViewerTreeNode>): void {
    this._treeNodes = updateNode(this._treeNodes, key, changes);
  }

  // ── Picker methods ────────────────────────────────────────────────────────

  /** Lets the user pick a user group as the subject, then loads (or reloads) the grid for it. */
  async #openRolePicker(): Promise<void> {
    if (!this.#modalManager) return;

    const modal = this.#modalManager.open(this, UAP_ROLE_PICKER_MODAL, {
      data: {
        ...(this._selectedRole ? { currentRole: this._selectedRole.alias } : {}),
      },
    });

    const result = await modal.onSubmit().catch(() => undefined);
    if (!result) return;

    const hadTree = this._treeNodes.length > 0 && this._activeSubject === 'role';
    this._selectedRole = result.role;
    this._selectedUser = null;
    this._activeSubject = 'role';
    this.#persistSelection();

    if (hadTree) {
      void this.#reloadEffective();
    } else {
      void this.#loadTree();
    }
  }

  /** Lets the user pick a user as the subject, then loads (or reloads) the grid for them. */
  async #openUserPicker(): Promise<void> {
    if (!this.#modalManager) return;

    const modal = this.#modalManager.open(this, UAP_USER_PICKER_MODAL, {
      data: {
        ...(this._selectedUser ? { currentUser: this._selectedUser.unique } : {}),
      },
    });

    const result = await modal.onSubmit().catch(() => undefined);
    if (!result) return;

    const hadTree = this._treeNodes.length > 0 && this._activeSubject === 'user';
    this._selectedUser = result.user;
    this._selectedRole = null;
    this._activeSubject = 'user';
    this.#persistSelection();

    if (hadTree) {
      void this.#reloadEffective();
    } else {
      void this.#loadTree();
    }
  }

  // ── Reasoning dialog ──────────────────────────────────────────────────────

  /**
   * Opens the reasoning dialog for one cell and fills it with the inheritance path and the
   * entries that contributed to the result.
   * @param node The node whose cell was clicked.
   * @param verb The verb whose cell was clicked.
   */
  async #openReasoning(node: ViewerTreeNode, verb: string): Promise<void> {
    this._reasoningNode = node;
    this._reasoningVerb = verb;
    this._dialogPath = [];
    this._dialogEntriesByNode = new Map();
    this._dialogLoading = true;
    this._dialogShowStars = false;

    void this.updateComplete.then(() => this._reasoningDialog.open());

    try {
      const result = await getPermissionsForPath(node.key, verb);

      this._dialogPath = result.path;
      const targetKey = node.key;

      // Determine which roles are relevant for the current subject.
      // Only entries for these roles should appear in the reasoning dialog.
      let relevantRoles: Set<string>;
      if (this._activeSubject === 'role') {
        // Role mode: a role is self-contained — show only its own entries, never $everyone.
        relevantRoles = new Set([this._selectedRole!.alias]);
      } else {
        // User mode: show only roles that actually contributed to the effective permission.
        // These come from the reasoning steps already loaded for this node+verb. Include both the
        // winning reasoning AND the suppressed reasoning — when a priority override fires, the
        // overridden role (e.g. an Administrators Deny that lost to an All Users override) lives in
        // suppressedReasoning, and it must still appear in the chain so admins can see what was set.
        relevantRoles = new Set(['$everyone']);
        const ep = node.effectivePerms?.get(verb);
        if (ep) {
          for (const step of ep.reasoning) {
            relevantRoles.add(step.contributingRole);
          }
          for (const step of ep.suppressedReasoning ?? []) {
            relevantRoles.add(step.contributingRole);
          }
        }
      }

      // Group entries by nodeKey → roleAlias, filtering by applicable scope.
      // For ancestor nodes: only ThisNodeAndDescendants and DescendantsOnly apply to the target.
      // For the target node itself: only ThisNodeOnly and ThisNodeAndDescendants apply.
      // For the virtual root: entries always use ThisNodeAndDescendants, so they always apply.
      const byNode = new Map<string, Map<string, PermissionEntry[]>>();
      for (const entry of result.entries) {
        // Filter to only roles relevant for this subject.
        if (!relevantRoles.has(entry.roleAlias)) continue;

        const isTarget = entry.nodeKey === targetKey;
        const scope = entry.scope;

        // Filter: does this scope apply to the target from this node's position?
        if (isTarget && scope === 'DescendantsOnly') continue;      // doesn't apply to the node itself
        if (!isTarget && scope === 'ThisNodeOnly') continue;         // doesn't propagate to descendants

        const nodeKey = entry.nodeKey;
        if (!byNode.has(nodeKey)) byNode.set(nodeKey, new Map());
        const roleMap = byNode.get(nodeKey)!;
        if (!roleMap.has(entry.roleAlias)) roleMap.set(entry.roleAlias, []);
        roleMap.get(entry.roleAlias)!.push(entry);
      }

      // Convert to the display format
      const display = new Map<string, Array<{ role: string; entries: PermissionEntry[] }>>();
      for (const [nodeKey, roleMap] of byNode) {
        const roleEntries: Array<{ role: string; entries: PermissionEntry[] }> = [];
        for (const [role, entries] of roleMap) {
          roleEntries.push({ role, entries });
        }
        display.set(nodeKey, roleEntries);
      }
      this._dialogEntriesByNode = display;

      // Stars are shown when different ROLES at the same node have conflicting states
      // (one role allows, another denies). A single role with a split scope is NOT a conflict.
      let showStars = false;
      for (const [, roleMap] of byNode) {
        if (roleMap.size < 2) continue;
        // Check if different roles disagree: one role's entries contain Allow, another's contain Deny
        let nodeHasRoleAllow = false;
        let nodeHasRoleDeny = false;
        for (const [, entries] of roleMap) {
          const roleHasAllow = entries.some((e) => e.state === 'Allow');
          const roleHasDeny = entries.some((e) => e.state === 'Deny');
          // A role that only allows counts as "allow role"; a role that only denies counts as "deny role"
          // A role with both (split) doesn't trigger the conflict on its own
          if (roleHasAllow && !roleHasDeny) nodeHasRoleAllow = true;
          if (roleHasDeny && !roleHasAllow) nodeHasRoleDeny = true;
          // A role with both allow AND deny entries (split) — check the dominant state
          if (roleHasAllow && roleHasDeny) {
            nodeHasRoleAllow = true;
            nodeHasRoleDeny = true;
          }
        }
        if (nodeHasRoleAllow && nodeHasRoleDeny) {
          showStars = true;
          break;
        }
      }
      this._dialogShowStars = showStars;
    } catch {
      // Non-fatal: dialog shows without entries
    } finally {
      this._dialogLoading = false;
    }
  }

  // ── Selection panel ──────────────────────────────────────────────────────

  /** The selector options for the selection panel: a user-group picker and a user picker, mutually exclusive. */
  get #selectionGroups(): UapSelectorGroup[] {
    return [
      {
        options: [
          {
            id: 'group',
            label: this.#localize.term('uap_chooseRole'),
            icon: 'icon-users',
            ...(this._activeSubject === 'role' && this._selectedRole ? { selectedName: this._selectedRole.name } : {}),
          },
          {
            id: 'user',
            label: this.#localize.term('uap_chooseUser'),
            icon: 'icon-user',
            ...(this._activeSubject === 'user' && this._selectedUser ? { selectedName: this._selectedUser.name } : {}),
          },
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
  }

  // ── Rendering ─────────────────────────────────────────────────────────────

  /**
   * Renders a level of the tree and, for expanded nodes, everything beneath it.
   *
   * Recursive and private, so the return type is annotated explicitly (CLAUDE.md #4).
   * @param nodes The sibling nodes to render.
   * @param depth The nesting depth, used for indentation.
   * @returns One row per visible node, parents before children.
   */
  #renderRows(nodes: ViewerTreeNode[], depth: number): TemplateResult[] {
    return nodes.flatMap((node) => [
      this.#renderRow(node, depth),
      ...(node.expanded && node.children ? this.#renderRows(node.children, depth + 1) : []),
    ]);
  }

  /**
   * Renders one node's row: its expander, icon and name, then one effective-permission cell per verb.
   * @param node The node to render.
   * @param depth The nesting depth, used for indentation.
   * @returns The table row.
   */
  #renderRow(node: ViewerTreeNode, depth: number): TemplateResult {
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
        ${this._verbs.map((v) => this.#renderEffectiveCell(node, v.verb))}
      </tr>
    `;
  }

  /**
   * Renders one effective-permission cell: a loading block until the node's answer has arrived,
   * the resolved allow or deny after that.
   * @param node The node the cell belongs to.
   * @param verb The verb the cell is for.
   * @returns The table cell.
   */
  #renderEffectiveCell(node: ViewerTreeNode, verb: string): TemplateResult {
    if (!node.effectivePerms) {
      return html`
        <td class="perm-td" title=${verb}>
          <uap-perm-block loading></uap-perm-block>
        </td>
      `;
    }

    if (isBlocked(node.startNodeAccess)) {
      return html`
        <td class="perm-td" @click=${() => this.#openReasoning(node, verb)}>
          <uap-perm-block blocked blocked-title=${this.#localize.term('uap_startNodes_blockedCellTitle')}></uap-perm-block>
        </td>
      `;
    }

    const perm = node.effectivePerms.get(verb);
    const isAllowed = perm?.isAllowed ?? false;
    const cls: 'allow' | 'deny' = isAllowed ? 'allow' : 'deny';
    const wasOverride = perm?.wasPriorityOverrideActive === true;
    const info: CellInfo = { split: false, nodeClass: cls, descClass: cls, nodeOverride: wasOverride, descOverride: wasOverride };
    // Allowed, but unusable: creating a blueprint also needs Document Blueprint access (issue #69).
    const noBlueprintAccess = lacksBlueprintAccess(verb, isAllowed, node.documentBlueprintAccess);
    const title = noBlueprintAccess
      ? this.#localize.term('uap_startNodes_blueprintCellTitle')
      : this.#localize.term('uap_clickForReasoning', isAllowed ? this.#localize.term('uap_allow') : this.#localize.term('uap_deny'));

    return html`
      <td class="perm-td ${noBlueprintAccess ? 'has-flag' : ''}" title=${title}
        @click=${() => this.#openReasoning(node, verb)}>
        <uap-perm-block
          .info=${info}
          priority-override-title=${this.#localize.term('uap_priorityOverrideWonTitle')}></uap-perm-block>
        ${noBlueprintAccess ? html`<span class="cell-flag" aria-hidden="true">!</span>` : nothing}
      </td>
    `;
  }


  override render() {
    return html`
      <umb-body-layout headline=${this.#localize.term('uap_viewerHeadline')}>
        <uap-page-intro surface="uap-access-viewer" headline=${this.#localize.term('uap_viewerHeadline')}></uap-page-intro>
        <uap-selection-panel
          .groups=${this.#selectionGroups}
          promptText=${this.#localize.term('uap_selectSubjectPrompt')}
          ctaIcon="icon-document"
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
                        ${this._verbs.map((v) => html`<th class="verb-header" title=${v.verb}>${v.displayName}</th>`)}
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
        .effectivePerm=${this.#currentEffectivePerm()}
        .subjectName=${this.#currentSubjectName()}
        .verbLabel=${this._reasoningVerb?.split('.').pop() ?? ''}
        .nodeName=${this._reasoningNode?.name ?? ''}
        .loading=${this._dialogLoading}
        .defaultState=${'deny'}
        .startNodeAccess=${this._reasoningNode?.startNodeAccess ?? 'Accessible'}
        .startNodes=${this.#startNodes.data}
        .accessNote=${this.#currentBlueprintNote()}
        .roleNameLookup=${(alias: string) => this.#roleName(alias)}
        @uap-reasoning-close=${this.#onReasoningClose}>
      </uap-reasoning-dialog>
    `;
  }

  /** Returns the effective permission to show in the reasoning dialog banner. */
  #currentEffectivePerm(): EffectivePermission | null {
    if (!this._reasoningNode || !this._reasoningVerb) return null;
    const perm = this._reasoningNode.effectivePerms?.get(this._reasoningVerb);
    if (perm) return perm;
    // A blocked node always has one from the server, except when the node vanished after the tree
    // loaded (an empty list); the dialog needs one to draw its blocked banner and note.
    return isBlocked(this._reasoningNode.startNodeAccess)
      ? blockedPlaceholderPermission(this._reasoningVerb)
      : null;
  }

  /** Returns the Document Blueprint access note for the reasoning dialog, if the verb needs one. */
  #currentBlueprintNote(): BlueprintAccessNote | null {
    const perm = this.#currentEffectivePerm();
    if (!this._reasoningNode || !this._reasoningVerb || !perm) return null;
    return blueprintAccessNote(this._reasoningVerb, perm.isAllowed, this._reasoningNode.documentBlueprintAccess);
  }

  /** Returns the subject's display name for the reasoning dialog banner. */
  #currentSubjectName(): string {
    if (this._activeSubject === 'role') return this._selectedRole?.name ?? '';
    if (this._activeSubject === 'user') return this._selectedUser?.name ?? '';
    return '';
  }

  /** Resets dialog state when the user closes the reasoning dialog. */
  #onReasoningClose = (): void => {
    this._reasoningNode = null;
    this._reasoningVerb = null;
    this._dialogPath = [];
    this._dialogEntriesByNode = new Map();
    this._dialogShowStars = false;
  };

  static override styles = css`
    :host {
      display: block;
      height: 100%;
    }

    .loading {
      display: flex;
      justify-content: center;
      padding: 32px;
    }

    .error-msg {
      padding: 12px 18px;
      color: var(--uui-color-danger, #b91c1c);
    }

    /* ── Table ────────────────────────────────────────────────── */
    .table-wrap {
      overflow-x: auto;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }

    thead {
      position: sticky;
      top: 0;
      z-index: 2;
    }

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
      white-space: nowrap;
      color: var(--uui-color-text, #333);
    }

    td {
      border-bottom: 1px solid var(--uui-color-border, #f0f0f0);
    }

    tr:hover td {
      background-color: var(--uui-color-surface-emphasis, #fafafa);
    }

    /* ── Node cell ────────────────────────────────────────────── */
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

    /* Invisible clone of the expand toggle: leaf rows reserve the exact same width as expandable
       rows, so the node icon and label stay aligned whether or not a row has an expander. */
    .expand-spacer {
      visibility: hidden;
    }

    .node-name {
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .node-name.muted {
      color: var(--uui-color-text-alt, #888);
    }

    /* ── Permission blocks ────────────────────────────────────── */
    .perm-td {
      padding: 3px;
      text-align: center;
      vertical-align: middle;
      cursor: pointer;
    }
    .perm-td.has-flag {
      position: relative;
    }
    /* Allowed, but the subject has no Document Blueprint access (issue #69). */
    .cell-flag {
      position: absolute;
      top: 0;
      right: 0;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      font-size: 10px;
      font-weight: 700;
      line-height: 14px;
      text-align: center;
      color: var(--uui-color-warning-contrast, #000);
      background: var(--uui-color-warning, #fbd142);
      pointer-events: none;
    }

  `;
}

export default UapAccessViewerRootElement;

declare global {
  interface HTMLElementTagNameMap {
    'uap-access-viewer-root': UapAccessViewerRootElement;
  }
}
