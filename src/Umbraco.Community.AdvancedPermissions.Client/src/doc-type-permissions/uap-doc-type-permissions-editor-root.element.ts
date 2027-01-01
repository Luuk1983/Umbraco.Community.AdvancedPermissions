import { html, css, nothing, customElement, state, query, live } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UmbLocalizationController } from '@umbraco-cms/backoffice/localization-api';
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification';
import { UMB_DOCUMENT_PICKER_MODAL } from '@umbraco-cms/backoffice/document';
import { UMB_DOCUMENT_TYPE_PICKER_MODAL } from '@umbraco-cms/backoffice/document-type';
import { UMB_MODAL_MANAGER_CONTEXT, umbOpenModal } from '@umbraco-cms/backoffice/modal';
import type { PermissionEntry, RoleInfo } from '../models/permission.models.js';
import { VIRTUAL_ROOT_NODE_KEY } from '../models/permission.models.js';
import type {
  BatchSaveDocTypeConflict,
  CreateMenuDocumentType,
  CreateRuleTreeNode,
} from '../models/doc-type-permission.models.js';
import { getTreeChildren, getTreeRoot } from '../api/advanced-permissions.api.js';
import { getDocTypes, saveDocTypePermissionsBatch } from '../api/doc-type-permissions.api.js';
import { getCreateMenuDocumentTypes, getCreateRules, getNodesWithCreateRules } from '../api/create-menu.api.js';
import { clearEffectivePermissionCache } from '../conditions/document-user-permission.condition.js';
import { UAP_ROLE_PICKER_MODAL } from '../access-viewer/role-picker-modal.token.js';
import type { PendingVerbEntries } from '../utils/compose-entries.js';
import { getCellInfo } from '../utils/cell-info.js';
import { describeError } from '../utils/describe-error.js';
import { describeScopeState } from '../utils/describe-scope-state.js';
import type { DraftSeed } from '../utils/rule-draft.js';
import { buildRuleRows, retainNodes } from '../utils/rule-rows.js';
import {
  adoptTypeRules,
  includeAddedRule,
  includeTypeRule,
  newTypeRule,
  parseTargetKey,
  targetKey,
  workOnDeletedTypes,
  workOnGonePages,
  type TypeRule,
} from '../utils/rule-targets.js';
import { wordedFor } from '../utils/rule-wording.js';
import { scopeStateFromEntries, type ScopeLayout } from '../utils/scope-dialog-state.js';
import { clearSelection, loadSelection, saveSelection } from '../utils/selection-store.js';
import { mergeLevels, type StructureNode, type StructureTreeNode } from '../utils/tree-levels.js';
import { findNode, findPath, updateNode } from '../utils/tree-ops.js';
import type { CellEntry } from '../live/conflict.js';
import { judgeApply } from '../live/open-cell.js';
import { reconcileNode } from '../live/reconcile.js';
import type { UapRefreshPhase } from '../live/refresh-phase.js';
import { UapSecurityEventsController, UAP_EVENT_SOURCES } from '../live/security-events.controller.js';
import { confirmDiscardUnsavedChanges, UapUnsavedChangesGuard } from '../live/unsaved-changes-guard.js';
import type { UapConflictDialogElement, UapConflictLine } from '../live/uap-conflict-dialog.element.js';
import type { UapRulesAddDetail, UapRulesApplyDetail } from '../shared/components/rules-sidebar.base.js';
import { renderPathRow } from '../shared/rendering/path-row.js';
import { renderTreeExpander } from '../shared/rendering/tree-expander.js';
import { appliesToStyles, permissionTableStyles } from '../shared/styles/permission-table.styles.js';
import type { UapSelectorGroup } from '../help/uap-selection-panel.element.js';
import {
  CREATE_VERB,
  DEFAULT_BEHAVIOUR_KEY,
  isDefaultBehaviour,
  rowsOfPage,
  shownEntries,
  storedEntries,
  toSaveNode,
  toTypeRule,
} from './create-rules.js';
import type { CreateMenuTarget, UapCreateMenuSidebarElement } from './uap-create-menu-sidebar.element.js';
import '../help/uap-page-intro.element.js';
import '../help/uap-selection-panel.element.js';
import '../live/uap-conflict-dialog.element.js';
import '../live/uap-live-banner.element.js';
import '../live/uap-live-refresh.element.js';
import '../shared/components/uap-perm-block.element.js';
import '../shared/components/uap-permission-blocks.element.js';
import './uap-create-menu-sidebar.element.js';

/** The result of reading the server. */
interface Fresh {
  /** Every create rule of the user group. */
  rules: TypeRule[];
  /** The levels of the tree that were read: always the top, and the open ones when the whole tree is asked for. */
  levels: Map<string | null, ReadonlyArray<StructureNode>>;
  /** The pages with rules and the ones above them, or null when the whole tree is asked for. */
  ruleNodes: CreateRuleTreeNode[] | null;
  /** The pages that were asked for by key: the ones with unsaved work and the one that is open. */
  asked: string[];
  /** The pages among those that are there. */
  present: string[];
}

/** What a row needs to know about its page. */
type RowNode = StructureNode & Partial<StructureTreeNode>;

/** A page has a choice for itself and one for the pages below it. */
const PAGE_LAYOUT: ScopeLayout = { isVirtualRoot: false, nodeApplicable: true, descApplicable: true };

/** The whole site has one choice. */
const SITE_LAYOUT: ScopeLayout = { ...PAGE_LAYOUT, isVirtualRoot: true };

/** The icon of the default behaviour. */
const DEFAULT_ICON = 'icon-documents';

/** The icon of a document type without one of its own, and of such a page. */
const TYPE_ICON = 'icon-document';

/** The icon of the whole site. */
const SITE_ICON = 'icon-globe';

/** How many columns the tables have. */
const COLUMNS = 3;

/** Stable identifier used to key this surface's remembered selection (issue #46). */
const SURFACE_ID = 'doc-type-permissions-editor';

/** The local key of the whole site; the API knows it as {@link VIRTUAL_ROOT_NODE_KEY}. */
const SITE = 'virtual-root';

/**
 * The Create Menu Filter Editor: which page types a user group finds in Umbraco's create menu, per page and for the
 * whole site, and what happens to the page types without a rule.
 *
 * Laid out and behaving like the Content Permissions Editor, because the rules inherit in the same way. The
 * difference is that there is one thing to set per rule, so a page has a row per rule and one column. Every rule is
 * a `TypeRule`, the default behaviour too, and all of them are read at once; the tree only gives the pages. The
 * entries and stamps that come with the tree are about content permissions and are never used here.
 */
@customElement('uap-doc-type-permissions-editor-root')
export class UapDocTypePermissionsEditorRootElement extends UmbLitElement {
  #localize = new UmbLocalizationController(this);

  /** Looks up a localized text. */
  #term = (key: string, ...args: unknown[]): string => this.#localize.term(key, ...args);

  // ── Selection & tree ────────────────────────────────────────────────────
  /** The user group being edited; `null` until one is picked or restored. */
  @state() private _selectedRole: RoleInfo | null = null;

  /** The loaded tree, or null when nothing is loaded. */
  @state() private _treeNodes: StructureTreeNode[] | null = null;

  /** Whether only the pages with rules are on screen, rather than the whole tree. */
  @state() private _onlyWithRules = false;

  /**
   * Which of the two the user asked for. Every read of the server fetches this one, and `_onlyWithRules` follows
   * when it has arrived, so that the grid never makes way for a loader in between.
   */
  @state() private _wantsOnlyWithRules = false;

  /** True while the other view is on its way. Saving waits for it. */
  @state() private _switching = false;

  /** The pages with rules and the pages above them, parents first. Filled while `_onlyWithRules` is on. */
  @state() private _ruleNodes: ReadonlyArray<CreateRuleTreeNode> = [];

  /** Every rule of the user group, of every page and of the whole site. */
  @state() private _rules: ReadonlyArray<TypeRule> = [];

  /** The pages whose page types are all shown, however many there are. */
  @state() private _unfolded: ReadonlySet<string> = new Set();

  /** True while a first load or a user-group switch is running, which hides the grid behind the loader. */
  @state() private _loading = false;

  /**
   * True while a save is in flight. Doubles as the guard that stops the editor reacting to the live-event echo of
   * its own write, so it must stay set until the reload after the save has finished.
   */
  @state() private _saving = false;

  /** The last load or refresh failure, shown above the grid. */
  @state() private _error: string | null = null;

  /**
   * The unsaved changes, by target (see `rule-targets`): what will be stored for the rule. Empty means that the
   * rule is removed.
   */
  @state() private _pendingChanges: ReadonlyMap<string, PendingVerbEntries> = new Map();

  // ── Live updates & conflicts ────────────────────────────────────────────
  /**
   * The rules the server changed under an unsaved edit, by target.
   *
   * Sticky by design: reconciliation only ever adds to it. A flag leaves on exactly four occasions: the user loads
   * the stored value, a save completes, the edits are discarded, or the selection changes. A flag that a later pass
   * could clear would let a save through silently over somebody else's write.
   */
  @state() private _conflicts: ReadonlySet<string> = new Set();

  /** Whether the banner has been dismissed for the current set of conflicts. */
  @state() private _bannerDismissed = false;

  /** Where the refresh control is: idle, refreshing, or briefly confirming an update. */
  @state() private _refreshPhase: UapRefreshPhase = 'idle';

  @query('uap-create-menu-sidebar') private _sidebar!: UapCreateMenuSidebarElement;
  @query('uap-conflict-dialog') private _conflictDialog!: UapConflictDialogElement;

  #notificationContext: typeof UMB_NOTIFICATION_CONTEXT.TYPE | undefined = undefined;
  #modalManager: typeof UMB_MODAL_MANAGER_CONTEXT.TYPE | undefined = undefined;
  #loadAbortController: AbortController | null = null;

  /** The key of the page that is open in the sidebar, or about to be. Null when none is. */
  #openNodeKey: string | null = null;

  /**
   * The rules the open sidebar shows, by target. More than the page has: a new one, or one that somebody else
   * removed meanwhile, is only added to the page once something is set in it.
   */
  #sidebarRules = new Map<string, TypeRule>();

  /** True while the user is picking a page type, so that a double click doesn't open two pickers. */
  #picking = false;

  /** The alias of the user group the rules on screen are of, or null when there are none. */
  #rulesOf: string | null = null;

  /** Live-event subscription; also the entry point for the manual refresh control. */
  #liveEvents: UapSecurityEventsController;

  /**
   * Vetoes a router navigation, browser close or reload while there are unsaved edits, and asks first. In-page
   * changes (group switch, clearing the selection) are guarded by their own handlers through the same
   * `#confirmDiscard`, because they are not router navigations.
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

    // Every event, live or manual, is answered by one reconcile pass: see the Content Permissions Editor.
    // Sources: Listens for create rules, and for `access` because deleting a user group or a page removes stored
    // rules directly, with no notification of its own. Deleting a document type is not announced when it only had
    // create rules; the next refresh notices it, and so does a save. It must NOT listen to
    // `elementTypePermissions`: that table serves the Element Type editor too, and the server splits the two
    // sources so that the editors do not wake for each other's saves. Content and Library permissions are
    // irrelevant here.
    this.#liveEvents = new UapSecurityEventsController(
      this,
      async () => {
        // Nothing is reconciled while this editor's own save is in flight. The write raises an event of its own,
        // and the event carries no identity, so it cannot be told from a colleague's; reconciling against it would
        // flag the user's own save as a conflict. It is safe to drop because a finished save reloads everything,
        // and a refused one hands back the server's current values itself.
        if (!this._selectedRole || this._saving) return;
        await this.#reconcileWithServer();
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
    // Attached here and detached in disconnectedCallback: this element mounts and unmounts repeatedly, so a
    // listener left behind would guard navigation on behalf of a dead editor.
    this.#unsavedGuard.attach();
    this.#restoreSelection();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#unsavedGuard.detach();
    this.#loadAbortController?.abort();
  }

  // ── Selection ───────────────────────────────────────────────────────────

  /**
   * Restores the last-used user group and view. The document type an earlier version remembered as well means
   * nothing any more.
   */
  #restoreSelection(): void {
    const stored = loadSelection(SURFACE_ID);
    if (!stored?.role) return;
    this._selectedRole = stored.role;
    this._wantsOnlyWithRules = stored.onlyWithRules === true;
    void this.#load();
  }

  /** Remembers the user group and the view for the next visit. */
  #rememberSelection(): void {
    if (!this._selectedRole) return;
    saveSelection(SURFACE_ID, { subjectKind: 'role', role: this._selectedRole, onlyWithRules: this._wantsOnlyWithRules });
  }

  /** Empties the grid. */
  #clearGrid(): void {
    this._treeNodes = null;
    this._ruleNodes = [];
    this._rules = [];
    this.#rulesOf = null;
  }

  /**
   * Clears the selection and forgets it. Asks first when there are unsaved edits; cancelling leaves everything as
   * it was.
   */
  async #onClearSelection(): Promise<void> {
    if (!(await this.#confirmDiscard())) return;
    this.#loadAbortController?.abort();
    this._loading = false;
    this._selectedRole = null;
    this.#clearGrid();
    this._unfolded = new Set();
    this._onlyWithRules = false;
    this._wantsOnlyWithRules = false;
    this._pendingChanges = new Map();
    this.#resetLiveState();
    this._error = null;
    clearSelection(SURFACE_ID);
  }

  /**
   * Lets the user pick a user group, then switches to it. Asks about unsaved edits only after another group has
   * actually been chosen, so that cancelling the picker costs nothing.
   */
  async #openRolePicker(): Promise<void> {
    if (!this.#modalManager) return;
    const modal = this.#modalManager.open(this, UAP_ROLE_PICKER_MODAL, {
      data: { ...(this._selectedRole ? { currentRole: this._selectedRole.alias } : {}) },
    });
    const result = await modal.onSubmit().catch(() => undefined);
    if (!result) return;

    if (this._pendingChanges.size > 0 && result.role.alias === this._selectedRole?.alias) return;
    if (!(await this.#confirmDiscard())) return;

    this._selectedRole = result.role;
    this._pendingChanges = new Map();
    this._unfolded = new Set();
    this.#resetLiveState();
    this.#rememberSelection();
    void this.#load();
  }

  /**
   * Clears every trace of an unresolved live conflict. Called wherever the rules themselves are replaced or
   * abandoned, so a conflict against data that has since been replaced cannot outlive it.
   */
  #resetLiveState(): void {
    this._conflicts = new Set();
    this._bannerDismissed = false;
  }

  /**
   * Throws away every pending change and returns the grid to whatever the server currently holds.
   *
   * The re-read is not cosmetic: the entries and the stamp of a flagged rule were held back at what they were
   * before the other person's write. Runs in the background so the grid stays on screen. Does nothing while a save
   * is in flight, which is about to clear the changes itself.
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
   * The one place the unsaved-changes question is asked, so that every path words it identically.
   * @returns `true` when it is fine to proceed.
   */
  async #confirmDiscard(): Promise<boolean> {
    if (!this.#hasUnsavedWork) return true;
    return confirmDiscardUnsavedChanges(this, this.#localize);
  }

  // ── Data loading ────────────────────────────────────────────────────────

  /**
   * Loads everything for the selected user group behind the loader: for the first load, a user-group switch and the
   * refresh after a save, when nothing on screen is worth comparing. What is open in the tree stays open. Everything
   * that refreshes the same group in place goes through `#reconcileWithServer` instead.
   *
   * A failed read empties the grid instead of leaving old rules under an error: they would be of another user group,
   * or from before the save.
   */
  async #load(): Promise<void> {
    if (!this._selectedRole) return;
    const roleAlias = this._selectedRole.alias;

    this.#loadAbortController?.abort();
    const controller = new AbortController();
    this.#loadAbortController = controller;
    this._loading = true;
    this._error = null;

    try {
      const fresh = await this.#read(roleAlias, controller.signal);
      if (controller.signal.aborted) return;
      this._rules = fresh.rules;
      this._treeNodes = mergeLevels(this._treeNodes, fresh.levels);
      this._ruleNodes = fresh.ruleNodes ?? [];
      this._onlyWithRules = fresh.ruleNodes !== null;
      this.#rulesOf = roleAlias;
    } catch (err) {
      if (controller.signal.aborted) return;
      this._error = describeError(err);
      this.#clearGrid();
    } finally {
      // Not when superseded: whatever superseded it clears the loader.
      if (!controller.signal.aborted) this._loading = false;
    }
  }

  /**
   * Reads every rule of a user group, and the pages of the view that was asked for. The top of the tree is always
   * read, so that switching to it has something to show; the levels below it only for that view. The pages the editor
   * can't do without are asked for by key in both, because the tree doesn't show a page below a closed one.
   * @param roleAlias The user group.
   * @param signal Aborts the read.
   * @returns What was read.
   */
  async #read(roleAlias: string, signal: AbortSignal): Promise<Fresh> {
    const onlyWithRules = this._wantsOnlyWithRules;
    const asked = [...this.#neededKeys()];
    const levels = new Map<string | null, ReadonlyArray<StructureNode>>();
    // The tree endpoints want a user group for entries that are not used here.
    const readLevel = async (parentKey: string | null): Promise<void> => {
      const nodes = await (parentKey === null
        ? getTreeRoot('$everyone', signal)
        : getTreeChildren(parentKey, '$everyone', signal));
      levels.set(parentKey, nodes);
    };
    const readOpen = async (nodes: ReadonlyArray<StructureTreeNode>): Promise<void> => {
      for (const node of nodes) {
        if (!node.expanded) continue;
        await readLevel(node.key);
        await readOpen(node.children ?? []);
      }
    };

    const [rules, nodes] = await Promise.all([
      getCreateRules(roleAlias, signal),
      onlyWithRules || asked.length > 0 ? getNodesWithCreateRules(roleAlias, asked, signal) : [],
      readLevel(null),
      onlyWithRules ? undefined : readOpen(this._treeNodes ?? []),
    ]);
    return {
      rules: rules.map((rule) => toTypeRule(rule, this.#localKeyOf(rule.nodeKey))),
      levels,
      ruleNodes: onlyWithRules ? nodes : null,
      asked,
      present: nodes.map((node) => node.key),
    };
  }

  /**
   * Opens or closes a page, fetching the pages below it the first time.
   * @param node The page.
   */
  async #toggleExpand(node: StructureTreeNode): Promise<void> {
    if (node.expanded || node.children) {
      this.#updateNode(node.key, { expanded: !node.expanded });
      return;
    }
    this.#updateNode(node.key, { loading: true });
    try {
      const children = await getTreeChildren(node.key, '$everyone');
      this.#updateNode(node.key, {
        expanded: true,
        loading: false,
        children: mergeLevels(null, new Map([[null, children]])),
      });
    } catch (err) {
      this.#updateNode(node.key, { loading: false });
      this._error = describeError(err);
    }
  }

  /**
   * Immutably updates a page in the tree.
   * @param key The page.
   * @param changes The fields to merge into it.
   */
  #updateNode(key: string, changes: Partial<StructureTreeNode>): void {
    if (this._treeNodes) this._treeNodes = updateNode(this._treeNodes, key, changes);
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

  // ── What the editor holds ───────────────────────────────────────────────

  /**
   * The key the server knows a page by.
   * @param nodeKey The local key.
   * @returns The same key, but for the whole site.
   */
  #apiKeyOf(nodeKey: string): string {
    return nodeKey === SITE ? VIRTUAL_ROOT_NODE_KEY : nodeKey;
  }

  /**
   * The key the editor knows a page by; the inverse of `#apiKeyOf`.
   * @param nodeKey The key as the server gives it.
   * @returns The local key.
   */
  #localKeyOf(nodeKey: string): string {
    return nodeKey === VIRTUAL_ROOT_NODE_KEY ? SITE : nodeKey;
  }

  /**
   * Finds a page in whichever view has loaded it.
   * @param key The page.
   * @returns The page, or null when neither view knows it.
   */
  #findNode(key: string): StructureNode | null {
    return findNode(this._treeNodes ?? [], key) ?? this._ruleNodes.find((n) => n.key === key) ?? null;
  }

  /**
   * Finds a rule.
   * @param target What the rule is about.
   * @returns The rule, or undefined when the editor has none.
   */
  #findRule(target: string): TypeRule | undefined {
    return this._rules.find((rule) => rule.target === target);
  }

  /**
   * Whether the editor holds something of the user's for a rule that must not be thrown away.
   * @param target What the rule is about.
   * @returns `true` if it has an unsaved change or is flagged.
   */
  #holdsWork = (target: string): boolean => this._pendingChanges.has(target) || this._conflicts.has(target);

  /**
   * The pages that have to be read whatever is on screen: the ones holding unsaved work and the one that is open.
   * Not the whole site, which is no page.
   * @returns The keys.
   */
  #neededKeys(): Set<string> {
    const keys = new Set([...this._pendingChanges.keys(), ...this._conflicts].map((target) => parseTargetKey(target).nodeKey));
    if (this.#openNodeKey) keys.add(this.#openNodeKey);
    keys.delete(SITE);
    return keys;
  }

  /**
   * Reduces the entries of a rule to what the screen and a comparison care about.
   * @param entries The entries.
   * @returns The create entries.
   */
  #cellOf(entries: ReadonlyArray<PermissionEntry>): CellEntry[] {
    return entries
      .filter((e) => e.verb === CREATE_VERB)
      .map((e) => ({ state: e.state, scope: e.scope, isPriorityOverride: e.isPriorityOverride }));
  }

  /**
   * What the screen shows for a rule: its unsaved value if it has one, otherwise what is stored.
   * @param rule The rule.
   * @returns The entries.
   */
  #shownCell(rule: TypeRule): ReadonlyArray<CellEntry> {
    return shownEntries(rule, rule.nodeKey === SITE, this._pendingChanges.get(rule.target) ?? this.#cellOf(rule.entries));
  }

  /**
   * The default behaviour of a page, also when it isn't set.
   * @param nodeKey The local key of the page.
   * @returns The rule.
   */
  #defaultRuleOf(nodeKey: string): TypeRule {
    return this.#findRule(targetKey(nodeKey, DEFAULT_BEHAVIOUR_KEY))
      ?? newTypeRule(nodeKey, { key: DEFAULT_BEHAVIOUR_KEY, name: '', icon: null });
  }

  /**
   * The rows of a page. The whole site always has one for its default behaviour.
   * @param nodeKey The local key of the page.
   * @param unfolded Whether to give all of them.
   * @returns The rules, and how many page types are folded away.
   */
  #rowsOf(nodeKey: string, unfolded = this._unfolded.has(nodeKey)): { rows: TypeRule[]; more: number } {
    const { rows, more } = rowsOfPage(this._rules, nodeKey, unfolded, this.#holdsWork);
    if (nodeKey !== SITE || (rows[0] && isDefaultBehaviour(rows[0].contentTypeKey))) return { rows, more };
    return { rows: [this.#defaultRuleOf(SITE), ...rows], more };
  }

  /**
   * Names a rule.
   * @param rule The rule.
   * @returns "Default behaviour", or "Only" with the page type.
   */
  #labelOf(rule: TypeRule): string {
    return isDefaultBehaviour(rule.contentTypeKey)
      ? this.#term('uap_createMenu_default')
      : this.#term('uap_rulesOnlyType', rule.name);
  }

  // ── The rules of one page ───────────────────────────────────────────────

  /**
   * Opens the sidebar with all rules of a page, each starting from its unsaved value if it has one and its stored
   * value otherwise.
   * @param nodeKey The local key of the page.
   * @param target The rule to start at, or null for the first one.
   * @param added A rule that is only being added now, and so is not among those of the page yet.
   */
  #openRules(nodeKey: string, target: string | null = null, added: TypeRule | null = null): void {
    // A save in flight is about to replace what is stored with the user's own edits. A sidebar open at that
    // moment would report them as somebody else's change, and an edit made in it would be thrown away when
    // the save clears the pending ones.
    const node = nodeKey === SITE ? null : this.#findNode(nodeKey);
    if (this._saving || !this._selectedRole || (nodeKey !== SITE && !node)) return;

    this.#openNodeKey = nodeKey;
    const rules = includeAddedRule(
      [this.#defaultRuleOf(nodeKey), ...this.#rowsOf(nodeKey, true).rows.filter((rule) => !isDefaultBehaviour(rule.contentTypeKey))],
      added);
    this.#sidebarRules = new Map(rules.map((rule) => [rule.target, rule]));

    this._sidebar.open({
      headline: this.#term('uap_createMenu_sidebarHeadline', this._selectedRole.name),
      nodeName: node?.name ?? this.#term('uap_createMenu_wholeSite'),
      nodePath: node ? this.#namesAbove(nodeKey) : [],
      icon: node ? (node.icon ?? TYPE_ICON) : SITE_ICON,
      isWholeSite: nodeKey === SITE,
      targets: rules.map((rule) => this.#sidebarTarget(rule)),
      startTarget: target,
    });
  }

  /**
   * Describes a rule for the sidebar.
   *
   * What is stored goes along, so that the sidebar can tell when somebody else changes it. For a flagged rule it is
   * left out: the entries held here are from before the other person's write.
   * @param rule The rule.
   * @returns The rule as the sidebar wants it.
   */
  #sidebarTarget(rule: TypeRule): CreateMenuTarget {
    const isWholeSite = rule.nodeKey === SITE;
    const isDefault = isDefaultBehaviour(rule.contentTypeKey);
    const seed: DraftSeed = {
      verb: CREATE_VERB,
      layout: isWholeSite ? SITE_LAYOUT : PAGE_LAYOUT,
      current: this.#shownCell(rule),
      stored: this._conflicts.has(rule.target) ? undefined : shownEntries(rule, isWholeSite, this.#cellOf(rule.entries)),
      pending: this._pendingChanges.has(rule.target),
    };
    return { target: rule.target, label: this.#labelOf(rule), icon: isDefault ? DEFAULT_ICON : (rule.icon ?? TYPE_ICON), isDefault, seed };
  }

  /**
   * Tells the open sidebar what is stored now for every rule of its page. A rule somebody else added appears in it,
   * and one they removed is reported as having nothing set.
   * @param fresh Every rule, as just read.
   */
  #updateSidebar(fresh: ReadonlyArray<TypeRule>): void {
    const nodeKey = this.#openNodeKey;
    if (nodeKey === null) return;

    const rules = fresh.filter((rule) => rule.nodeKey === nodeKey);
    for (const rule of rules) this.#sidebarRules.set(rule.target, rule);
    const byDefault = targetKey(nodeKey, DEFAULT_BEHAVIOUR_KEY);
    const cells = new Map(rules.map((rule) => [rule.target, this.#cellOf(rule.entries)] as const));
    // Always reported, because what "nothing stored" looks like is different for the whole site.
    if (!cells.has(byDefault)) cells.set(byDefault, []);

    this._sidebar.updateStored(
      new Map([...cells].map(([target, entries]) => [
        target,
        new Map([[CREATE_VERB, shownEntries({ contentTypeKey: parseTargetKey(target).contentTypeKey ?? '' }, nodeKey === SITE, entries)]]),
      ])),
      rules.map((rule) => this.#sidebarTarget(rule)),
    );
  }

  /**
   * Lets the user pick a page type for a new rule, with Umbraco's own picker. Only the types that can be created
   * somewhere can be picked: a rule for another one would never do anything.
   * @param nodeKey The local key of the page the rule is for.
   * @param taken The targets that have a rule there already; their types can't be picked.
   * @returns The rule, with nothing set unless it turns out to be stored; null when nothing was picked.
   */
  async #pickTypeRule(nodeKey: string, taken: ReadonlyArray<string>): Promise<TypeRule | null> {
    if (this.#picking) return null;
    this.#picking = true;
    try {
      const types = new Map<string, CreateMenuDocumentType>(
        (await getCreateMenuDocumentTypes()).map((type) => [type.key.toLowerCase(), type]));
      const picked = await umbOpenModal(this, UMB_DOCUMENT_TYPE_PICKER_MODAL, {
        data: {
          hideTreeRoot: true,
          pickableFilter: (item) => types.get(item.unique.toLowerCase())?.canBeCreated === true
            && !taken.includes(targetKey(nodeKey, item.unique)),
        },
      }).catch(() => undefined);
      const type = types.get(picked?.selection?.[0]?.toLowerCase() ?? '');
      return type ? (this.#findRule(targetKey(nodeKey, type.key)) ?? newTypeRule(nodeKey, type)) : null;
    } catch (err) {
      this.#notificationContext?.peek('danger', { data: { message: describeError(err) } });
      return null;
    } finally {
      this.#picking = false;
    }
  }

  /**
   * Adds a rule for a page type to the page that is open in the sidebar.
   * @param e The event, with the rules that are there already.
   */
  async #addTypeRule(e: CustomEvent<UapRulesAddDetail>): Promise<void> {
    const nodeKey = this.#openNodeKey;
    if (nodeKey === null) return;
    const rule = await this.#pickTypeRule(nodeKey, e.detail.targets);
    // Closed meanwhile.
    if (!rule || this.#openNodeKey !== nodeKey) return;
    this.#sidebarRules.set(rule.target, rule);
    this._sidebar.addTarget(this.#sidebarTarget(rule));
  }

  /** Adds a rule for a page type to the whole site: first the type, then the sidebar. */
  async #addSiteTypeRule(): Promise<void> {
    if (this._saving) return;
    const roleAlias = this._selectedRole?.alias;
    const rule = await this.#pickTypeRule(SITE, this.#rowsOf(SITE, true).rows.map((r) => r.target));
    // The grid stayed usable meanwhile, and a page was opened. That one goes first.
    if (!rule || this._selectedRole?.alias !== roleAlias || this.#openNodeKey !== null) return;
    this.#openRules(SITE, rule.target, rule);
  }

  /**
   * The names of the pages above a page, from whichever view knows them.
   * @param key The page.
   * @returns The names, from the top down.
   */
  #namesAbove(key: string): string[] {
    const path = findPath(this._treeNodes ?? [], key);
    if (path) return path.slice(0, -1).map((n) => n.name);

    const names: string[] = [];
    const byKey = new Map(this._ruleNodes.map((n) => [n.key, n]));
    for (let node = byKey.get(byKey.get(key)?.parentKey ?? ''); node; node = byKey.get(node.parentKey ?? '')) {
      names.unshift(node.name);
    }
    return names;
  }

  /**
   * Lets the user pick the page for a new rule with Umbraco's own page picker, then opens it.
   *
   * The page can be anywhere in the tree, loaded or not. Marking it as open first makes the refresh read it, along
   * with the pages above it.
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

    // What is known only counts if that read landed, for the user group it was asked for.
    const isCurrent = this._selectedRole?.alias === roleAlias && this._refreshPhase !== 'failed'
      && !this._saving && !this._loading;
    const isKnown = this.#findNode(key) !== null;
    if (isKnown && isCurrent) {
      this.#openRules(key);
      return;
    }
    this.#openNodeKey = null;
    if (!isKnown && isCurrent) {
      this.#warn('uap_rulesUnavailable');
    }
  }

  /**
   * Handles `uap-rules-apply` from the sidebar: records every changed rule of the open page as a pending change,
   * unless it is what is already stored. See {@link judgeApply} for why such a no-op must not be recorded.
   * @param e The apply event, with per rule the chosen entries and what the sidebar knew to be stored.
   */
  #handleRulesApply(e: CustomEvent<UapRulesApplyDetail>): void {
    const next = new Map(this._pendingChanges);
    const settled: string[] = [];

    for (const { target, changes: [change] } of e.detail.rules) {
      const known = this.#sidebarRules.get(target);
      if (!change || !known) continue;
      const isWholeSite = known.nodeKey === SITE;
      const applied = storedEntries(known, isWholeSite, change.entries);
      const verdict = judgeApply({
        applied,
        // Looked up afresh rather than remembered from when the sidebar opened, which may be outdated.
        baseline: this.#cellOf(this.#findRule(target)?.entries ?? []),
        stored: change.stored && storedEntries(known, isWholeSite, [...change.stored]),
        flagged: this._conflicts.has(target),
      });
      if (verdict === 'record') {
        next.set(target, applied);
        this._rules = includeTypeRule(this._rules, known);
      } else {
        next.delete(target);
      }
      if (verdict === 'resolve') settled.push(target);
    }

    this._pendingChanges = next;
    if (settled.length > 0) {
      // Re-read, because the baseline and the stamp of a flagged rule were held back. See `#loadStoredForConflicts`.
      this._conflicts = new Set([...this._conflicts].filter((target) => !settled.includes(target)));
      void this.#liveEvents.refresh();
    }
  }

  // ── Live reconciliation ─────────────────────────────────────────────────

  /**
   * Reads the server again and works out, rule by rule, what a live change means for an editor holding unsaved work.
   *
   * The decision itself is up to the pure `reconcileNode`. A rule the user has not touched takes the server's value
   * silently. One where both sides moved is flagged, and nothing else happens to it: the pending changes are only
   * ever replaced by an explicit choice. Its entries and stamp stay what they were, or the next pass would read it
   * as unchanged and the next save would be accepted.
   *
   * Cancellable like `#load`, and the user group is checked again after the awaits: an answer for another group must
   * not land here.
   * @returns A promise that rejects if the read failed, so that the refresh control does not claim that the data was
   * updated.
   */
  async #reconcileWithServer(): Promise<void> {
    if (!this._selectedRole) return;
    // Nothing loaded: the load is still in flight, and going on would abort it. Or it failed, and refreshing is how
    // to get out of that.
    if (this._treeNodes === null) {
      if (this._loading) return;
      await this.#load();
      if (this._error) throw new Error(this._error);
      return;
    }
    const roleAlias = this._selectedRole.alias;

    this.#loadAbortController?.abort();
    const controller = new AbortController();
    this.#loadAbortController = controller;

    try {
      const fresh = await this.#read(roleAlias, controller.signal);
      // Work on a rule that isn't stored: it is new, somebody removed it, or its document type was deleted.
      const stored = new Set(fresh.rules.map((rule) => rule.target));
      const types = this._rules.some((rule) => !stored.has(rule.target) && this.#holdsWork(rule.target))
        ? await getDocTypes(controller.signal)
        : null;
      // `_saving` too: a read that finished after the save began may predate its write, and would be reconciled
      // against as if it were somebody else's change.
      if (controller.signal.aborted || this._selectedRole?.alias !== roleAlias || this._saving) return;

      if (types) this.#dropWorkOnDeletedTypes(types);
      this.#dropWorkOnGonePages(fresh.asked, fresh.present);

      // A failure before this one, if any, has been made up for.
      this._error = null;
      this.#rulesOf = roleAlias;
      if (fresh.ruleNodes) this._ruleNodes = this.#adoptRuleNodes(fresh.ruleNodes);
      this._treeNodes = mergeLevels(this._treeNodes, fresh.levels);
      this._onlyWithRules = fresh.ruleNodes !== null;

      // The open sidebar has to hear about changes to its own page: the baselines adopted below would otherwise
      // make overwriting one look like an ordinary edit.
      this.#updateSidebar(fresh.rules);

      const conflicts = new Set(this._conflicts);
      const byTarget = new Map(fresh.rules.map((rule) => [rule.target, rule]));
      this._rules = adoptTypeRules(fresh.rules, this._rules, this.#holdsWork)
        .map((rule) => this.#reconcileRule(rule, byTarget.get(rule.target), conflicts));
      this.#adoptConflicts(conflicts);
    } catch (err) {
      if (controller.signal.aborted) return;
      this._error = describeError(err);
      // This pass took over from a load that was replacing what is on screen: another group's rules, or those from
      // before a save. Better no grid.
      if (this._loading || this.#rulesOf !== roleAlias) this.#clearGrid();
      // Rethrown so the refresh control does not claim the data was updated.
      throw err;
    } finally {
      // This pass aborted whatever load was running when it started, and that load's own `finally` skips clearing
      // the loader for exactly that reason, so it has to be cleared here.
      if (!controller.signal.aborted) this._loading = false;
    }
  }

  /**
   * Compares a rule the editor holds with what is stored for it now, and takes over what is not in dispute.
   * @param rule The rule as the editor holds it, from before this read.
   * @param stored The rule as it is stored now. Every rule was read, so one that isn't there has nothing stored.
   * @param conflicts The flagged rules, to which this one is added when it is in dispute.
   * @returns The rule to hold from now on.
   */
  #reconcileRule(rule: TypeRule, stored: TypeRule | undefined, conflicts: Set<string>): TypeRule {
    const theirs = stored ?? { ...newTypeRule(rule.nodeKey, { key: rule.contentTypeKey, name: rule.name, icon: rule.icon }) };
    const pending = this._pendingChanges.get(rule.target);
    const { conflictedVerbs, adoptStamp } = reconcileNode({
      base: new Map([[CREATE_VERB, this.#cellOf(rule.entries)]]),
      pending: pending ? new Map([[CREATE_VERB, pending]]) : undefined,
      theirs: new Map([[CREATE_VERB, this.#cellOf(theirs.entries)]]),
      conflicted: new Set(this._conflicts.has(rule.target) ? [CREATE_VERB] : []),
    });
    if (conflictedVerbs.length > 0) conflicts.add(rule.target);

    // A flagged rule keeps the entries and the stamp it has. Taking over the stamp would let the next save through
    // on a value nobody has agreed to overwrite.
    return adoptStamp ? { ...rule, entries: theirs.entries, stamp: theirs.stamp } : rule;
  }

  /**
   * Lets go of unsaved work on a rule for a document type that was deleted, and says so. It can't be saved any more.
   * @param types The document types there are.
   */
  #dropWorkOnDeletedTypes(types: ReadonlyArray<{ key: string }>): void {
    const gone = workOnDeletedTypes(this._rules, types.map((type) => type.key), this.#holdsWork);
    this.#dropWork(gone);
    for (const name of new Set(gone.map((rule) => rule.name))) this.#warn('uap_rulesTypeGone', name);
  }

  /**
   * Lets go of unsaved work on a page that was deleted, and says so. Its row goes with the page, so the user couldn't
   * undo the change any more, while the server would refuse everything else in the save along with it. A sidebar that
   * is open on the page closes, for the same reason.
   * @param asked The pages the server was asked for.
   * @param present The pages it gave.
   */
  #dropWorkOnGonePages(asked: ReadonlyArray<string>, present: ReadonlyArray<string>): void {
    const gone = workOnGonePages(this._rules, asked, present, this.#holdsWork);
    const nameOf = (nodeKey: string): string => this.#findNode(nodeKey)?.name ?? nodeKey;
    const names = new Set(gone.map((rule) => nameOf(rule.nodeKey)));

    const open = this.#openNodeKey;
    if (open !== null && open !== SITE && this._sidebar.isOpen && asked.includes(open) && !present.includes(open)) {
      if (this._sidebar.hasUnappliedChoices) names.add(nameOf(open));
      else this.#warn('uap_rulesUnavailable');
      this.#openNodeKey = null;
      this._sidebar.discard();
    }
    this.#dropWork(gone);
    for (const name of names) this.#warn('uap_createMenu_pageGone', name);
  }

  /**
   * Forgets the unsaved work on rules, and the rules themselves.
   * @param rules The rules.
   */
  #dropWork(rules: ReadonlyArray<TypeRule>): void {
    if (rules.length === 0) return;
    const targets = new Set(rules.map((rule) => rule.target));
    this._pendingChanges = new Map([...this._pendingChanges].filter(([target]) => !targets.has(target)));
    this._conflicts = new Set([...this._conflicts].filter((target) => !targets.has(target)));
    this._rules = this._rules.filter((rule) => !targets.has(rule.target));
  }

  /**
   * Shows a warning.
   * @param key The localization key.
   * @param args What goes in the text.
   */
  #warn(key: string, ...args: unknown[]): void {
    this.#notificationContext?.peek('warning', { data: { message: this.#term(key, ...args) } });
  }

  /**
   * Adopts the flags a reconcile pass just computed. It is a superset of the previous ones (flags are sticky).
   *
   * A pass that finds nothing new leaves the state alone: swapping in an equal set would bring back a banner the
   * person had dismissed for those very rules.
   * @param next The previous flags plus any this pass found.
   */
  #adoptConflicts(next: ReadonlySet<string>): void {
    if ([...next].every((target) => this._conflicts.has(target))) return;
    this._bannerDismissed = false;
    this._conflicts = next;
  }

  /**
   * Takes over a fresh list of the pages with rules, without losing a page the editor can't do without.
   * @param fresh The pages as just read.
   * @returns The new list.
   */
  #adoptRuleNodes(fresh: CreateRuleTreeNode[]): ReadonlyArray<CreateRuleTreeNode> {
    const needed = this.#neededKeys();
    // A page that is only in the tree so far, with the way to it, in the shape of this list.
    const fromTree = [...needed].flatMap((key) =>
      (findPath(this._treeNodes ?? [], key) ?? []).map(({ key: k, name, icon, hasChildren }, i, path) =>
        ({ key: k, name, icon, hasChildren, parentKey: path[i - 1]?.key ?? null })));
    const listed = new Set(this._ruleNodes.map((n) => n.key));
    return retainNodes(fresh, [...this._ruleNodes, ...fromTree.filter((n) => !listed.has(n.key))], needed);
  }

  /**
   * Resolves every flagged rule to its stored value, keeping every other pending change, then reads the server again
   * so that the grid actually shows it.
   *
   * The re-read is not optional: the entries and the stamp of a flagged rule are from before the other person's
   * write. Until it lands the rule still has its old stamp, so a save in the meantime is refused rather than written
   * stale. Used for both the banner and the dialog, so that the two cannot end in different states.
   */
  #loadStoredForConflicts(): void {
    this._pendingChanges = new Map([...this._pendingChanges].filter(([target]) => !this._conflicts.has(target)));
    this.#resetLiveState();
    void this.#liveEvents.refresh();
  }

  // ── Save ─────────────────────────────────────────────────────────────────

  /**
   * Writes every pending change in one all-or-nothing request, and stops to ask if what is stored changed since this
   * editor read it.
   * @param force Whether to write through a stale stamp. Only true after the user has confirmed in the dialog.
   */
  async #saveChanges(force = false): Promise<void> {
    if (!this._pendingChanges.size || !this._selectedRole || this._saving) return;
    const roleAlias = this._selectedRole.alias;
    this._saving = true;

    try {
      // One document type or page that is gone would get the whole save refused.
      const pages = [...this.#neededKeys()];
      const [types, present] = await Promise.all([
        getDocTypes(),
        pages.length > 0 ? getNodesWithCreateRules(roleAlias, pages) : [],
      ]);
      this.#dropWorkOnDeletedTypes(types);
      this.#dropWorkOnGonePages(pages, present.map((node) => node.key));
      if (this._pendingChanges.size === 0) return;

      const nodes = [...this._pendingChanges].flatMap(([target, entries]) => {
        const rule = this.#findRule(target);
        return rule ? [toSaveNode(rule, this.#apiKeyOf(rule.nodeKey), roleAlias, entries)] : [];
      });
      const result = await saveDocTypePermissionsBatch(nodes, force);
      if (!result.ok) {
        // Not an error path: what happens next is the user's decision.
        this.#openConflictDialog(result.conflicts);
        return;
      }

      await this.#load();
      this._pendingChanges = new Map();
      this.#resetLiveState();
      clearEffectivePermissionCache();
      this.#notificationContext?.peek('positive', { data: { message: this.#term('uap_permissionsSaved') } });
    } catch (err) {
      this.#notificationContext?.peek('danger', { data: { message: this.#term('uap_saveFailed', describeError(err)) } });
    } finally {
      this._saving = false;
    }
  }

  /**
   * Turns the server's list of conflicts into lines for the confirmation dialog, flags the same rules on the grid,
   * and opens the dialog.
   *
   * The entries of those rules are advanced to what the server just reported, so that a confirmed overwrite does not
   * revert what another package stored next to them. Their stamp is left alone, exactly as for a conflict that was
   * noticed live. The flags are sticky, so the advanced entries can't make a later pass read the rule as unchanged.
   * @param conflicts The rules the server refused to overwrite.
   */
  #openConflictDialog(conflicts: BatchSaveDocTypeConflict[]): void {
    const lines: UapConflictLine[] = [];
    const flagged = new Set(this._conflicts);

    for (const conflict of conflicts) {
      const nodeKey = this.#localKeyOf(conflict.nodeKey);
      const rule = this.#findRule(targetKey(nodeKey, conflict.contentTypeKey));
      const pending = rule && this._pendingChanges.get(rule.target);
      if (!rule || !pending) continue;

      const { entries } = toTypeRule({ ...rule, nodeKey: conflict.nodeKey, entries: conflict.currentEntries }, nodeKey);
      this._rules = this._rules.map((r) => (r.target === rule.target ? { ...r, entries } : r));
      flagged.add(rule.target);
      const nodeName = nodeKey === SITE ? this.#term('uap_createMenu_wholeSite') : (this.#findNode(nodeKey)?.name ?? nodeKey);
      lines.push({
        nodeName: `${nodeName} · ${this.#labelOf(rule)}`,
        verbName: this.#term('uap_createMenu_column'),
        stored: this.#describe(rule, this.#cellOf(entries)),
        mine: this.#describe(rule, pending),
      });
    }

    this._conflicts = flagged;
    this._conflictDialog.lines = lines;
    this._conflictDialog.open();
  }

  /**
   * Says what a rule does, for the conflict dialog.
   * @param rule The rule.
   * @param entries Its entries, stored or not saved yet.
   * @returns The sentence.
   */
  #describe(rule: TypeRule, entries: ReadonlyArray<CellEntry>): string {
    const isWholeSite = rule.nodeKey === SITE;
    const layout = isWholeSite ? SITE_LAYOUT : PAGE_LAYOUT;
    return describeScopeState(
      scopeStateFromEntries(shownEntries(rule, isWholeSite, entries), layout), layout, wordedFor('create', this.#term));
  }

  // ── Rendering ─────────────────────────────────────────────────────────────

  /** The selector options for the selection panel: a single user-group picker. */
  get #selectionGroups(): UapSelectorGroup[] {
    return [{
      options: [{
        id: 'group',
        label: this.#term('uap_chooseRole'),
        icon: 'icon-users',
        ...(this._selectedRole ? { selectedName: this._selectedRole.name } : {}),
      }],
    }];
  }

  /**
   * Shows all page types of a page, and puts the focus on the first one that appears: the button that was clicked
   * is gone.
   * @param nodeKey The local key of the page.
   */
  #unfold(nodeKey: string): void {
    const before = new Set(this.#rowsOf(nodeKey).rows.map((rule) => rule.target));
    this._unfolded = new Set([...this._unfolded, nodeKey]);
    const first = this.#rowsOf(nodeKey).rows.find((rule) => !before.has(rule.target));
    void this.updateComplete.then(() => {
      const rows = [...this.renderRoot.querySelectorAll<HTMLElement>('tr[data-target]')];
      rows.find((row) => row.dataset.target === first?.target)?.querySelector<HTMLElement>('.for-cell button')?.focus();
    });
  }

  /**
   * Renders a level of the tree and everything that is open beneath it.
   *
   * Recursive and private, so the return type is annotated explicitly (CLAUDE.md #4).
   * @param nodes The pages.
   * @param depth How far to indent them.
   * @returns The rows, parents before children.
   */
  #renderRows(nodes: ReadonlyArray<StructureTreeNode>, depth: number): TemplateResult[] {
    return nodes.flatMap((node) => [
      ...this.#renderPage(node, depth),
      ...(node.expanded && node.children ? this.#renderRows(node.children, depth + 1) : []),
    ]);
  }

  /**
   * Renders only the pages with rules, with the way to them.
   * @returns The rows.
   */
  #renderRuleRows(): TemplateResult[] {
    return buildRuleRows(this._ruleNodes, (n) => this.#rowsOf(n.key).rows.length > 0).flatMap((row) =>
      (row.kind === 'node'
        ? this.#renderPage(row.node, row.depth, false)
        : [renderPathRow(
            row.nodes,
            row.depth,
            COLUMNS,
            (name) => this.#term('uap_createMenu_edit', name),
            (key) => this.#openRules(key),
          )]));
  }

  /**
   * Renders a page: a row per rule, or one with a dash when it has none. The page is named on the first row.
   * @param node The page, or what stands for the whole site.
   * @param depth How far to indent it.
   * @param expander Whether the row makes room for an expander.
   * @returns The rows.
   */
  #renderPage(node: RowNode, depth: number, expander = true): TemplateResult[] {
    const { rows, more } = this.#rowsOf(node.key);
    const name = this.#renderName(node, depth, expander);
    if (rows.length === 0) {
      return [html`
        <tr class="row-open" @click=${() => this.#openRules(node.key)}>
          <td class="node-cell">${name}</td>
          <td class="for-cell"></td>
          <td class="perm-td" title=${this.#term('uap_rulesNoneSet')}><uap-perm-block></uap-perm-block></td>
        </tr>
      `];
    }
    return [
      ...rows.map((rule, i) => this.#renderRule(node, rule, i === 0 ? name : nothing, i < rows.length - 1 || more > 0)),
      ...(more > 0
        ? [html`
            <tr class="row-more">
              <td class="node-cell"></td>
              <td class="for-cell" colspan=${COLUMNS - 1}>
                <button type="button" class="more" @click=${() => this.#unfold(node.key)}>
                  ${this.#term('uap_createMenu_moreTypes', more)}
                </button>
              </td>
            </tr>`]
        : []),
    ];
  }

  /**
   * Renders the name of a page, with its expander and icon.
   * @param node The page.
   * @param depth How far to indent it.
   * @param expander Whether to make room for an expander.
   * @returns The content of the first column.
   */
  #renderName(node: RowNode, depth: number, expander: boolean): TemplateResult {
    const toggle = (e: Event): void => {
      // The row itself opens the page.
      e.stopPropagation();
      void this.#toggleExpand(node as StructureTreeNode);
    };
    return html`
      <div class="node-inner" style="--depth: ${depth}">
        ${expander ? renderTreeExpander(node, this.#term, toggle) : nothing}
        <button type="button" class="node-button" aria-label=${this.#term('uap_createMenu_edit', node.name)} title=${node.name}>
          <umb-icon name=${node.icon ?? TYPE_ICON}></umb-icon>
          <span class="node-name">${node.name}</span>
        </button>
      </div>
    `;
  }

  /**
   * Renders the row of a rule.
   * @param node The page it is on.
   * @param rule The rule.
   * @param name What is in the first column.
   * @param hasMore Whether another row of the same page follows.
   * @returns The row.
   */
  #renderRule(node: RowNode, rule: TypeRule, name: TemplateResult | typeof nothing, hasMore: boolean): TemplateResult {
    const isPending = this._pendingChanges.has(rule.target);
    const isDefault = isDefaultBehaviour(rule.contentTypeKey);
    const label = this.#labelOf(rule);
    return html`
      <tr
        data-target=${rule.target}
        class="row-open ${isPending ? 'row-pending' : ''} ${hasMore ? 'more-rules' : ''}"
        @click=${() => this.#openRules(node.key, rule.target)}>
        <td class="node-cell">${name}</td>
        <td class="for-cell">
          <div class="for-name ${isDefault ? 'default' : ''}">
            <button type="button" class="node-button" aria-label=${this.#term('uap_createMenu_edit', `${node.name}, ${label}`)} title=${label}>
              <umb-icon name=${isDefault ? DEFAULT_ICON : (rule.icon ?? TYPE_ICON)}></umb-icon>
              <span class="node-name">${label}</span>
            </button>
          </div>
        </td>
        <td class="perm-td ${this._conflicts.has(rule.target) ? 'conflicted' : ''}">
          <uap-perm-block
            .info=${getCellInfo(this.#shownCell(rule))}
            ?pending=${isPending}
            priority-override-title=${this.#term('uap_priorityOverrideBadgeTitle')}></uap-perm-block>
        </td>
      </tr>
    `;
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
          <th class="for-header">${this.#term('uap_rulesAppliesTo')}</th>
          <th class="verb-header">${this.#term('uap_createMenu_column')}</th>
        </tr>
      </thead>
    `;
  }

  /**
   * Renders the whole site and the pages as two blocks. Without any pages there is no second block, because a title
   * above an empty table would look broken.
   * @param pages The top of the tree.
   * @returns The blocks.
   */
  #renderBlocks(pages: ReadonlyArray<StructureTreeNode>): TemplateResult {
    const siteTitle = this.#term('uap_createMenu_wholeSite');
    const treeTitle = pages.length > 0 ? this.#term('uap_createMenu_perPage') : '';
    const rows = this._onlyWithRules ? this.#renderRuleRows() : this.#renderRows(pages, 0);
    const everyPage: StructureNode = { key: SITE, name: this.#term('uap_rulesEverywhere'), icon: SITE_ICON, hasChildren: false };

    return html`
      <uap-permission-blocks
        .defaultsTitle=${siteTitle}
        .defaultsText=${this.#term('uap_createMenu_wholeSiteText')}
        .treeTitle=${treeTitle}
        .treeText=${this.#term('uap_createMenu_perPageText')}>
        <table slot="defaults" aria-label=${siteTitle}>
          ${this.#renderHead('')}
          <tbody>${this.#renderPage(everyPage, 0, false)}</tbody>
        </table>
        <uui-button
          slot="defaults-footer"
          class="add-rule"
          look="placeholder"
          label=${this.#term('uap_rulesAddType')}
          ?disabled=${this._saving}
          @click=${() => void this.#addSiteTypeRule()}></uui-button>
        ${treeTitle
          ? html`<uui-toggle
              slot="tree-actions"
              label-position="left"
              label=${this.#term('uap_rulesOnly')}
              .checked=${live(this._wantsOnlyWithRules)}
              ?disabled=${this._saving}
              @change=${(e: Event) => void this.#switchView((e.target as HTMLInputElement).checked)}></uui-toggle>`
          : nothing}
        ${treeTitle && rows.length > 0
          ? html`<table slot="tree" aria-label=${treeTitle}>
              ${this.#renderHead(this.#term('uap_contentNodeHeader'))}
              <tbody>${rows}</tbody>
            </table>`
          : nothing}
        ${treeTitle && rows.length === 0
          ? html`<p slot="tree">${this.#term('uap_rulesNone', this._selectedRole?.name ?? '')}</p>`
          : nothing}
        ${treeTitle && this._onlyWithRules
          ? html`<uui-button
              slot="tree-footer"
              class="add-rule"
              look="placeholder"
              label=${this.#term('uap_rulesAdd')}
              @click=${() => void this.#addRule()}></uui-button>`
          : nothing}
      </uap-permission-blocks>
    `;
  }

  override render(): TemplateResult {
    const title = this.#term('uap_docTypePermissions_workspaceTitle');
    return html`
      <umb-body-layout headline=${title}>
        <uap-page-intro surface="uap-doc-type-permissions" headline=${title}></uap-page-intro>
        <p class="explanation">${this.#term('uap_createMenu_explanation')}</p>
        <uap-selection-panel
          detached
          .groups=${this.#selectionGroups}
          promptText=${this.#term('uap_createMenu_pickGroup')}
          ctaIcon="icon-diploma"
          orLabel=${this.#term('uap_subjectOr')}
          ?clearable=${true}
          clearLabel=${this.#term('uap_clearSelection')}
          @uap-selector-click=${() => void this.#openRolePicker()}
          @uap-selection-clear=${() => void this.#onClearSelection()}>
          ${this._pendingChanges.size > 0
            ? html`<div slot="actions">
                <uui-button label=${this.#term('uap_saveChanges')} look="primary" color="positive" ?loading=${this._saving} ?disabled=${this._switching} @click=${() => void this.#saveChanges()}>
                  ${this.#term('uap_saveChanges')}
                </uui-button>
                <uui-button label=${this.#term('uap_discard')} look="outline" @click=${() => this.#discardChanges()}>
                  ${this.#term('uap_discard')}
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
          ${!this._loading && this._treeNodes ? this.#renderBlocks(this._treeNodes) : nothing}
        </uap-selection-panel>
      </umb-body-layout>

      <!-- The rules of one page, outside umb-body-layout so that it is always on top -->
      <uap-create-menu-sidebar
        @uap-rules-apply=${(e: CustomEvent<UapRulesApplyDetail>) => this.#handleRulesApply(e)}
        @uap-rules-add=${(e: CustomEvent<UapRulesAddDetail>) => void this.#addTypeRule(e)}
        @uap-rules-closed=${() => { this.#openNodeKey = null; }}>
      </uap-create-menu-sidebar>

      <!-- The question when a save would overwrite somebody else's change -->
      <uap-conflict-dialog
        @uap-conflict-cancel=${() => this._conflictDialog.close()}
        @uap-conflict-load-stored=${() => { this._conflictDialog.close(); this.#loadStoredForConflicts(); }}
        @uap-conflict-overwrite=${() => { this._conflictDialog.close(); void this.#saveChanges(true); }}>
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
        /* Three columns fit almost everywhere. */
        --uap-table-min-width: 560px;
        --uap-name-width: 44%;
      }

      .explanation { max-width: 100ch; margin: 0 0 var(--uui-size-space-5); color: var(--uui-color-text-alt); line-height: 1.5; }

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

      /* Next to the names there is only one column to scroll to. */
      th.for-header { width: auto; }
      .for-header, .for-cell { position: static; }
      .verb-header { width: 170px; }

      .for-name.default .node-name { font-style: italic; }

      .row-more:hover td { background-color: var(--uui-color-surface, #fff); }
      .more {
        padding: 6px 0;
        border: none;
        border-radius: 3px;
        background: none;
        color: var(--uui-color-interactive);
        font: inherit;
        font-weight: bold;
        cursor: pointer;
      }
      .more:hover { text-decoration: underline; }
      .more:focus-visible { outline: 2px solid var(--uui-color-focus); outline-offset: 2px; }
    `,
  ];
}

export default UapDocTypePermissionsEditorRootElement;

declare global {
  interface HTMLElementTagNameMap {
    'uap-doc-type-permissions-editor-root': UapDocTypePermissionsEditorRootElement;
  }
}
