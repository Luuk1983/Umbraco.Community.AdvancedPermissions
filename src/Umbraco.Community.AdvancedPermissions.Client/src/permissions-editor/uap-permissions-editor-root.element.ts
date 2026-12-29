import { html, css, nothing, customElement, state, query, live } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UmbLocalizationController } from '@umbraco-cms/backoffice/localization-api';
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification';
import { UMB_DOCUMENT_PICKER_MODAL } from '@umbraco-cms/backoffice/document';
import { UMB_DOCUMENT_TYPE_PICKER_MODAL } from '@umbraco-cms/backoffice/document-type';
import { UMB_MODAL_MANAGER_CONTEXT, umbOpenModal } from '@umbraco-cms/backoffice/modal';
import type {
  VerbInfo,
  RoleInfo,
  TreeNode,
  TreeNodeState,
  RuleTreeNode,
  PermissionEntry,
  PermissionState,
  PermissionScope,
  SaveRule,
  SaveRuleConflict,
} from '../models/permission.models.js';
import { VIRTUAL_ROOT_NODE_KEY } from '../models/permission.models.js';
import {
  getVerbs,
  getTreeRoot,
  getTreeChildren,
  getNodesWithRules,
  getPermissionsWithStamp,
  getContentTypeRules,
  saveRules,
} from '../api/advanced-permissions.api.js';
import { getDocTypes } from '../api/doc-type-permissions.api.js';
import { clearEffectivePermissionCache } from '../conditions/document-user-permission.condition.js';
import { UAP_ROLE_PICKER_MODAL } from '../access-viewer/role-picker-modal.token.js';
import { decomposeEntries } from '../utils/decompose-entries.js';
import { type PendingVerbEntries } from '../utils/compose-entries.js';
import { getCellInfo, scopeStateInfo, type CellInfo } from '../utils/cell-info.js';
import { describeScopeState } from '../utils/describe-scope-state.js';
import { wordedFor } from '../utils/rule-wording.js';
import { updateNode, findNode, findPath } from '../utils/tree-ops.js';
import { buildRuleRows, keepHeld, retainNodes } from '../utils/rule-rows.js';
import {
  adoptTypeRules,
  canLimitToType,
  includeAddedRule,
  includeTypeRule,
  newTypeRule,
  parseTargetKey,
  targetKey,
  typeRulesOf,
  workOnDeletedTypes,
  type TypeRule,
} from '../utils/rule-targets.js';
import { EMPTY_SET_STAMP } from '../doc-type-permissions/doc-type-concurrency.js';
import { scopeStateFromEntries, type ScopeLayout } from '../utils/scope-dialog-state.js';
import { loadSelection, saveSelection, clearSelection } from '../utils/selection-store.js';
import { UapSecurityEventsController, UAP_EVENT_SOURCES } from '../live/security-events.controller.js';
import { UapUnsavedChangesGuard, confirmDiscardUnsavedChanges } from '../live/unsaved-changes-guard.js';
import type { UapRefreshPhase } from '../live/refresh-phase.js';
import '../live/uap-live-refresh.element.js';
import type { CellEntry } from '../live/conflict.js';
import { reconcileNode } from '../live/reconcile.js';
import { readNeeded } from '../live/read-needed.js';
import { judgeApply } from '../live/open-cell.js';
import { pruneCollapsedChildren } from '../live/tree-cache.js';
import { renderPathRow } from '../shared/rendering/path-row.js';
import { appliesToStyles, permissionTableStyles } from '../shared/styles/permission-table.styles.js';
import { renderTreeExpander } from '../shared/rendering/tree-expander.js';
import '../shared/components/uap-perm-block.element.js';
import '../shared/components/uap-permission-blocks.element.js';
import '../shared/components/uap-permission-rules-sidebar.element.js';
import '../live/uap-live-banner.element.js';
import '../live/uap-conflict-dialog.element.js';
import '../help/uap-page-intro.element.js';
import '../help/uap-selection-panel.element.js';
import type { UapSelectorGroup } from '../help/uap-selection-panel.element.js';
import type {
  RuleTarget,
  UapPermissionRulesSidebarElement,
  UapRulesAddDetail,
  UapRulesApplyDetail,
} from '../shared/components/uap-permission-rules-sidebar.element.js';
import type { UapConflictDialogElement, UapConflictLine } from '../live/uap-conflict-dialog.element.js';
import { describeError } from '../utils/describe-error.js';

/** Map of verb → pending entries for a single rule. */
type PendingRuleChanges = Map<string, PendingVerbEntries>;

/** What is stored for one rule, or what the editor holds of it: the entries and the stamp they were read under. */
type StoredRule = { entries: PermissionEntry[]; stamp: string };

/** The result of re-reading the server. */
interface FreshTree {
  /** What is stored for every node that was read, by local node key. */
  nodes: Map<string, StoredRule>;
  /** The nodes with rules and the ones above them, or null when the whole tree was asked for. */
  ruleNodes: RuleTreeNode[] | null;
  /** Every rule for one document type. */
  typeRules: TypeRule[];
  /** The pages that were asked for by key. One of them that isn't among the nodes is gone. */
  asked: string[];
}

/** A page has a choice for itself and one for the pages below it. */
const PAGE_LAYOUT: ScopeLayout = { isVirtualRoot: false, nodeApplicable: true, descApplicable: true };

/** The icon of a rule for every document type. */
const ALL_TYPES_ICON = 'icon-documents';

/** The icon of a rule for a document type without one of its own. */
const TYPE_ICON = 'icon-document';

/** The permission whose meaning changes when it is limited to a type: Umbraco checks it on the page above. */
const CREATE_VERB = 'Umb.Document.Create';

/** Stable identifier used to key this surface's remembered selection (issue #46). */
const SURFACE_ID = 'permissions-editor';

/** The local key the virtual root carries in the tree; the API knows it as {@link VIRTUAL_ROOT_NODE_KEY}. */
const VIRTUAL_ROOT_LOCAL_KEY = 'virtual-root';

/**
 * Security Editor workspace element.
 * Allows administrators to view and edit raw permission entries per role and content node.
 */
@customElement('uap-permissions-editor-root')
export class UapPermissionsEditorRootElement extends UmbLitElement {
  #localize = new UmbLocalizationController(this);

  // ── Metadata ────────────────────────────────────────────────────────────
  /** The permission verbs, one per grid column; empty until the metadata request lands. */
  @state() private _verbs: VerbInfo[] = [];

  // ── Selection & tree ────────────────────────────────────────────────────
  /** The user group being edited; `null` until one is picked or restored. */
  @state() private _selectedRole: RoleInfo | null = null;

  /** The loaded tree. Index 0 is always the synthesised virtual root once a group is loaded. */
  @state() private _treeNodes: TreeNodeState[] = [];

  /** Whether only the pages with rules are on screen, rather than the whole tree. */
  @state() private _onlyWithRules = false;

  /**
   * Which of the two the user asked for. Every read of the server fetches this one, and `_onlyWithRules`
   * follows when it has arrived, so that the grid never makes way for a loader in between.
   */
  @state() private _wantsOnlyWithRules = false;

  /** True while the other view is on its way. Saving waits for it. */
  @state() private _switching = false;

  /**
   * The pages with rules and the pages above them, parents first. Filled while `_onlyWithRules` is on.
   *
   * It is a second view on the same pages, so a page can be here, in `_treeNodes`, or in both.
   * `#findNode` and `#updateNode` cover the two, which keeps an unsaved change savable whichever view it was
   * made in.
   */
  @state() private _ruleNodes: ReadonlyArray<RuleTreeNode> = [];

  /**
   * The rules for one document type, of every page and of the defaults. Kept apart from the pages: they are
   * few, they are read all at once, and a page doesn't have to be loaded for its rule to be here.
   */
  @state() private _typeRules: ReadonlyArray<TypeRule> = [];

  /** True while a first load or a user-group switch is running, which hides the grid behind the loader. */
  @state() private _loading = false;

  /**
   * True while a save is in flight. Doubles as the guard that stops the editor reacting to the
   * live-event echo of its own write, so it must stay set until the post-save reload has finished.
   */
  @state() private _saving = false;

  /** The last load or refresh failure, shown above the grid. */
  @state() private _error: string | null = null;

  /**
   * Pending changes: target → (verb → PendingVerbEntries). A target is a page, for its general rule, or a page
   * and a document type; see `rule-targets`.
   * Empty PendingVerbEntries means "inherit" (delete all entries for that verb on save).
   */
  @state() private _pendingChanges: Map<string, PendingRuleChanges> = new Map();

  // ── Live updates & conflicts ────────────────────────────────────────────
  /**
   * Cells the server changed under an unsaved edit, keyed `target|verb`.
   *
   * Sticky by design: reconciliation only ever adds to it. A flag leaves on exactly four
   * occasions — the user loads the stored value, a save completes, the edits are discarded, or the
   * selection changes — because a flag that a later pass could clear would let a save through
   * silently over somebody else's write.
   */
  @state() private _conflicts: Set<string> = new Set();

  /** Whether the banner has been dismissed for the current set of conflicts. */
  @state() private _bannerDismissed = false;

  /** Where the refresh control is: idle, refreshing, or briefly confirming an update. */
  @state() private _refreshPhase: UapRefreshPhase = 'idle';

  @query('uap-permission-rules-sidebar') private _sidebar!: UapPermissionRulesSidebarElement;
  @query('uap-conflict-dialog') private _conflictDialog!: UapConflictDialogElement;

  #notificationContext: typeof UMB_NOTIFICATION_CONTEXT.TYPE | undefined = undefined;
  #modalManager: typeof UMB_MODAL_MANAGER_CONTEXT.TYPE | undefined = undefined;
  #loadAbortController: AbortController | null = null;

  /** The key of the page that is open in the sidebar, or about to be. Null when none is. */
  #openNodeKey: string | null = null;

  /**
   * The rules for a document type that the open sidebar shows, by target. More than the page has: a new one, or
   * one that somebody else removed meanwhile, is only added to the page once something is set in it.
   */
  #sidebarRules = new Map<string, TypeRule>();

  /** The alias of the user group whose entries the loaded nodes hold, or null when they hold none. */
  #valuesOf: string | null = null;

  /** Live-event subscription; also the entry point for the manual refresh control. */
  #liveEvents: UapSecurityEventsController;

  /**
   * Vetoes a router navigation, browser close or reload while there are unsaved edits, and asks
   * first. In-page changes (group switch, clearing the selection) are guarded by their own
   * handlers through the same `#confirmDiscard`, because they are not router navigations.
   */
  #unsavedGuard = new UapUnsavedChangesGuard({
    hasChanges: () => this.#hasUnsavedWork,
    confirm: () => this.#confirmDiscard(),
    onDiscard: () => {
      this._sidebar?.discard();
      this.#discardChanges();
    },
  });

  constructor() {
    super();
    this.consumeContext(UMB_NOTIFICATION_CONTEXT, (ctx) => {
      this.#notificationContext = ctx ?? undefined;
    });
    this.consumeContext(UMB_MODAL_MANAGER_CONTEXT, (ctx) => {
      this.#modalManager = ctx ?? undefined;
    });

    // Every event, live or manual, is answered by one reconcile pass. A clean editor is just the
    // degenerate case (nothing pending, so every cell takes the server's value); a dirty one is
    // classified cell by cell and nothing of the user's is touched. Going through the same path
    // for both closes a window a plain reload would leave: an edit applied while a reload is in
    // flight would otherwise have its baseline replaced underneath it by whatever the reload
    // brought. The keys are ignored deliberately — a permission written on an ancestor moves what
    // every descendant on screen resolves to, so there is no subset worth refetching.
    // Sources: Listens for content-node permission writes, and for `access` because the cleanup that follows a
    // user group or content node deletion removes stored entries directly, with no permission
    // notification of its own. Without it a deleted group's or node's rows would stay on screen.
    // Library and document-type writes cannot appear here, so they are left out.
    this.#liveEvents = new UapSecurityEventsController(
      this,
      async () => {
        if (!this._selectedRole) return;
        // Nothing is reconciled while this editor's own save is in flight. The write raises an
        // event of its own, and the event carries no identity, so it cannot be told from a
        // colleague's; reconciling against it would flag the user's own save as a conflict. It is
        // safe to drop because a finished save reloads everything and clears the pending and
        // conflict state, and a refused one hands back the server's current values itself.
        if (this._saving) return;
        // Nothing here is a selection change, so the grid stays on screen and only the values (and
        // conflict flags) change underneath.
        await this.#reconcileWithServer();
      },
      (phase) => { this._refreshPhase = phase; },
      [
        UAP_EVENT_SOURCES.nodePermissions,
        UAP_EVENT_SOURCES.access,
      ],
    );
  }

  /**
   * Clears every trace of an unresolved live conflict: the flagged cells and the dismissed-banner
   * flag.
   *
   * Called wherever the tree itself is being replaced or abandoned — switching user group or
   * clearing the selection — and after a completed save or a resolved conflict, so a conflict
   * against data that has since been replaced cannot outlive it.
   */
  #resetLiveState(): void {
    this._conflicts = new Set();
    this._bannerDismissed = false;
  }

  /**
   * Throws away every pending change and returns the grid to whatever the server currently holds.
   *
   * Discarding resolves any outstanding conflict by definition: with nothing of the user's left,
   * there is nothing left to contest, so the flags and the banner have to go with the edits.
   *
   * The reload is not cosmetic. A conflicted node's entries are frozen at what they were before
   * the other person's write and its stamp was never advanced, so leaving it alone would keep both
   * out of date and the next save would be refused against a value nobody is editing any more — a
   * conflict dialog with no conflict behind it. Re-reading adopts the server's current stamps along
   * with its entries.
   *
   * Runs in the background so the grid stays on screen: the user asked to drop their edits, not
   * to watch the page reload.
   *
   * Does nothing while a save is in flight. The save's own reload would be aborted by this one and
   * leave the grid blank, and the save is about to clear the pending state itself.
   */
  #discardChanges(): void {
    if (this._saving) return;
    this._pendingChanges = new Map();
    this.#resetLiveState();
    // Failure is already on screen through `_error`; catching here only stops an unhandled rejection.
    void this.#reconcileWithServer().catch(() => undefined);
  }

  /** Whether leaving would lose something: an unsaved change, or a choice in the sidebar that was not applied. */
  get #hasUnsavedWork(): boolean {
    return this._pendingChanges.size > 0 || this._sidebar?.hasUnappliedChoices === true;
  }

  /**
   * The one place the unsaved-changes question is asked, so every path (leaving the page,
   * switching user group, clearing the selection) words it identically.
   * @returns `true` when it is fine to proceed: either nothing is pending, or the user chose to
   * discard what is. `false` when they chose to keep editing.
   */
  async #confirmDiscard(): Promise<boolean> {
    if (!this.#hasUnsavedWork) return true;
    return confirmDiscardUnsavedChanges(this, this.#localize);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // Attached here and detached in disconnectedCallback: this element mounts and unmounts
    // repeatedly, so a listener left behind would guard navigation on behalf of a dead editor.
    this.#unsavedGuard.attach();
    void this.#loadMeta();
    this.#restoreSelection();
  }

  /** Restores the last-used user group (if any) from per-user storage and loads its tree. */
  #restoreSelection(): void {
    const stored = loadSelection(SURFACE_ID);
    if (stored?.role) {
      this._selectedRole = stored.role;
      this._wantsOnlyWithRules = stored.onlyWithRules === true;
      void this.#loadTree();
    }
  }

  /**
   * Clears the current selection, resets the view, and forgets the stored selection.
   *
   * Asks first when there are unsaved edits, since clearing drops them along with the tree they
   * belong to. Cancelling leaves the selection, the grid and the edits exactly as they were.
   */
  async #onClearSelection(): Promise<void> {
    if (!(await this.#confirmDiscard())) return;
    this.#loadAbortController?.abort();
    this._selectedRole = null;
    this._treeNodes = [];
    this._ruleNodes = [];
    this._typeRules = [];
    this._onlyWithRules = false;
    this._wantsOnlyWithRules = false;
    this._pendingChanges = new Map();
    this.#resetLiveState();
    this._error = null;
    clearSelection(SURFACE_ID);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#unsavedGuard.detach();
    this.#loadAbortController?.abort();
  }

  // ── Data loading ────────────────────────────────────────────────────────

  /**
   * Loads the verb list that defines the grid's columns.
   * @returns `false` when that failed; the reason is in `_error`.
   */
  async #loadMeta(): Promise<boolean> {
    try {
      this._verbs = await getVerbs();
      return true;
    } catch (err) {
      this._error = describeError(err);
      return false;
    }
  }

  /** Remembers the user group and the view for the next visit. */
  #rememberSelection(): void {
    if (!this._selectedRole) return;
    saveSelection(SURFACE_ID, { subjectKind: 'role', role: this._selectedRole, onlyWithRules: this._wantsOnlyWithRules });
  }

  /**
   * Lets the user pick a user group, then switches to it.
   *
   * Asks about unsaved edits only after a group has actually been chosen, so cancelling the picker
   * costs nothing, and picking the group that is already selected changes nothing at all.
   */
  async #openRolePicker(): Promise<void> {
    if (!this.#modalManager) return;

    const modal = this.#modalManager.open(this, UAP_ROLE_PICKER_MODAL, {
      data: {
        ...(this._selectedRole ? { currentRole: this._selectedRole.alias } : {}),
      },
    });

    const result = await modal.onSubmit().catch(() => undefined);
    if (!result) return;

    // Picking the group that is already selected changes nothing, so it must not cost the user
    // their edits.
    if (this._pendingChanges.size > 0 && result.role.alias === this._selectedRole?.alias) return;
    // Asked after the pick, not before opening the picker: cancelling the picker then costs nothing.
    if (!(await this.#confirmDiscard())) return;

    const hadTree = this._treeNodes.length > 0 && this._selectedRole !== null;
    this._selectedRole = result.role;
    this._pendingChanges = new Map();
    this.#resetLiveState();
    this.#rememberSelection();
    if (hadTree) {
      void this.#reloadPermissions();
    } else {
      void this.#loadTree();
    }
  }

  /**
   * Builds the tree from scratch for the selected user group: the virtual root plus the content
   * root level. Used for the first load and whenever there is no tree to reload into.
   */
  async #loadTree(): Promise<void> {
    if (!this._selectedRole) return;

    // Cancel any in-flight load from a previous role selection
    this.#loadAbortController?.abort();
    const controller = new AbortController();
    this.#loadAbortController = controller;

    this._loading = true;
    this._error = null;
    this._treeNodes = [];
    this._ruleNodes = [];
    this._typeRules = [];
    try {
      // The virtual root is synthesised here rather than returned by the tree endpoint, so it
      // needs its stamp fetched explicitly — getPermissionsWithStamp is the only place that
      // stamp can come from. A placeholder would make every save touching it a false conflict
      // (it holds real entries, so an empty stamp never matches); omitting it would leave it the
      // one node with no concurrency protection at all.
      const [virtualResult, nodes, typeRules, ruleNodes] = await Promise.all([
        getPermissionsWithStamp(VIRTUAL_ROOT_NODE_KEY, this._selectedRole!.alias, controller.signal),
        getTreeRoot(this._selectedRole!.alias, controller.signal),
        this.#readTypeRules(this._selectedRole!.alias, controller.signal),
        this._wantsOnlyWithRules ? getNodesWithRules(this._selectedRole!.alias, [], controller.signal) : [],
      ]);
      if (controller.signal.aborted) return;

      const virtualRoot: TreeNodeState = {
        key: VIRTUAL_ROOT_LOCAL_KEY,
        name: this.#localize.term('uap_defaultRow'),
        icon: 'icon-globe',
        hasChildren: false,
        entries: virtualResult.entries,
        stamp: virtualResult.stamp,
        expanded: false,
        loading: false,
      };
      this._treeNodes = [virtualRoot, ...nodes.map((n) => ({ ...n, expanded: false, loading: false }))];
      this._ruleNodes = ruleNodes;
      this._typeRules = typeRules;
      this._onlyWithRules = this._wantsOnlyWithRules;
      this.#valuesOf = this._selectedRole!.alias;
    } catch (err) {
      if (controller.signal.aborted) return;
      this._error = describeError(err);
    } finally {
      if (!controller.signal.aborted) this._loading = false;
    }
  }

  /**
   * Replaces the entries and stamp of every loaded node with what is stored now, without rebuilding the
   * tree. Keeps the expanded state.
   *
   * Used for a user-group switch and for the refresh after a save, when nothing the editor holds is worth
   * comparing: what is on screen belongs to the previous group or to before the save, so the grid makes
   * way for the loader. Everything that refreshes the same group in place goes through
   * `#reconcileWithServer` instead.
   *
   * The children of collapsed nodes are dropped rather than re-read; expanding fetches them again. Left
   * behind they would show another group's permissions, or none, next to a stamp that still matches, and
   * the next change to such a node would wipe its other permissions. For the same reason a failed read
   * empties the grid instead of leaving old values under an error. Refreshing, or picking the group again, reloads it.
   */
  async #reloadPermissions(): Promise<void> {
    if (!this._selectedRole || this._treeNodes.length === 0) return;

    // Cancel any in-flight load from a previous role selection
    this.#loadAbortController?.abort();
    const controller = new AbortController();
    this.#loadAbortController = controller;

    this._loading = true;
    this._error = null;
    this._treeNodes = pruneCollapsedChildren(this._treeNodes, () => false);

    try {
      const fresh = await this.#fetchFreshTree(this._selectedRole.alias, controller.signal);
      if (controller.signal.aborted) return;
      this._treeNodes = this.#withFreshAdopted(this._treeNodes, fresh.nodes);
      this._ruleNodes = fresh.ruleNodes ?? [];
      this._typeRules = fresh.typeRules;
      this._onlyWithRules = fresh.ruleNodes !== null;
      this.#valuesOf = this._selectedRole.alias;
    } catch (err) {
      if (controller.signal.aborted) return;
      this._error = describeError(err);
      this._treeNodes = [];
      this._ruleNodes = [];
      this._typeRules = [];
    } finally {
      // Not when superseded: whatever superseded it clears the loader (see `#reconcileWithServer`).
      if (!controller.signal.aborted) this._loading = false;
    }
  }

  /**
   * Replaces the entries and stamp of nodes with the freshly read ones.
   *
   * Recursive and private: the return type is annotated explicitly (CLAUDE.md #4).
   * @param nodes The nodes to update, recursing into their loaded children.
   * @param fresh What is stored now, by local node key.
   * @returns New nodes, leaving the inputs untouched. A node absent from `fresh` is kept as it was.
   */
  #withFreshAdopted(nodes: TreeNodeState[], fresh: ReadonlyMap<string, StoredRule>): TreeNodeState[] {
    return nodes.map((node) => {
      const theirs = fresh.get(node.key);
      return {
        ...node,
        ...(theirs ? { entries: theirs.entries, stamp: theirs.stamp } : {}),
        ...(node.children ? { children: this.#withFreshAdopted(node.children, fresh) } : {}),
      };
    });
  }

  /**
   * Expands or collapses a node, fetching its children the first time.
   * @param node The node whose toggle was clicked.
   */
  async #toggleExpand(node: TreeNodeState): Promise<void> {
    if (node.expanded) {
      this.#updateNode(node.key, { expanded: false });
      return;
    }
    if (node.children) {
      this.#updateNode(node.key, { expanded: true });
      return;
    }
    const roleAlias = this._selectedRole!.alias;
    this.#updateNode(node.key, { loading: true });
    try {
      const children = await getTreeChildren(node.key, roleAlias);
      if (this._selectedRole?.alias !== roleAlias) {
        // The answer is about a user group that is no longer selected.
        this.#updateNode(node.key, { loading: false });
        return;
      }

      // A page the user worked on in the other view turns up here with what is stored now. See `keepHeld`.
      const isHeld = children.some((c) => this.#holdsWork(c.key));
      this.#updateNode(node.key, {
        expanded: true,
        loading: false,
        children: keepHeld(children, (key) => (this.#holdsWork(key) ? this.#findNode(key) : null))
          .map((c) => ({ ...c, expanded: false, loading: false })),
      });
      if (isHeld) void this.#liveEvents.refresh();
    } catch (err) {
      this.#updateNode(node.key, { loading: false });
      this._error = describeError(err);
    }
  }

  /**
   * Immutably updates the node with the given key, in the tree and among the pages with rules, so that
   * the two never disagree about a page. Reassigns both so Lit picks up the change.
   * @param key The local key of the node to change.
   * @param changes The fields to merge into it.
   */
  #updateNode(key: string, changes: Partial<TreeNodeState>): void {
    this._treeNodes = updateNode(this._treeNodes, key, changes);
    if (this._ruleNodes.some((n) => n.key === key)) {
      this._ruleNodes = this._ruleNodes.map((n) => (n.key === key ? { ...n, ...changes } : n));
    }
  }

  /**
   * Finds what the editor holds of a rule.
   * @param target What the rule is about.
   * @returns The entries and their stamp, or null when nothing is known about it.
   */
  #findRule(target: string): StoredRule | null {
    return parseTargetKey(target).contentTypeKey === null
      ? this.#findNode(target)
      : (this._typeRules.find((rule) => rule.target === target) ?? null);
  }

  /**
   * Immutably updates what the editor holds of a rule.
   * @param target What the rule is about.
   * @param changes The fields to replace.
   */
  #updateRule(target: string, changes: Partial<StoredRule>): void {
    if (parseTargetKey(target).contentTypeKey === null) this.#updateNode(target, changes);
    else this._typeRules = this._typeRules.map((rule) => (rule.target === target ? { ...rule, ...changes } : rule));
  }

  /**
   * Whether the editor holds something of the user's for a rule that must not be thrown away.
   * @param target What the rule is about. The key of a page means its general rule.
   * @returns `true` if it has an unsaved change or a flagged cell.
   */
  #holdsWork(target: string): boolean {
    return this._pendingChanges.has(target) || [...this._conflicts].some((cell) => cell.startsWith(`${target}|`));
  }

  /** Every target with an unsaved change or a flagged cell. */
  get #targetsWithWork(): string[] {
    return [...this._pendingChanges.keys(), ...[...this._conflicts].map((cell) => cell.split('|')[0]!)];
  }

  /**
   * Whether the editor holds something of the user's for any rule of a page.
   * @param nodeKey The local key of the page.
   * @returns `true` if one of its rules has an unsaved change or a flagged cell.
   */
  #pageHoldsWork(nodeKey: string): boolean {
    return this.#targetsWithWork.some((target) => parseTargetKey(target).nodeKey === nodeKey);
  }

  /**
   * The pages that have to be read whatever is on screen: the ones holding unsaved work and the one that is
   * open. Not the virtual root, which is always read.
   * @returns The keys.
   */
  #neededKeys(): Set<string> {
    const keys = new Set(this.#targetsWithWork.map((target) => parseTargetKey(target).nodeKey));
    if (this.#openNodeKey) keys.add(this.#openNodeKey);
    keys.delete(VIRTUAL_ROOT_LOCAL_KEY);
    return keys;
  }

  /**
   * Switches between the whole tree and only the pages with rules. Unsaved changes stay.
   * @param onlyWithRules Whether to show only the pages with rules.
   */
  async #switchView(onlyWithRules: boolean): Promise<void> {
    if (this._saving || this._switching) {
      // Puts the toggle back where it was.
      this.requestUpdate();
      return;
    }
    this._switching = true;
    this._wantsOnlyWithRules = onlyWithRules;
    await this.#liveEvents.refresh();
    // Still the old view if the read failed. What went wrong is on screen through `_error`. Not when another
    // user group is being loaded meanwhile: that load fetches the view asked for here.
    if (!this._loading) this._wantsOnlyWithRules = this._onlyWithRules;
    this._switching = false;
    this.#rememberSelection();
  }

  // ── Permissions of one page ─────────────────────────────────────────────

  /**
   * Opens the sidebar with all rules of a page, each permission starting from its unsaved value if it has one
   * and its stored value otherwise.
   *
   * What is stored goes along, so that the sidebar can tell when somebody else changes it. For a flagged
   * cell it is left out: the entries held here are from before the other person's write.
   * @param node The page.
   * @param verb The permission to start at, or null for the first one.
   * @param target The rule to start with; the general one unless said otherwise.
   * @param added A rule that is only being added now, and so is not among those of the page yet.
   */
  #openRules(node: TreeNode, verb: string | null, target = node.key, added: TypeRule | null = null): void {
    // A save in flight is about to replace what is stored with the user's own edits. A sidebar open at that
    // moment would report them as somebody else's change, and an edit made in it would be thrown away when
    // the save clears the pending ones.
    if (this._saving || !this._selectedRole) return;

    this.#openNodeKey = node.key;
    const isVirtualRoot = node.key === VIRTUAL_ROOT_LOCAL_KEY;
    const typeRules = typeRulesOf(includeAddedRule(this.#shownTypeRules(node.key), added), node.key);
    this.#sidebarRules = new Map(typeRules.map((rule) => [rule.target, rule]));

    this._sidebar.open({
      headline: this.#localize.term('uap_rulesHeadline', this._selectedRole.name),
      nodeName: isVirtualRoot ? this.#localize.term('uap_contentRoot') : node.name,
      nodePath: this.#namesAbove(node.key),
      icon: node.icon ?? 'icon-document',
      listTitle: isVirtualRoot
        ? this.#localize.term('uap_rulesForEveryPage')
        : this.#localize.term('uap_rulesOnPage', node.name),
      addLabel: this.#localize.term('uap_rulesAddType'),
      verbs: this._verbs,
      targets: [
        this.#generalTarget(node),
        ...typeRules.map((rule) => this.#typeTarget(node, rule)),
      ],
      startTarget: target,
      focusVerb: verb,
    });
  }

  /**
   * Describes the general rule of a page for the sidebar.
   * @param node The page, or the default row.
   * @returns The rule.
   */
  #generalTarget(node: TreeNode): RuleTarget {
    const isVirtualRoot = node.key === VIRTUAL_ROOT_LOCAL_KEY;
    const notSetText = this.#localize.term(isVirtualRoot ? 'uap_rulesNotSetDefaultText' : 'uap_rulesNotSetText');
    return {
      target: node.key,
      label: this.#localize.term('uap_rulesAllTypes'),
      icon: ALL_TYPES_ICON,
      text: this.#localize.term(isVirtualRoot ? 'uap_defaultsText' : 'uap_rulesText'),
      surface: 'node',
      nodeLabel: this.#localize.term(isVirtualRoot ? 'uap_rulesEverywhere' : 'uap_rulesThisNode'),
      nodeHelp: this.#localize.term('uap_rulesMeans', this.#localize.term('uap_rulesNotSet'), notSetText),
      belowLabel: this.#localize.term('uap_rulesBelow'),
      belowHelp: this.#localize.term('uap_rulesSameText'),
      sameLabel: this.#localize.term('uap_rulesSame'),
      removeLabel: isVirtualRoot ? '' : this.#localize.term('uap_rulesRemove'),
      removeAmongLabel: isVirtualRoot ? '' : this.#localize.term('uap_rulesRemoveAllTypes'),
      seeds: this.#seedsOf(node.key, node.entries, { ...PAGE_LAYOUT, isVirtualRoot }),
    };
  }

  /**
   * Describes a rule for one document type for the sidebar.
   * @param node The page it is on, or the default row.
   * @param rule The rule.
   * @returns The rule.
   */
  #typeTarget(node: TreeNode, rule: TypeRule): RuleTarget {
    const isVirtualRoot = node.key === VIRTUAL_ROOT_LOCAL_KEY;
    return {
      target: rule.target,
      label: this.#localize.term('uap_rulesOnlyType', rule.name),
      icon: rule.icon ?? TYPE_ICON,
      text: isVirtualRoot
        ? this.#localize.term('uap_rulesTypeDefaultText', rule.name)
        : this.#localize.term('uap_rulesTypeText', rule.name, node.name),
      surface: 'type',
      nodeLabel: this.#localize.term('uap_rulesPagesOfType', rule.name),
      nodeHelp: this.#localize.term('uap_rulesTypeNotSetText', rule.name),
      belowLabel: '',
      belowHelp: '',
      sameLabel: '',
      removeLabel: this.#localize.term('uap_rulesRemoveType', rule.name),
      seeds: this.#seedsOf(rule.target, rule.entries, this.#typeLayout(node.key)),
      verbHelp: { [CREATE_VERB]: this.#localize.term('uap_rulesTypeCreateText', rule.name) },
      notApplicableHelp: Object.fromEntries(
        this._verbs
          .filter((v) => !canLimitToType(v.verb))
          .map((v) => [v.verb, this.#localize.term('uap_rulesTypeSortText')]),
      ),
    };
  }

  /**
   * A rule for one document type never covers the page it is on, so there is nothing to choose for that.
   * @param nodeKey The local key of the page.
   * @returns The layout of its cells.
   */
  #typeLayout(nodeKey: string): ScopeLayout {
    return { isVirtualRoot: nodeKey === VIRTUAL_ROOT_LOCAL_KEY, nodeApplicable: false, descApplicable: true };
  }

  /**
   * What the sidebar starts from for the permissions of one rule.
   * @param target What the rule is about.
   * @param entries The entries the editor holds as stored.
   * @param layout Which sides the permissions have.
   * @returns One seed per permission that applies.
   */
  #seedsOf(target: string, entries: PermissionEntry[], layout: ScopeLayout): RuleTarget['seeds'] {
    const pending = this._pendingChanges.get(target);
    const isGeneral = parseTargetKey(target).contentTypeKey === null;
    return this._verbs
      .filter((v) => isGeneral || canLimitToType(v.verb))
      .map((v) => ({
        verb: v.verb,
        layout,
        current: this.#getCellEntries(target, entries, v.verb),
        stored: this._conflicts.has(`${target}|${v.verb}`) ? undefined : this.#cellOf(entries, v.verb),
        pending: pending?.has(v.verb) ?? false,
      }));
  }

  /**
   * Tells the open sidebar what is stored now for every rule of its page. A rule somebody else added appears in
   * its list, and one they removed is reported as having nothing set.
   * @param fresh What was just read.
   */
  #updateSidebar(fresh: FreshTree): void {
    const nodeKey = this.#openNodeKey;
    const node = nodeKey === null ? null : this.#findNode(nodeKey);
    const general = nodeKey === null ? undefined : fresh.nodes.get(nodeKey);
    // Not read: the sidebar is closed, or the page is gone.
    if (nodeKey === null || !node || !general) return;

    const cells = (entries: PermissionEntry[]): Map<string, CellEntry[]> =>
      new Map(this._verbs.map((v) => [v.verb, this.#cellOf(entries, v.verb)]));
    const typeRules = typeRulesOf(fresh.typeRules, nodeKey);
    for (const rule of typeRules) this.#sidebarRules.set(rule.target, rule);
    this._sidebar.updateStored(
      new Map([[nodeKey, cells(general.entries)], ...typeRules.map((rule) => [rule.target, cells(rule.entries)] as const)]),
      typeRules.map((rule) => this.#typeTarget(node, rule)),
    );
  }

  /**
   * Lets the user pick a document type for a new rule, with Umbraco's own picker.
   * @param nodeKey The local key of the page the rule is for.
   * @param taken The targets that have a rule there already; their types can't be picked.
   * @returns The rule, with nothing set unless it turns out to be stored; null when nothing was picked.
   */
  async #pickTypeRule(nodeKey: string, taken: ReadonlyArray<string>): Promise<TypeRule | null> {
    const picked = await umbOpenModal(this, UMB_DOCUMENT_TYPE_PICKER_MODAL, {
      data: {
        hideTreeRoot: true,
        pickableFilter: (item) => !item.isFolder && item.isElement === false && !taken.includes(targetKey(nodeKey, item.unique)),
      },
    }).catch(() => undefined);
    const key = picked?.selection?.[0];
    if (!key) return null;

    const target = targetKey(nodeKey, key);
    const known = this._typeRules.find((rule) => rule.target === target);
    if (known) return known;
    try {
      const type = (await getDocTypes()).find((t) => t.key.toLowerCase() === key.toLowerCase());
      return type ? newTypeRule(nodeKey, type) : null;
    } catch (err) {
      this.#notificationContext?.peek('danger', { data: { message: describeError(err) } });
      return null;
    }
  }

  /**
   * Adds a rule for a document type to the page that is open in the sidebar.
   * @param e The event, with the rules that are there already.
   */
  async #addTypeRule(e: CustomEvent<UapRulesAddDetail>): Promise<void> {
    const nodeKey = this.#openNodeKey;
    if (nodeKey === null) return;
    const rule = await this.#pickTypeRule(nodeKey, e.detail.targets);
    const node = this.#findNode(nodeKey);
    // Closed meanwhile.
    if (!rule || !node || this.#openNodeKey !== nodeKey) return;
    this.#sidebarRules.set(rule.target, rule);
    this._sidebar.addTarget(this.#typeTarget(node, rule));
  }

  /** Adds a rule for a document type to the default permissions: first the type, then the sidebar. */
  async #addDefaultTypeRule(): Promise<void> {
    if (this._saving) return;
    const roleAlias = this._selectedRole?.alias;
    const taken = this.#shownTypeRules(VIRTUAL_ROOT_LOCAL_KEY).map((rule) => rule.target);
    const rule = await this.#pickTypeRule(VIRTUAL_ROOT_LOCAL_KEY, taken);
    const node = this.#findNode(VIRTUAL_ROOT_LOCAL_KEY);
    if (!rule || !node || this._selectedRole?.alias !== roleAlias) return;
    this.#openRules(node, null, rule.target, rule);
  }

  /**
   * The names of the pages above a page, from whichever view knows them.
   * @param key The local key of the page.
   * @returns The names, from the top down.
   */
  #namesAbove(key: string): string[] {
    const path = findPath(this._treeNodes, key);
    if (path) return path.slice(0, -1).map((n) => n.name);

    const names: string[] = [];
    const byKey = new Map(this._ruleNodes.map((n) => [n.key, n]));
    for (let node = byKey.get(byKey.get(key)?.parentKey ?? ''); node; node = byKey.get(node.parentKey ?? '')) {
      names.unshift(node.name);
    }
    return names;
  }

  /**
   * Opens a page by key, for a page row that only shows the way to another one.
   * @param key The local key of the page.
   */
  #openRulesByKey(key: string): void {
    const node = this.#findNode(key);
    if (node) this.#openRules(node, null);
  }

  /**
   * Lets the user pick the page for a new rule with Umbraco's own page picker, then opens it.
   *
   * The page can be anywhere in the tree, loaded or not. Marking it as open first makes the refresh read it,
   * along with the pages above it.
   */
  async #addRule(): Promise<void> {
    if (this._saving) return;
    const picked = await umbOpenModal(this, UMB_DOCUMENT_PICKER_MODAL, { data: { hideTreeRoot: true } })
      .catch(() => undefined);
    const key = picked?.selection?.[0];
    if (!key) return;

    const roleAlias = this._selectedRole?.alias;
    this.#openNodeKey = key;
    await this.#liveEvents.refresh();
    // The grid stayed usable meanwhile, and another page was opened. That one goes first.
    if (this.#openNodeKey !== key) return;

    // What is known about the page only counts if that read landed, for the user group it was asked for. After
    // a failed one the tree may still hold another group's permissions for it.
    const isCurrent = this._selectedRole?.alias === roleAlias && this._refreshPhase !== 'failed'
      && !this._saving && !this._loading;
    const node = this.#findNode(key);
    if (node && isCurrent) {
      this.#openRules(node, null);
      return;
    }
    this.#openNodeKey = null;
    if (!node && isCurrent) {
      this.#notificationContext?.peek('warning', { data: { message: this.#localize.term('uap_rulesUnavailable') } });
    }
  }

  /**
   * Handles `uap-rules-apply` from the sidebar: records every changed permission of the open page as a
   * pending change of its rule, unless it is what is already stored. See {@link judgeApply} for why such a no-op
   * must not be recorded.
   * @param e The apply event carrying, per rule and permission, the composed entries and what the sidebar knew
   * to be stored.
   */
  #handleRulesApply(e: CustomEvent<UapRulesApplyDetail>): void {
    const next = new Map(this._pendingChanges);
    const settled: string[] = [];

    for (const { target, changes } of e.detail.rules) {
      // Looked up afresh rather than remembered from when the sidebar opened, which may be outdated.
      const storedEntries = this.#findRule(target)?.entries ?? [];
      const ruleChanges: PendingRuleChanges = new Map(next.get(target) ?? []);

      for (const { verb, entries, stored } of changes) {
        const cell = `${target}|${verb}`;
        const verdict = judgeApply({
          applied: entries,
          baseline: this.#cellOf(storedEntries, verb),
          stored,
          flagged: this._conflicts.has(cell),
        });
        if (verdict === 'record') ruleChanges.set(verb, entries);
        else ruleChanges.delete(verb);
        if (verdict === 'resolve') settled.push(cell);
      }

      if (ruleChanges.size === 0) {
        next.delete(target);
        continue;
      }
      next.set(target, ruleChanges);
      const typeRule = this.#sidebarRules.get(target);
      if (typeRule) this._typeRules = includeTypeRule(this._typeRules, typeRule);
    }

    this._pendingChanges = next;
    if (settled.length > 0) this.#resolveFlags(settled);
  }

  /**
   * Takes the flag off cells, after the user settled on the value that is stored, and re-reads the server.
   * The re-read is needed for the reason given on `#loadStoredForConflicts`: the cells' baselines and their
   * page's concurrency stamp were held back while they were flagged.
   * @param cells The flags' keys.
   */
  #resolveFlags(cells: ReadonlyArray<string>): void {
    const next = new Set(this._conflicts);
    for (const cell of cells) next.delete(cell);
    this._conflicts = next;
    void this.#liveEvents.refresh();
  }

  // ── Live reconciliation ─────────────────────────────────────────────────

  /**
   * Refetches the stored values and works out, node by node and verb by verb, what a live
   * change means for an editor holding unsaved work.
   *
   * The decision itself is delegated to the pure, unit-tested `reconcileNode` — this method's
   * job is only to fetch, translate the shapes it needs, and apply what comes back. Cells the
   * user has not touched take the server's value silently — there is nothing of theirs to lose,
   * and leaving them stale would show two vintages of data in one grid. Cells where both sides
   * moved are flagged, and nothing else happens to them: the pending map is never written over
   * here, only ever by an explicit choice afterwards.
   *
   * What is written back is always `reconcileNode`'s `nextBase`, never the raw server response:
   * a conflicted verb must keep the entries it had, or the next pass would read it as unchanged
   * and the flag would silently stop meaning anything.
   *
   * Cancellable and role-guarded like the other loaders in this file: the fetch is assigned to
   * `#loadAbortController` (so a role switch or a cleared selection cancels it, and it cancels
   * them), and the selected user group's alias is captured once up front and checked again after
   * the one await this method makes. Without that, switching user group mid-fetch would let a
   * response for the *new* group land on the *old* group's tree and conflict state.
   * @returns A promise that resolves when the pass is done and rejects if the fetch failed, so
   * the refresh control does not claim the data was updated.
   */
  async #reconcileWithServer(): Promise<void> {
    // Without the list of permissions there are no columns. If it failed to load, refreshing tries again.
    if (this._verbs.length === 0 && !(await this.#loadMeta())) throw new Error(this._error ?? undefined);
    if (!this._selectedRole) return;
    // No tree while loading: the load that builds it is still in flight, and going on would abort it. No tree
    // otherwise: the last load failed, and refreshing is how to get out of that.
    if (this._treeNodes.length === 0) {
      if (this._loading) return;
      await this.#loadTree();
      // Rethrown so the refresh control does not claim the data was updated.
      if (this._error) throw new Error(this._error);
      return;
    }
    const roleAlias = this._selectedRole.alias;

    this.#loadAbortController?.abort();
    const controller = new AbortController();
    this.#loadAbortController = controller;
    // Expanding fetches these again. What the user is working on is kept, and refreshed below.
    this._treeNodes = pruneCollapsedChildren(this._treeNodes, (key) => this.#pageHoldsWork(key));

    try {
      const fresh = await this.#fetchFreshTree(roleAlias, controller.signal);
      // Work on a rule that isn't stored: it is new, somebody removed it, or its document type was deleted.
      const stored = new Set(fresh.typeRules.map((rule) => rule.target));
      const types = this._typeRules.some((rule) => !stored.has(rule.target) && this.#holdsWork(rule.target))
        ? await getDocTypes(controller.signal)
        : null;
      // Last, so that nothing can be opened between this and what follows.
      await readNeeded({
        needed: () => this.#neededKeys(),
        nodes: fresh.nodes,
        asked: fresh.asked,
        read: async (keys) => {
          for (const n of await getNodesWithRules(roleAlias, keys, controller.signal)) {
            if (keys.includes(n.key)) fresh.nodes.set(n.key, { entries: n.entries, stamp: n.stamp });
          }
        },
      });
      // `_saving` too: a tree read that finished after the save began may predate its write, and
      // would be reconciled against as if it were somebody else's change.
      if (controller.signal.aborted || this._selectedRole?.alias !== roleAlias || this._saving) return;

      if (types) this.#dropWorkOnDeletedTypes(types);

      // Starts from what is already flagged and only ever grows: a flag is removed by the user
      // acting on it, never by a later pass that happens to read the cell as unchanged.
      const conflicts = new Set(this._conflicts);

      // A failure before this one, if any, has been made up for.
      this._error = null;
      this.#valuesOf = roleAlias;
      if (fresh.ruleNodes) this._ruleNodes = this.#adoptRuleNodes(fresh.ruleNodes);
      this._onlyWithRules = fresh.ruleNodes !== null;

      // The open sidebar has to hear about changes to its own page: the baselines adopted below would
      // otherwise make overwriting one look like an ordinary edit.
      this.#updateSidebar(fresh);
      this._typeRules = adoptTypeRules(fresh.typeRules, this._typeRules, (target) => this.#holdsWork(target));

      for (const node of this.#loadedNodes()) {
        const theirs = fresh.nodes.get(node.key);
        // Not fetched this pass: a node the view on screen does not show. Switching views refreshes it.
        if (theirs) this.#reconcileRule(node.key, node.entries, theirs, roleAlias, conflicts);
      }
      const freshRules = new Map(fresh.typeRules.map((rule) => [rule.target, rule]));
      for (const rule of this._typeRules) {
        // Every rule for a document type was read, so one that isn't there has nothing stored: somebody
        // removed it, or the user has only just added it.
        const theirs = freshRules.get(rule.target) ?? { entries: [], stamp: EMPTY_SET_STAMP };
        this.#reconcileRule(rule.target, rule.entries, theirs, roleAlias, conflicts);
      }

      if (controller.signal.aborted || this._selectedRole?.alias !== roleAlias || this._saving) return;

      this.#adoptConflicts(conflicts);
    } catch (err) {
      if (controller.signal.aborted) return;
      this._error = describeError(err);
      if (this._loading || this.#valuesOf !== roleAlias) {
        // This pass took over from a load that was replacing what is in the tree: another group's values, or
        // those from before a save, which by now have the stamp from after it. The next save on such a page
        // would be accepted and undo things. Better no grid.
        this._treeNodes = [];
        this._ruleNodes = [];
        this._typeRules = [];
      }
      // Rethrown so the refresh control does not claim the data was updated.
      throw err;
    } finally {
      // This pass aborted whatever load was running when it started, and that load's own `finally`
      // skips clearing the loader for exactly that reason, so it has to be cleared here.
      if (!controller.signal.aborted) this._loading = false;
    }
  }

  /**
   * Lets go of unsaved work on a rule for a document type that was deleted, and says so. It can't be saved any
   * more, and the server would refuse everything else in the save along with it.
   * @param types The document types there are.
   */
  #dropWorkOnDeletedTypes(types: ReadonlyArray<{ key: string }>): void {
    const gone = workOnDeletedTypes(this._typeRules, types.map((type) => type.key), (target) => this.#holdsWork(target));
    if (gone.length === 0) return;

    const targets = new Set(gone.map((rule) => rule.target));
    this._pendingChanges = new Map([...this._pendingChanges].filter(([target]) => !targets.has(target)));
    this._conflicts = new Set([...this._conflicts].filter((cell) => !targets.has(cell.split('|')[0]!)));
    this._typeRules = this._typeRules.filter((rule) => !targets.has(rule.target));
    for (const name of new Set(gone.map((rule) => rule.name))) {
      this.#notificationContext?.peek('warning', { data: { message: this.#localize.term('uap_rulesTypeGone', name) } });
    }
  }

  /**
   * Compares one rule the editor holds with what is stored for it now, and takes over what is not in dispute.
   * @param target What the rule is about.
   * @param held The entries the editor holds, from before this read.
   * @param stored What is stored now.
   * @param roleAlias The user group.
   * @param conflicts The flagged cells, to which any new one is added.
   */
  #reconcileRule(
    target: string,
    held: PermissionEntry[],
    stored: StoredRule,
    roleAlias: string,
    conflicts: Set<string>,
  ): void {
    const pendingForRule = this._pendingChanges.get(target);

    const base = new Map<string, ReadonlyArray<CellEntry>>();
    const theirs = new Map<string, ReadonlyArray<CellEntry>>();
    for (const verbInfo of this._verbs) {
      base.set(verbInfo.verb, this.#cellOf(held, verbInfo.verb));
      theirs.set(verbInfo.verb, this.#cellOf(stored.entries, verbInfo.verb));
    }
    const pending = pendingForRule
      ? new Map<string, ReadonlyArray<CellEntry>>(
          [...pendingForRule].map(([verb, entries]) => [
            verb,
            entries.map((p) => ({ state: p.state, scope: p.scope, isPriorityOverride: p.isPriorityOverride })),
          ]),
        )
      : undefined;

    const flaggedPrefix = `${target}|`;
    const alreadyFlagged = new Set<string>();
    for (const cell of this._conflicts) {
      if (cell.startsWith(flaggedPrefix)) alreadyFlagged.add(cell.slice(flaggedPrefix.length));
    }

    const result = reconcileNode({ base, pending, theirs, conflicted: alreadyFlagged });
    for (const verb of result.conflictedVerbs) {
      conflicts.add(`${target}|${verb}`);
    }

    // Rebuilt from the per-verb merge: a conflicted verb keeps the entries it had before
    // this event (what the next pass needs as `base`, so the same disagreement is not lost
    // the moment an unrelated node fires the next event); a clean verb takes the fresh ones.
    const { nodeKey } = parseTargetKey(target);
    const entries = this.#entriesFromNextBase(this.#apiKeyOf(nodeKey), roleAlias, result.nextBase, stored.entries);

    // A rule with a flagged verb keeps the stamp it has. Adopting the server's would let the
    // next save for that rule sail through the concurrency check on a value nobody has agreed
    // to overwrite. Nothing remembers the stamp that was skipped: resolving the conflict
    // re-reads the server (see `#loadStoredForConflicts`), which supplies a current one.
    this.#updateRule(target, result.adoptStamp ? { entries, stamp: stored.stamp } : { entries });
  }

  /**
   * The key the server knows a page by.
   * @param nodeKey The local key.
   * @returns The same key, but for the virtual root.
   */
  #apiKeyOf(nodeKey: string): string {
    return nodeKey === VIRTUAL_ROOT_LOCAL_KEY ? VIRTUAL_ROOT_NODE_KEY : nodeKey;
  }

  /**
   * The key the editor knows a page by; the inverse of `#apiKeyOf`.
   * @param nodeKey The key as the server gives it.
   * @returns The local key.
   */
  #localKeyOf(nodeKey: string): string {
    return nodeKey === VIRTUAL_ROOT_NODE_KEY ? VIRTUAL_ROOT_LOCAL_KEY : nodeKey;
  }

  /**
   * Reads every rule for one document type of a user group. Part of every read of the server: a grid that
   * silently lacked rules would be wrong, so when this fails the whole read does.
   * @param roleAlias The user group.
   * @param signal Aborts the read.
   * @returns The rules.
   */
  async #readTypeRules(roleAlias: string, signal: AbortSignal): Promise<TypeRule[]> {
    const rules = await getContentTypeRules(roleAlias, signal);
    return rules.map((rule) => {
      const nodeKey = this.#localKeyOf(rule.nodeKey);
      return { ...rule, nodeKey, target: targetKey(nodeKey, rule.contentTypeKey) };
    });
  }

  /**
   * Adopts the flagged-cell set a reconcile pass just computed, without disturbing what is
   * already on screen. The set is a superset of the previous one by construction (flags are
   * sticky), so this only ever adds.
   *
   * A pass that finds exactly the cells already flagged leaves the state alone: swapping in an
   * equal set would re-render the grid and, worse, bring back a banner the person had dismissed
   * for those very cells. The banner returns only when a pass flags a cell that was not flagged
   * before, which is genuinely new news.
   * @param next The previous flags plus any this pass found, keyed `target|verb`.
   */
  #adoptConflicts(next: Set<string>): void {
    const previous = this._conflicts;
    const unchanged = next.size === previous.size && [...next].every((c) => previous.has(c));
    if (unchanged) return;
    if ([...next].some((c) => !previous.has(c))) this._bannerDismissed = false;
    this._conflicts = next;
  }

  /**
   * Takes over a fresh list of the pages with rules. Only which pages there are: a page the editor knows
   * keeps the entries and stamp it holds, because comparing those with the fresh ones is what tells whether
   * somebody else changed something. The caller does that next.
   * @param fresh The pages as just read.
   * @returns The new list.
   */
  #adoptRuleNodes(fresh: RuleTreeNode[]): RuleTreeNode[] {
    const needed = this.#neededKeys();
    // A page that is only in the tree so far, with the way to it, in the shape of this list.
    const fromTree = [...needed].flatMap((key) =>
      (findPath(this._treeNodes, key) ?? []).map((n, i, path) => ({ ...n, parentKey: path[i - 1]?.key ?? null })));
    const listed = new Set(this._ruleNodes.map((n) => n.key));
    const known = [...this._ruleNodes, ...fromTree.filter((n) => !listed.has(n.key))];

    return keepHeld(retainNodes(fresh, known, needed), (key) => this.#findNode(key));
  }

  /**
   * Fetches what is stored now for the nodes on screen, and for every node the editor can't do without
   * wherever it is. Batched: one call for the virtual root, one for the root level and one per parent whose
   * children are loaded, or a single one for the pages with rules. Plus one for all rules for a document type.
   * Never one call per node.
   * @param roleAlias The user group to fetch for.
   * @param signal Aborts the fetch when the load it belongs to is superseded.
   * @returns What was read.
   */
  async #fetchFreshTree(roleAlias: string, signal: AbortSignal): Promise<FreshTree> {
    const nodes = new Map<string, StoredRule>();
    const add = (read: ReadonlyArray<TreeNode>): void => {
      for (const n of read) nodes.set(n.key, { entries: n.entries, stamp: n.stamp });
    };

    if (this._wantsOnlyWithRules) {
      const asked = [...this.#neededKeys()];
      const [virtualResult, ruleNodes, typeRules] = await Promise.all([
        getPermissionsWithStamp(VIRTUAL_ROOT_NODE_KEY, roleAlias, signal),
        getNodesWithRules(roleAlias, asked, signal),
        this.#readTypeRules(roleAlias, signal),
      ]);
      nodes.set(VIRTUAL_ROOT_LOCAL_KEY, virtualResult);
      add(ruleNodes);
      return { nodes, ruleNodes, typeRules, asked };
    }

    const [virtualResult, rootNodes, typeRules] = await Promise.all([
      getPermissionsWithStamp(VIRTUAL_ROOT_NODE_KEY, roleAlias, signal),
      getTreeRoot(roleAlias, signal),
      this.#readTypeRules(roleAlias, signal),
    ]);
    nodes.set(VIRTUAL_ROOT_LOCAL_KEY, virtualResult);
    add(rootNodes);
    await this.#fetchFreshChildren(this._treeNodes, roleAlias, signal, add);

    // Work on a page the tree has not loaded, because it was done in the other view.
    const missing = [...this.#neededKeys()].filter((key) => !nodes.has(key));
    if (missing.length > 0) {
      const read = await getNodesWithRules(roleAlias, missing, signal);
      add(read.filter((n) => missing.includes(n.key)));
    }
    return { nodes, ruleNodes: null, typeRules, asked: missing };
  }

  /**
   * Recursive companion to `#fetchFreshTree`: one `getTreeChildren` call per parent whose children are
   * loaded. Collapsed ones too: after pruning, those are only there because they hold unsaved work.
   * @param nodes The nodes to walk.
   * @param roleAlias The user group to fetch for.
   * @param signal Aborts the fetch when the load it belongs to is superseded.
   * @param add Takes in the nodes of one level.
   */
  async #fetchFreshChildren(
    nodes: TreeNodeState[],
    roleAlias: string,
    signal: AbortSignal,
    add: (read: ReadonlyArray<TreeNode>) => void,
  ): Promise<void> {
    for (const node of nodes) {
      if (!node.children) continue;
      add(await getTreeChildren(node.key, roleAlias, signal));
      await this.#fetchFreshChildren(node.children, roleAlias, signal, add);
    }
  }

  /**
   * Flattens a per-verb `nextBase` merge (as `reconcileNode` returns it) back into the flat
   * entry list `TreeNodeState.entries` holds. The synthesised `id` is display-only, the same
   * convention the rest of this file uses when it fabricates entries client-side.
   *
   * Entries for verbs the grid has no column for are carried over from the fresh read rather than
   * dropped. `nextBase` only knows the verbs in `_verbs`, and a save rebuilds a node's whole entry
   * list from `node.entries`, so an entry lost here would be deleted from the server by the next
   * save of a node the user never touched that verb on.
   * @param nodeKey The API node key (real key, or `VIRTUAL_ROOT_NODE_KEY`).
   * @param roleAlias The user group these entries belong to.
   * @param nextBase The per-verb entries to flatten.
   * @param freshEntries The node's freshly-read entries, the source for verbs `nextBase` lacks.
   * @returns The flat entry list.
   */
  #entriesFromNextBase(
    nodeKey: string,
    roleAlias: string,
    nextBase: ReadonlyMap<string, ReadonlyArray<CellEntry>>,
    freshEntries: ReadonlyArray<PermissionEntry>,
  ): PermissionEntry[] {
    const result: PermissionEntry[] = [];
    for (const [verb, cellEntries] of nextBase) {
      for (const e of cellEntries) {
        result.push({
          id: `${nodeKey}-${verb}-${result.length}`,
          nodeKey,
          roleAlias,
          verb,
          state: e.state,
          scope: e.scope,
          isPriorityOverride: e.isPriorityOverride,
        });
      }
    }
    for (const e of freshEntries) {
      if (!nextBase.has(e.verb)) result.push(e);
    }
    return result;
  }

  /**
   * Reduces a node's stored entries for one verb to the fields a comparison cares about.
   * @param entries The node's entries.
   * @param verb The verb to extract.
   * @returns The cell's entries.
   */
  #cellOf(entries: PermissionEntry[], verb: string): CellEntry[] {
    return entries
      .filter((e) => e.verb === verb)
      .map((e) => ({ state: e.state, scope: e.scope, isPriorityOverride: e.isPriorityOverride }));
  }

  /**
   * Walks the loaded tree depth-first.
   *
   * Recursive and private: the return type is annotated explicitly, otherwise TypeScript infers
   * `any` for a recursive private method (CLAUDE.md #4).
   * @param nodes The nodes to walk.
   * @returns Every loaded node, parents before children.
   */
  #flattenNodes(nodes: TreeNodeState[]): TreeNodeState[] {
    const out: TreeNodeState[] = [];
    for (const node of nodes) {
      out.push(node);
      if (node.children?.length) out.push(...this.#flattenNodes(node.children));
    }
    return out;
  }

  /**
   * Every node either view has loaded, each once.
   * @returns The nodes.
   */
  #loadedNodes(): TreeNode[] {
    const inTree = this.#flattenNodes(this._treeNodes);
    const keys = new Set(inTree.map((n) => n.key));
    return [...inTree, ...this._ruleNodes.filter((n) => !keys.has(n.key))];
  }

  /**
   * Resolves every currently-flagged cell to its stored value, keeping every other pending
   * change untouched, then re-reads the server so the grid actually shows that stored value.
   *
   * Scoped to the flagged cells on purpose. Discarding everything would be simpler and would
   * throw away edits elsewhere in the tree that nobody is contesting — which is the outcome this
   * whole feature exists to avoid.
   *
   * THE RE-READ IS NOT OPTIONAL — do not remove it as a redundant round trip. A conflicted verb's
   * baseline is deliberately frozen (see `reconcileNode`): `node.entries` for that verb still holds
   * the value from *before* the other person's write, and the node's stamp was held back to match.
   * Dropping the pending change only removes the user's edit; it does not make the entries current.
   * Without the re-read the cell keeps showing the pre-conflict value, and — if anything were to
   * advance the stamp without the entries — `#saveChanges`, which builds its request from
   * `node.entries` plus pending changes, would send that stale value under a stamp the server
   * accepts. The other person's change would be silently reverted: no 409, no dialog, nothing to
   * notice.
   *
   * The re-read fetches entries and stamp in the same response, so they cannot disagree. It goes
   * through the live-event controller, exactly as the manual refresh control does, which runs
   * `#reconcileWithServer`. That matters: a plain reload replaces every node's baseline, and
   * for a cell the user is still editing that would quietly absorb somebody else's write that had
   * landed but not yet been reconciled — the pending change would then overwrite it under a fresh
   * stamp. Reconciling compares first and only adopts what is not in dispute. It also queues
   * behind any run already in flight instead of aborting it.
   *
   * Until that read lands, the nodes still hold their old stamp, so a save made in the meantime is
   * refused by the server rather than written stale.
   *
   * Used for both the banner's "Load stored values" and the save-time conflict dialog's, so the
   * two cannot end in different states.
   */
  #loadStoredForConflicts(): void {
    const next = new Map(this._pendingChanges);

    for (const cell of this._conflicts) {
      const [target, verb] = cell.split('|');
      const forRule = next.get(target!);
      if (!forRule) continue;
      forRule.delete(verb!);
      if (forRule.size === 0) next.delete(target!);
    }

    this._pendingChanges = next;
    this.#resetLiveState();
    void this.#liveEvents.refresh();
  }

  // ── Save ─────────────────────────────────────────────────────────────────

  /**
   * Writes every pending change in one all-or-nothing request, and stops to ask if the stored
   * values moved since this editor read them.
   *
   * One request rather than a loop of one save per node: a rejection partway through a loop would
   * leave some nodes written and some not, with nothing afterwards able to tell which.
   * @param force Whether to write through a stale stamp. Only true after the user has confirmed
   * via the conflict dialog, and the dialog's overwrite handler is the only caller that passes it.
   */
  async #saveChanges(force = false): Promise<void> {
    if (!this._pendingChanges.size || !this._selectedRole || this._saving) return;
    const roleAlias = this._selectedRole.alias;
    this._saving = true;

    try {
      // Nothing tells the editor that a document type was deleted when no rule was stored for it.
      if (this._typeRules.some((rule) => this._pendingChanges.has(rule.target))) {
        this.#dropWorkOnDeletedTypes(await getDocTypes());
        if (this._pendingChanges.size === 0) return;
      }

      const rules: SaveRule[] = [];

      for (const [target, verbChanges] of this._pendingChanges) {
        const rule = this.#findRule(target);
        if (!rule) continue;

        // Build the complete new entry list: start from stored, apply pending verb changes.
        const byVerb = new Map<string, Array<{ verb: string; state: PermissionState; scope: PermissionScope; isPriorityOverride: boolean }>>();
        for (const e of rule.entries) {
          const list = byVerb.get(e.verb) ?? [];
          list.push({ verb: e.verb, state: e.state, scope: e.scope, isPriorityOverride: e.isPriorityOverride });
          byVerb.set(e.verb, list);
        }
        for (const [verb, pending] of verbChanges) {
          if (pending.length === 0) {
            byVerb.delete(verb);
          } else {
            byVerb.set(verb, pending.map((pe) => ({
              verb,
              state: pe.state,
              scope: pe.scope,
              isPriorityOverride: pe.isPriorityOverride,
            })));
          }
        }

        // An empty stamp means the read that produced it found no ETag to report — "no stamp
        // available", not a real value. Sending it as `''` would compare as a stamp that never
        // matches; omitting it lets the server skip the check instead, same as if this node's
        // entries had never been read (see getPermissionsWithStamp's doc comment).
        const { nodeKey, contentTypeKey } = parseTargetKey(target);
        rules.push({
          nodeKey: this.#apiKeyOf(nodeKey),
          roleAlias,
          contentTypeKey,
          entries: [...byVerb.values()].flat(),
          expectedStamp: rule.stamp === '' ? undefined : rule.stamp,
        });
      }

      const result = await saveRules(rules, force);

      if (!result.ok) {
        // Not an error path. A conflict is the answer this feature exists to produce, and what
        // happens next is the user's decision, not this method's.
        this.#openConflictDialog(result.conflicts);
        return;
      }

      // Adopt the stamps the server just handed back before reloading, so the rules this save
      // touched are immediately correct even though the reload below re-derives the same thing
      // from the server a moment later.
      for (const saved of result.saved) {
        this.#updateRule(targetKey(this.#localKeyOf(saved.nodeKey), saved.contentTypeKey), { stamp: saved.stamp });
      }

      await this.#reloadPermissions();
      this._pendingChanges = new Map();
      this.#resetLiveState();
      clearEffectivePermissionCache();
      this.#notificationContext?.peek('positive', { data: { message: this.#localize.term('uap_permissionsSaved') } });
    } catch (err) {
      this.#notificationContext?.peek('danger', { data: { message: this.#localize.term('uap_saveFailed', describeError(err)) } });
    } finally {
      this._saving = false;
    }
  }

  /**
   * Turns the server's conflict list, which is per rule, into per-verb lines for the confirmation dialog,
   * flags the same cells on the grid, and opens the dialog.
   *
   * The save endpoint reports a conflict per rule — its unit of write — but the
   * dialog has to name what would be lost per verb, the granularity a person actually edited at.
   * Only verbs this editor has a pending change for become a line: `currentEntries` carries every
   * verb of that rule, most of them untouched by this save. The affected rules' entries
   * are also advanced to what the server just reported, but their stamp is left alone, exactly as
   * for a live-detected conflict — `#loadStoredForConflicts` resolves both the same way, by
   * re-reading the server rather than trusting either half of what is held here. The advanced
   * entries are what keeps a confirmed overwrite from reverting the rule's other verbs; the flags
   * set here are sticky, so the advanced baseline cannot make a later pass read the cell as clean.
   * @param conflicts The rules the server refused to overwrite.
   */
  #openConflictDialog(conflicts: SaveRuleConflict[]): void {
    const lines: UapConflictLine[] = [];
    const flagged = new Set(this._conflicts);

    for (const conflict of conflicts) {
      const nodeKey = this.#localKeyOf(conflict.nodeKey);
      const target = targetKey(nodeKey, conflict.contentTypeKey);
      const isVirtualRoot = nodeKey === VIRTUAL_ROOT_LOCAL_KEY;
      const nodeName = isVirtualRoot
        ? this.#localize.term('uap_contentRoot')
        : (this.#findNode(nodeKey)?.name ?? nodeKey);
      const type = this._typeRules.find((rule) => rule.target === target);

      this.#updateRule(target, { entries: conflict.currentEntries });

      const pending = this._pendingChanges.get(target);
      if (!pending) continue;

      const describe = (entries: ReadonlyArray<CellEntry>): string =>
        (conflict.contentTypeKey === null ? this.#describeCell(entries, isVirtualRoot) : this.#describeTypeCell(entries, nodeKey));
      for (const [verb, pendingEntries] of pending) {
        flagged.add(`${target}|${verb}`);
        const verbName = this._verbs.find((v) => v.verb === verb)?.displayName ?? verb;
        const storedForVerb = conflict.currentEntries.filter((e) => e.verb === verb);
        lines.push({
          nodeName: type ? `${nodeName} · ${this.#localize.term('uap_rulesOnlyType', type.name)}` : nodeName,
          verbName,
          stored: describe(storedForVerb),
          mine: describe(pendingEntries),
        });
      }
    }

    this._conflicts = flagged;
    this._conflictDialog.lines = lines;
    this._conflictDialog.open();
  }

  /** Closes the save-time conflict dialog without changing anything. */
  #closeConflictDialog(): void {
    this._conflictDialog.close();
  }

  /**
   * Renders a set of stored/pending entries for one verb as the short human-readable phrase the
   * conflict dialog shows for "stored" and "yours" — the same phrasing `uap-permission-scope-dialog`
   * uses for its live preview, reused here so both surfaces describe a cell the same way.
   * @param entries The cell's entries.
   * @param isVirtualRoot Whether the cell belongs to the virtual root, which has no descendant side.
   * @returns The localized description.
   */
  #describeCell(
    entries: ReadonlyArray<{ state: PermissionState; scope: PermissionScope; isPriorityOverride: boolean }>,
    isVirtualRoot: boolean,
  ): string {
    const stateLabel = (s: 'allow' | 'deny'): string =>
      s === 'allow' ? this.#localize.term('uap_allow') : this.#localize.term('uap_deny');
    const d = decomposeEntries(entries);
    const nodeState = d.nodeState;
    const descState = d.descState;

    if (isVirtualRoot) {
      return nodeState === 'inherit'
        ? this.#localize.term('uap_previewVirtualInherit')
        : this.#localize.term('uap_previewVirtualSet', stateLabel(nodeState));
    }

    if (nodeState === 'inherit' && descState === 'inherit') {
      return this.#localize.term('uap_previewBothInherit');
    }
    // Neither side is 'inherit' from here on: the both-inherit case returned above, and
    // `sameAsNode` (nodeState === descState) together with that rules it out for this branch.
    if (d.sameAsNode) {
      return this.#localize.term('uap_previewUniform', stateLabel(nodeState as 'allow' | 'deny'));
    }
    if (nodeState !== 'inherit' && descState === 'inherit') {
      return this.#localize.term('uap_previewNodeOnly', stateLabel(nodeState));
    }
    if (nodeState === 'inherit' && descState !== 'inherit') {
      return this.#localize.term('uap_previewDescOnly', stateLabel(descState));
    }
    return this.#localize.term(
      'uap_previewSplit',
      stateLabel(nodeState as 'allow' | 'deny'),
      stateLabel(descState as 'allow' | 'deny'),
    );
  }

  /**
   * The same for a rule for one document type, which has a single choice.
   * @param entries The cell's entries.
   * @param nodeKey The local key of the page the rule is on.
   * @returns The localized choice.
   */
  #describeTypeCell(entries: ReadonlyArray<CellEntry>, nodeKey: string): string {
    const layout = this.#typeLayout(nodeKey);
    return describeScopeState(
      scopeStateFromEntries(entries, layout),
      layout,
      wordedFor('type', (key, ...args) => this.#localize.term(key, ...args)),
    );
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  /**
   * Finds a node in whichever view has loaded it.
   * @param key The local key of the node to find.
   * @returns The node, or `null` when neither view knows it.
   */
  #findNode(key: string): TreeNode | null {
    return findNode(this._treeNodes, key) ?? this._ruleNodes.find((n) => n.key === key) ?? null;
  }

  /**
   * The entries a cell should currently display: its pending value if it has one, otherwise what
   * is stored.
   * @param target What the cell's rule is about.
   * @param entries The entries the editor holds as stored for that rule.
   * @param verb The verb the cell is for.
   * @returns The pending entries, or the stored entries for that verb.
   */
  #getCellEntries(target: string, entries: PermissionEntry[], verb: string): PendingVerbEntries | PermissionEntry[] {
    return this._pendingChanges.get(target)?.get(verb) ?? entries.filter((e) => e.verb === verb);
  }

  /**
   * Whether a page has a rule: something is stored for a permission the grid shows, or the user is working
   * on it. The latter also counts when it takes the last permission away, so that a change can't disappear
   * from view before it is saved.
   * @param node The page.
   * @returns `true` when it has one.
   */
  #hasRule(node: TreeNode): boolean {
    return this.#pageHoldsWork(node.key)
      || node.entries.some((e) => this._verbs.some((v) => v.verb === e.verb))
      || this.#shownTypeRules(node.key).length > 0;
  }

  /**
   * The rules for one document type to show on a page: those with something set, or that the user is working
   * on. The last one counts too when it takes the last permission away, like for the page itself.
   * @param nodeKey The local key of the page.
   * @returns The rules, by name.
   */
  #shownTypeRules(nodeKey: string): TypeRule[] {
    return typeRulesOf(this._typeRules, nodeKey).filter((rule) => rule.entries.length > 0 || this.#holdsWork(rule.target));
  }

  // ── Selection panel ──────────────────────────────────────────────────────

  /** The selector options for the selection panel: a single user-group picker, showing the current group when there is one. */
  get #selectionGroups(): UapSelectorGroup[] {
    return [
      {
        options: [
          {
            id: 'group',
            label: this.#localize.term('uap_chooseRole'),
            icon: 'icon-users',
            ...(this._selectedRole ? { selectedName: this._selectedRole.name } : {}),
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
  #renderRows(nodes: TreeNodeState[], depth: number): TemplateResult[] {
    return nodes.flatMap((node) => [
      ...this.#renderRow(node, depth),
      ...(node.expanded && node.children ? this.#renderRows(node.children, depth + 1) : []),
    ]);
  }

  /**
   * Renders a page: a row for its general rule, with its expander, icon and name, and below it one for every
   * rule for a document type. Each has one permission cell per verb.
   * @param node The node to render.
   * @param depth The nesting depth, used for indentation.
   * @param expander Whether the row makes room for an expander.
   * @returns The table rows.
   */
  #renderRow(node: TreeNode & Partial<TreeNodeState>, depth: number, expander = true): TemplateResult[] {
    const hasPending = this._pendingChanges.has(node.key);
    const hasRule = this.#hasRule(node);
    const appliesToAll = hasRule || node.key === VIRTUAL_ROOT_LOCAL_KEY;
    const typeRules = this.#shownTypeRules(node.key);
    const allTypes = this.#localize.term('uap_rulesAllTypes');
    const toggle = (e: Event): void => {
      // The row itself opens the page.
      e.stopPropagation();
      void this.#toggleExpand(node as TreeNodeState);
    };
    return [
      html`
        <tr
          class="row-open ${hasPending ? 'row-pending' : ''} ${typeRules.length > 0 ? 'more-rules' : ''}"
          @click=${() => this.#openRules(node, null)}>
          <td class="node-cell">
            <div class="node-inner" style="--depth: ${depth}">
              ${expander ? renderTreeExpander(node, (key) => this.#localize.term(key), toggle) : nothing}
              <button type="button" class="node-button" aria-label=${this.#localize.term('uap_rulesEdit', node.name)} title=${node.name}>
                <umb-icon name=${node.icon ?? 'icon-document'}></umb-icon>
                <span class="node-name">${node.name}</span>
              </button>
            </div>
          </td>
          <td class="for-cell">
            ${appliesToAll
              ? html`<div class="for-name" title=${allTypes}>
                  <umb-icon name=${ALL_TYPES_ICON}></umb-icon>
                  <span class="node-name">${allTypes}</span>
                </div>`
              : nothing}
          </td>
          ${this._verbs.map((v) => this.#renderCell(node, v.verb, hasRule))}
        </tr>
      `,
      ...typeRules.map((rule, i) => this.#renderTypeRow(node, rule, i < typeRules.length - 1)),
    ];
  }

  /**
   * Renders the row of a rule for one document type. It has nothing in the page column, so that it can't be
   * taken for a page.
   * @param node The page the rule is on.
   * @param rule The rule.
   * @param hasMore Whether another rule of the same page follows.
   * @returns The table row.
   */
  #renderTypeRow(node: TreeNode, rule: TypeRule, hasMore: boolean): TemplateResult {
    const label = this.#localize.term('uap_rulesOnlyType', rule.name);
    const hint = node.key === VIRTUAL_ROOT_LOCAL_KEY
      ? this.#localize.term('uap_rulesTypeDefaultHint', rule.name)
      : this.#localize.term('uap_rulesTypeHint', rule.name, node.name);
    return html`
      <tr
        class="row-open ${this._pendingChanges.has(rule.target) ? 'row-pending' : ''} ${hasMore ? 'more-rules' : ''}"
        @click=${() => this.#openRules(node, null, rule.target)}>
        <td class="node-cell"></td>
        <td class="for-cell">
          <div class="for-name">
            <button type="button" class="node-button" aria-label=${this.#localize.term('uap_rulesEdit', hint)} title=${hint}>
              <umb-icon name=${rule.icon ?? TYPE_ICON}></umb-icon>
              <span class="node-name">${label}</span>
            </button>
          </div>
        </td>
        ${this._verbs.map((v) => this.#renderTypeCell(node, rule, v.verb))}
      </tr>
    `;
  }

  /**
   * Renders one permission cell, outlined when the server has changed it under an unsaved edit.
   * @param node The node the cell belongs to.
   * @param verb The verb the cell is for.
   * @param hasRule Whether the node has a rule.
   * @returns The table cell.
   */
  #renderCell(node: TreeNode, verb: string, hasRule: boolean): TemplateResult {
    // getCellInfo carries per-side priority-override flags, so the gold theme is applied
    // automatically by uap-perm-block (per half in split cells).
    const info = getCellInfo(this.#getCellEntries(node.key, node.entries, verb));
    return this.#renderBlock(node, node.key, verb, info, hasRule ? verb : this.#localize.term('uap_rulesNoneSet'));
  }

  /**
   * Renders one permission cell of a rule for one document type.
   * @param node The page the rule is on.
   * @param rule The rule.
   * @param verb The verb the cell is for.
   * @returns The table cell.
   */
  #renderTypeCell(node: TreeNode, rule: TypeRule, verb: string): TemplateResult {
    if (!canLimitToType(verb)) {
      return html`<td class="perm-td" title=${this.#localize.term('uap_rulesTypeSortText')}><uap-perm-block na></uap-perm-block></td>`;
    }
    const layout = this.#typeLayout(node.key);
    const info = scopeStateInfo(scopeStateFromEntries(this.#getCellEntries(rule.target, rule.entries, verb), layout), layout);
    return this.#renderBlock(node, rule.target, verb, info, verb);
  }

  /**
   * Renders the cell both kinds of rules share.
   * @param node The page.
   * @param target What the rule is about.
   * @param verb The verb the cell is for.
   * @param info What the block looks like.
   * @param title The text to show on hover.
   * @returns The table cell.
   */
  #renderBlock(node: TreeNode, target: string, verb: string, info: CellInfo, title: string): TemplateResult {
    const open = (e: Event): void => {
      e.stopPropagation();
      this.#openRules(node, verb, target);
    };
    return html`
      <td
        class="perm-td ${this._conflicts.has(`${target}|${verb}`) ? 'conflicted' : ''}"
        title=${title}
        @click=${open}>
        <uap-perm-block
          .info=${info}
          ?pending=${this._pendingChanges.get(target)?.has(verb) ?? false}
          priority-override-title=${this.#localize.term('uap_priorityOverrideBadgeTitle')}></uap-perm-block>
      </td>
    `;
  }

  /**
   * Renders only the pages with rules, with the way to them.
   * @returns The rows.
   */
  #renderRuleRows(): TemplateResult[] {
    return buildRuleRows(this._ruleNodes, (n) => this.#hasRule(n)).flatMap((row) =>
      (row.kind === 'node'
        ? this.#renderRow(row.node, row.depth, false)
        : [renderPathRow(
            row.nodes,
            row.depth,
            this._verbs.length + 2,
            (name) => this.#localize.term('uap_rulesEdit', name),
            (key) => this.#openRulesByKey(key),
          )]));
  }

  /**
   * Renders the header row. Both tables use it, so their columns cannot drift apart.
   * @param nameHeader The header above the names.
   * @returns The table head.
   */
  #renderHead(nameHeader: string): TemplateResult {
    return html`
      <thead>
        <tr>
          <th class="node-header">${nameHeader}</th>
          <th class="for-header">${this.#localize.term('uap_rulesAppliesTo')}</th>
          ${this._verbs.map((v) => html`<th class="verb-header" title=${v.verb}>${v.displayName}</th>`)}
        </tr>
      </thead>
    `;
  }

  /**
   * Renders the default permissions and the tree as two blocks. The default row is the virtual root,
   * index 0 of `_treeNodes`; it is only shown apart, and behaves like every other row. Without any
   * pages there is no second block, because a title above an empty table would look broken.
   * @returns The blocks.
   */
  #renderBlocks(): TemplateResult {
    const [defaultRow, ...pages] = this._treeNodes;
    const defaultsTitle = this.#localize.term('uap_contentRoot');
    const treeTitle = pages.length > 0 ? this.#localize.term('uap_permissionsPerPage') : '';
    const rows = this._onlyWithRules ? this.#renderRuleRows() : this.#renderRows(pages, 0);
    const addRule = this.#localize.term('uap_rulesAdd');
    const addType = this.#localize.term('uap_rulesAddType');

    return html`
      <uap-permission-blocks
        .defaultsTitle=${defaultsTitle}
        .defaultsText=${this.#localize.term('uap_defaultsText')}
        .treeTitle=${treeTitle}
        .treeText=${this.#localize.term('uap_permissionsPerPageText')}>
        <table slot="defaults" aria-label=${defaultsTitle}>
          ${this.#renderHead('')}
          <tbody>
            ${this.#renderRow(defaultRow, 0, false)}
          </tbody>
        </table>
        <uui-button
          slot="defaults-footer"
          class="add-rule"
          look="placeholder"
          label=${addType}
          ?disabled=${this._saving}
          @click=${() => void this.#addDefaultTypeRule()}></uui-button>
        ${treeTitle
          ? html`<uui-toggle
              slot="tree-actions"
              label-position="left"
              label=${this.#localize.term('uap_rulesOnly')}
              .checked=${live(this._wantsOnlyWithRules)}
              ?disabled=${this._saving}
              @change=${(e: Event) => void this.#switchView((e.target as HTMLInputElement).checked)}></uui-toggle>`
          : nothing}
        ${treeTitle && rows.length > 0
          ? html`<table slot="tree" aria-label=${treeTitle}>
              ${this.#renderHead(this.#localize.term('uap_contentNodeHeader'))}
              <tbody>
                ${rows}
              </tbody>
            </table>`
          : nothing}
        ${treeTitle && rows.length === 0
          ? html`<p slot="tree">${this.#localize.term('uap_rulesNone', this._selectedRole?.name ?? '')}</p>`
          : nothing}
        ${treeTitle && this._onlyWithRules
          ? html`<uui-button slot="tree-footer" class="add-rule" look="placeholder" label=${addRule} @click=${() => void this.#addRule()}></uui-button>`
          : nothing}
      </uap-permission-blocks>
    `;
  }

  override render(): TemplateResult {
    return html`
      <umb-body-layout headline=${this.#localize.term('uap_editorHeadline')}>
        <uap-page-intro surface="uap-permissions-editor" headline=${this.#localize.term('uap_editorHeadline')}></uap-page-intro>
        <uap-selection-panel
          detached
          .groups=${this.#selectionGroups}
          promptText=${this.#localize.term('uap_selectRolePrompt')}
          ctaIcon="icon-document"
          orLabel=${this.#localize.term('uap_subjectOr')}
          ?clearable=${true}
          clearLabel=${this.#localize.term('uap_clearSelection')}
          @uap-selector-click=${(e: CustomEvent<{ id: string }>) => this.#onSelectorClick(e.detail.id)}
          @uap-selection-clear=${() => void this.#onClearSelection()}>
          ${this._pendingChanges.size > 0
            ? html`<div slot="actions">
                <uui-button label=${this.#localize.term('uap_saveChanges')} look="primary" color="positive" ?loading=${this._saving} ?disabled=${this._switching} @click=${() => void this.#saveChanges()}>
                  ${this.#localize.term('uap_saveChanges')}
                </uui-button>
                <uui-button label=${this.#localize.term('uap_discard')} look="outline" @click=${() => this.#discardChanges()}>
                  ${this.#localize.term('uap_discard')}
                </uui-button>
              </div>`
            : nothing}
          <uap-live-refresh
            slot="actions"
            .phase=${this._refreshPhase}
            @uap-live-refresh=${() => void this.#liveEvents.refresh()}>
          </uap-live-refresh>
          ${this._error ? html`<p class="error-msg">⚠ ${this._error}</p>` : nothing}
          ${this._loading ? html`<div class="loading"><uui-loader></uui-loader></div>` : nothing}
          ${this._conflicts.size > 0 && !this._bannerDismissed
            ? html`<uap-live-banner
                .conflictCount=${this._conflicts.size}
                @uap-live-load-stored=${() => this.#loadStoredForConflicts()}
                @uap-live-keep-mine=${() => { this._bannerDismissed = true; }}>
              </uap-live-banner>`
            : nothing}
          ${!this._loading && this._treeNodes.length > 0 ? this.#renderBlocks() : nothing}
        </uap-selection-panel>
      </umb-body-layout>

      <!-- Permissions of one page — rendered outside umb-body-layout so it always layers on top -->
      <uap-permission-rules-sidebar
        @uap-rules-apply=${(e: CustomEvent<UapRulesApplyDetail>) => this.#handleRulesApply(e)}
        @uap-rules-add=${(e: CustomEvent<UapRulesAddDetail>) => void this.#addTypeRule(e)}
        @uap-rules-closed=${() => { this.#openNodeKey = null; }}>
      </uap-permission-rules-sidebar>

      <!-- Save-time conflict confirmation — same reasoning as the sidebar above -->
      <uap-conflict-dialog
        @uap-conflict-cancel=${() => this.#closeConflictDialog()}
        @uap-conflict-load-stored=${() => { this.#closeConflictDialog(); this.#loadStoredForConflicts(); }}
        @uap-conflict-overwrite=${() => { this.#closeConflictDialog(); void this.#saveChanges(true); }}>
      </uap-conflict-dialog>
    `;
  }

  static override styles = [
    permissionTableStyles,
    appliesToStyles,
    css`
      :host {
        display: block;
        height: 100%;
      }

      .loading {
        display: flex;
        justify-content: center;
        padding: 32px;
      }

      .add-rule {
        display: block;
        margin-top: 8px;
      }

      .error-msg {
        padding: 12px 18px;
        color: var(--uui-color-danger, #b91c1c);
      }
    `,
  ];
}

export default UapPermissionsEditorRootElement;

declare global {
  interface HTMLElementTagNameMap {
    'uap-permissions-editor-root': UapPermissionsEditorRootElement;
  }
}
