import { html, css, nothing, customElement, state, query } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UmbLocalizationController } from '@umbraco-cms/backoffice/localization-api';
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification';
import { UMB_MODAL_MANAGER_CONTEXT } from '@umbraco-cms/backoffice/modal';
import { UMB_DOCUMENT_TYPE_PICKER_MODAL } from '@umbraco-cms/backoffice/document-type';
import type {
  EffectivePermission,
  PathNode,
  RoleInfo,
  StartNodeAccess,
  UserItem,
} from '../models/permission.models.js';
import { VIRTUAL_ROOT_NODE_KEY } from '../models/permission.models.js';
import type { DocTypeAuditForNodeRow, DocTypeListItem } from '../models/doc-type-permission.models.js';
import {
  getContentTypeRulesForPath,
  getPermissionsForPath,
  getRoles,
  getStartNodes,
  getTreeChildren,
  getTreeRoot,
} from '../api/advanced-permissions.api.js';
import { getDocTypeAuditForNode, getDocTypes } from '../api/doc-type-permissions.api.js';
import { getCreateMenuPathEntries } from '../api/create-menu.api.js';
import { clearEffectivePermissionCache } from '../conditions/document-user-permission.condition.js';
import { UAP_ROLE_PICKER_MODAL } from '../access-viewer/role-picker-modal.token.js';
import { UAP_USER_PICKER_MODAL } from '../access-viewer/user-picker-modal.token.js';
import { UapSecurityEventsController, UAP_EVENT_SOURCES } from '../live/security-events.controller.js';
import type { UapRefreshPhase } from '../live/refresh-phase.js';
import { renderTreeExpander } from '../shared/rendering/tree-expander.js';
import { treeCellStyles } from '../shared/styles/tree-cell.styles.js';
import type { UapReasoningDialogElement } from '../shared/components/uap-reasoning-dialog.element.js';
import { blockedPlaceholderPermission, isBlocked, rowBadge } from '../start-nodes/start-node-display.js';
import { StartNodesLoader } from '../start-nodes/start-nodes-loader.js';
import type { CellInfo } from '../utils/cell-info.js';
import { describeError } from '../utils/describe-error.js';
import {
  buildCreateReasoningRows,
  buildReasoningRows,
  type ReasoningRoleEntries,
} from '../utils/reasoning-rows.js';
import { clearSelection, loadSelection, saveSelection } from '../utils/selection-store.js';
import { mergeLevels, type StructureNode, type StructureTreeNode } from '../utils/tree-levels.js';
import { updateNode } from '../utils/tree-ops.js';
import { verbName } from '../utils/verb-name.js';
import type { UapSelectorGroup } from '../help/uap-selection-panel.element.js';
import { createMenuOf } from './create-menu.js';
import { CREATE_VERB } from './create-rules.js';
import '../help/uap-page-intro.element.js';
import '../help/uap-selection-panel.element.js';
import '../live/uap-live-refresh.element.js';
import '../shared/components/uap-perm-block.element.js';
import '../shared/components/uap-reasoning-dialog.element.js';
import '../start-nodes/uap-start-node-badge.element.js';
import '../start-nodes/uap-start-node-strip.element.js';

/** The permission to create anything at all below a page. */
const CREATE_PERMISSION = 'Umb.Document.Create';

/** The user group everybody is in. */
const EVERYONE = '$everyone';

/** Stable identifier used to key this surface's remembered selection (issue #46). */
const SURFACE_ID = 'doc-type-create-audit';

/** How many pages are asked for at once, so that the server isn't flooded. */
const BATCH_SIZE = 8;

/** What the server says about the create menu of one page. */
interface PageAudit {
  /** One row per document type. */
  rows: DocTypeAuditForNodeRow[];
  /** Whether the subject may create anything there, or null when that isn't known. */
  createPermission: EffectivePermission | null;
  /** Whether the subject can reach the page through its start nodes. */
  startNodeAccess: StartNodeAccess;
}

/** What is being explained. */
interface Explained {
  /** The page. */
  node: StructureNode;
  /**
   * What about it: a document type, the Create permission (null), or nothing but the start nodes that block the
   * page (undefined).
   */
  contentTypeKey: string | null | undefined;
}

/**
 * The Create Menu Filter Viewer: what a user or user group finds in Umbraco's create menu on every page, and what the
 * filter took out. Umbraco's own rules come first: a page type it doesn't allow on a page isn't shown there, and
 * without the Create permission there is no menu at all.
 *
 * For a user group All Users counts as well, for the page types and for the Create permission. The Content Access
 * Viewer leaves All Users out for a user group, so the two can differ.
 *
 * It is a viewer: it holds nothing of the user's, so a live or manual refresh simply makes it correct again, in
 * place, without a loader and without asking anything.
 */
@customElement('uap-doc-type-create-audit-root')
export class UapDocTypeCreateAuditRootElement extends UmbLitElement {
  #localize = new UmbLocalizationController(this);

  /** Looks up a localized text. */
  #term = (key: string, ...args: unknown[]): string => this.#localize.term(key, ...args);

  // ── Selection ───────────────────────────────────────────────────────────
  /** The user group that is looked at, when the subject is a group. */
  @state() private _selectedRole: RoleInfo | null = null;

  /** The user that is looked at, when the subject is a user. */
  @state() private _selectedUser: UserItem | null = null;

  /** The document types to narrow down to. None means all of them. */
  @state() private _chosenTypes: ReadonlyArray<DocTypeListItem> = [];

  // ── Tree ────────────────────────────────────────────────────────────────
  /** The pages, or null when nothing is loaded. */
  @state() private _treeNodes: StructureTreeNode[] | null = null;

  /** What the server said, by page. A page that isn't here yet is being asked for. */
  @state() private _audits: ReadonlyMap<string, PageAudit> = new Map();

  /** The pages whose page types are all shown, however many there are. */
  @state() private _unfolded: ReadonlySet<string> = new Set();

  /** True only until there are pages to show. A live refresh never sets it. */
  @state() private _loading = false;

  /** The last load failure, shown above the grid. */
  @state() private _error: string | null = null;

  /** Where the refresh control is: idle, refreshing, or briefly confirming an update. */
  @state() private _refreshPhase: UapRefreshPhase = 'idle';

  // ── Explanation ─────────────────────────────────────────────────────────
  /** What the dialog explains, or null when it is closed. */
  @state() private _explained: Explained | null = null;

  /** The pages from the top down that the dialog walks through, the whole site first. */
  @state() private _dialogPath: PathNode[] = [];

  /** The rules on those pages that take part in the result. */
  @state() private _dialogEntriesByNode: Map<string, ReasoningRoleEntries[]> = new Map();

  /** Whether the dialog points out which rule decided. */
  @state() private _dialogShowStars = false;

  /** The name of the document type of the explained page, for a Create permission that is limited to it. */
  @state() private _dialogTypeName = '';

  /** True while the rules for the dialog are being fetched. */
  @state() private _dialogLoading = false;

  @query('uap-reasoning-dialog') private _reasoningDialog!: UapReasoningDialogElement;

  #notificationContext: typeof UMB_NOTIFICATION_CONTEXT.TYPE | undefined = undefined;
  #modalManager: typeof UMB_MODAL_MANAGER_CONTEXT.TYPE | undefined = undefined;
  #loadAbortController: AbortController | null = null;

  /** Maps role alias → display name, for the dialog. */
  #roleNames = new Map<string, string>();

  /** The subject's start nodes and their load state, for the strip and the dialog. */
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

    // The keys of an event are ignored deliberately: a rule on a page changes what every page below it gets, so
    // there is no subset worth refetching.
    // Sources: the create rules, the content permissions because the Create permission is one of them, and `access`
    // (group membership, group deletion, and content moves or deletes all change the result). It must NOT listen to
    // `elementTypePermissions`, the other editor's half of the same table. Library permissions play no part.
    this.#liveEvents = new UapSecurityEventsController(
      this,
      async () => {
        if (!this.#subject) return;
        // Whatever the backoffice remembers about effective permissions may be what just changed.
        clearEffectivePermissionCache();
        await this.#load(true);
      },
      (phase) => { this._refreshPhase = phase; },
      [
        UAP_EVENT_SOURCES.docTypePermissions,
        UAP_EVENT_SOURCES.nodePermissions,
        UAP_EVENT_SOURCES.access,
      ],
    );
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#loadRoleNames();
    this.#restoreSelection();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#loadAbortController?.abort();
  }

  // ── Selection ───────────────────────────────────────────────────────────

  /** The subject as the API wants it, or null when none was picked. */
  get #subject(): { userKey: string } | { roleAlias: string } | null {
    if (this._selectedRole) return { roleAlias: this._selectedRole.alias };
    if (this._selectedUser) return { userKey: this._selectedUser.unique };
    return null;
  }

  /** The name of the subject. */
  get #subjectName(): string {
    return this._selectedRole?.name ?? this._selectedUser?.name ?? '';
  }

  /** Restores the last-used subject and document types. An earlier version remembered one document type. */
  #restoreSelection(): void {
    const stored = loadSelection(SURFACE_ID);
    if (!stored) return;
    this._chosenTypes = stored.docTypes ?? (stored.docType ? [stored.docType] : []);
    if (stored.subjectKind === 'role' && stored.role) this._selectedRole = stored.role;
    else if (stored.subjectKind === 'user' && stored.user) this._selectedUser = stored.user;
    void this.#load();
  }

  /** Remembers the subject and the document types for the next visit. */
  #rememberSelection(): void {
    const docTypes = [...this._chosenTypes];
    if (this._selectedRole) saveSelection(SURFACE_ID, { subjectKind: 'role', role: this._selectedRole, docTypes });
    else if (this._selectedUser) saveSelection(SURFACE_ID, { subjectKind: 'user', user: this._selectedUser, docTypes });
  }

  /** Clears the selection and forgets it. */
  #onClearSelection(): void {
    this.#loadAbortController?.abort();
    this._loading = false;
    this._selectedRole = null;
    this._selectedUser = null;
    this._chosenTypes = [];
    this._treeNodes = null;
    this._audits = new Map();
    this._unfolded = new Set();
    this._error = null;
    // A stale strip must not outlive the subject it described; this also discards a load in flight.
    this.#startNodes.clear();
    clearSelection(SURFACE_ID);
  }

  /**
   * Routes a click on one of the selection panel's controls to its picker.
   * @param id The selector that was clicked.
   */
  #onSelectorClick(id: string): void {
    if (id === 'group') void this.#pickRole();
    else if (id === 'user') void this.#pickUser();
    else void this.#pickTypes();
  }

  /** Lets the user pick a user group as the subject. */
  async #pickRole(): Promise<void> {
    const result = await this.#modalManager
      ?.open(this, UAP_ROLE_PICKER_MODAL, { data: { ...(this._selectedRole ? { currentRole: this._selectedRole.alias } : {}) } })
      .onSubmit()
      .catch(() => undefined);
    if (!result) return;
    this._selectedRole = result.role;
    this._selectedUser = null;
    this.#rememberSelection();
    void this.#load();
  }

  /** Lets the user pick a user as the subject. */
  async #pickUser(): Promise<void> {
    const result = await this.#modalManager
      ?.open(this, UAP_USER_PICKER_MODAL, { data: { ...(this._selectedUser ? { currentUser: this._selectedUser.unique } : {}) } })
      .onSubmit()
      .catch(() => undefined);
    if (!result) return;
    this._selectedUser = result.user;
    this._selectedRole = null;
    this.#rememberSelection();
    void this.#load();
  }

  /**
   * Lets the user pick the document types to narrow down to, with Umbraco's own picker. Nothing has to be read again:
   * the server answered for every document type.
   */
  async #pickTypes(): Promise<void> {
    const value = await this.#modalManager
      ?.open(this, UMB_DOCUMENT_TYPE_PICKER_MODAL, {
        data: {
          hideTreeRoot: true,
          multiple: true,
          pickableFilter: (item) => !item.isFolder && item.isElement === false,
        },
        value: { selection: this._chosenTypes.map((type) => type.key) },
      })
      .onSubmit()
      .catch(() => undefined);
    if (!value) return;

    try {
      const picked = new Set(value.selection.map((key) => key?.toLowerCase()));
      this._chosenTypes = picked.size === 0 ? [] : (await getDocTypes()).filter((type) => picked.has(type.key.toLowerCase()));
      this.#rememberSelection();
    } catch (err) {
      this.#notificationContext?.peek('danger', { data: { message: describeError(err) } });
    }
  }

  // ── Data loading ────────────────────────────────────────────────────────

  /** Loads the names of the user groups, for the dialog. */
  async #loadRoleNames(): Promise<void> {
    try {
      for (const role of await getRoles()) this.#roleNames.set(role.alias, role.name);
    } catch (err) {
      this._error = describeError(err);
    }
  }

  /**
   * Looks up the name of a user group.
   * @param alias Its alias.
   * @returns The name, or the alias when it isn't known.
   */
  #roleName = (alias: string): string => this.#roleNames.get(alias) ?? alias;

  /**
   * Reads the pages and what the server says about each of them.
   *
   * After another subject was picked (`background` false) the old answers go first, because they are about somebody
   * else. A refresh (`background` true) leaves them on screen, and each page changes in place when its new answer
   * arrives. What is open in the tree stays open either way.
   * @param background Whether to refresh in place.
   * @returns A promise that in the background rejects if the refresh did not complete, so that the refresh control
   * does not claim that the data was updated.
   */
  async #load(background = false): Promise<void> {
    const subject = this.#subject;
    if (!subject) return;

    this.#loadAbortController?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    this.#loadAbortController = controller;
    // Fire and forget: the grid does not depend on it, and the loader reports its own failure.
    void this.#startNodes.load(subject, signal, background);

    if (!background) {
      this._loading = true;
      this._audits = new Map();
    }

    let complete = true;
    try {
      const levels = await this.#readLevels(signal);
      if (signal.aborted) return;
      this._error = null;
      this._treeNodes = mergeLevels(this._treeNodes, levels);
      this._loading = false;
      complete = await this.#loadAudits([VIRTUAL_ROOT_NODE_KEY, ...this.#keysOnScreen(this._treeNodes)], signal);
      if (signal.aborted) return;
      if (background && this._explained) await this.#loadExplanation(this._explained);
    } catch (err) {
      if (signal.aborted) return;
      this._error = describeError(err);
      if (background) throw err;
    } finally {
      // Not when superseded: whatever superseded it clears the loader.
      if (!signal.aborted) this._loading = false;
    }
    if (background && !complete && !signal.aborted) throw new Error('Refreshing the create menu of one or more pages failed.');
  }

  /**
   * Reads the top of the tree and the pages below every open one.
   * @param signal Aborts the read.
   * @returns The levels, by the key of the page above them.
   */
  async #readLevels(signal: AbortSignal): Promise<Map<string | null, ReadonlyArray<StructureNode>>> {
    const levels = new Map<string | null, ReadonlyArray<StructureNode>>();
    const readOpen = async (nodes: ReadonlyArray<StructureTreeNode>): Promise<void> => {
      for (const node of nodes) {
        if (!node.expanded) continue;
        // The tree endpoints want a user group for entries that are not used here.
        levels.set(node.key, await getTreeChildren(node.key, EVERYONE, signal));
        await readOpen(node.children ?? []);
      }
    };
    const [top] = await Promise.all([getTreeRoot(EVERYONE, signal), readOpen(this._treeNodes ?? [])]);
    return levels.set(null, top);
  }

  /**
   * Lists the pages that are on screen.
   *
   * Recursive and private, so the return type is annotated explicitly (CLAUDE.md #4).
   * @param nodes The pages to start with.
   * @returns Their keys, top to bottom.
   */
  #keysOnScreen(nodes: ReadonlyArray<StructureTreeNode>): string[] {
    return nodes.flatMap((node) => [node.key, ...(node.expanded ? this.#keysOnScreen(node.children ?? []) : [])]);
  }

  /**
   * Asks the server about pages, a few at a time, and shows each answer when it arrives.
   * @param nodeKeys The pages.
   * @param signal Aborts the loading.
   * @returns Whether every page got an answer. One that didn't keeps what it had.
   */
  async #loadAudits(nodeKeys: ReadonlyArray<string>, signal: AbortSignal): Promise<boolean> {
    const subject = this.#subject;
    if (!subject) return true;
    const load = async (nodeKey: string): Promise<boolean> => {
      try {
        const { results, createPermission, startNodeAccess } = await getDocTypeAuditForNode(subject, nodeKey, signal);
        if (signal.aborted) return true;
        this._audits = new Map(this._audits)
          .set(nodeKey, { rows: results, createPermission: createPermission ?? null, startNodeAccess });
        return true;
      } catch {
        return signal.aborted;
      }
    };

    let complete = true;
    for (let i = 0; i < nodeKeys.length && !signal.aborted; i += BATCH_SIZE) {
      complete = (await Promise.all(nodeKeys.slice(i, i + BATCH_SIZE).map(load))).every(Boolean) && complete;
    }
    return complete;
  }

  /**
   * Opens or closes a page, fetching the pages below it and what the server says about them the first time.
   * @param node The page.
   */
  async #toggleExpand(node: StructureTreeNode): Promise<void> {
    const update = (changes: Partial<StructureTreeNode>): void => {
      if (this._treeNodes) this._treeNodes = updateNode(this._treeNodes, node.key, changes);
    };
    if (node.expanded) {
      // Without the pages below it: a refresh doesn't read those of a closed page, so they could be outdated.
      const { children: _children, ...closed } = { ...node, expanded: false };
      this._treeNodes = this.#replaceNode(this._treeNodes ?? [], closed);
      return;
    }
    update({ loading: true });
    try {
      const children = mergeLevels(null, new Map([[null, await getTreeChildren(node.key, EVERYONE)]]));
      update({ expanded: true, loading: false, children });
      await this.#loadAudits(children.map((child) => child.key), this.#loadAbortController?.signal ?? new AbortController().signal);
    } catch (err) {
      update({ loading: false });
      this.#notificationContext?.peek('danger', { data: { message: describeError(err) } });
    }
  }

  /**
   * Puts another object in the place of a page in the tree.
   *
   * Recursive and private, so the return type is annotated explicitly (CLAUDE.md #4).
   * @param nodes The pages to look in.
   * @param replacement The page as it should be.
   * @returns The new pages.
   */
  #replaceNode(nodes: ReadonlyArray<StructureTreeNode>, replacement: StructureTreeNode): StructureTreeNode[] {
    return nodes.map((node) => {
      if (node.key === replacement.key) return replacement;
      return node.children ? { ...node, children: this.#replaceNode(node.children, replacement) } : node;
    });
  }

  // ── Explanation ─────────────────────────────────────────────────────────

  /**
   * Opens the dialog.
   * @param explained What to explain.
   */
  #explain(explained: Explained): void {
    this._explained = explained;
    this._dialogPath = [];
    this._dialogEntriesByNode = new Map();
    this._dialogShowStars = false;
    this._dialogTypeName = '';
    this._dialogLoading = true;
    void this.updateComplete.then(() => this._reasoningDialog.open());
    void this.#loadExplanation(explained);
  }

  /**
   * Fetches the rules behind a result. Also after a refresh while the dialog is open. Without them the dialog still
   * shows the result itself.
   * @param explained What is being explained.
   */
  async #loadExplanation(explained: Explained): Promise<void> {
    const { node, contentTypeKey } = explained;
    try {
      if (contentTypeKey === undefined) return;
      const roles = this.#rolesWithASay(this.#effectiveOf(explained));

      if (contentTypeKey === null) {
        const [general, forType] = await Promise.all([
          getPermissionsForPath(node.key, CREATE_PERMISSION),
          getContentTypeRulesForPath(node.key, CREATE_PERMISSION),
        ]);
        if (this._explained !== explained) return;
        this._dialogTypeName = forType.contentTypeName ?? '';
        this.#showRows(general.path, buildReasoningRows({
          general: general.entries,
          forType: forType.entries,
          contentTypeKey: forType.contentTypeKey,
          targetKey: node.key,
          roles,
        }));
        return;
      }

      const { path, entries } = await getCreateMenuPathEntries(node.key, contentTypeKey);
      if (this._explained === explained) this.#showRows(path, buildCreateReasoningRows({ entries, targetKey: node.key, roles }));
    } catch {
      // Non-fatal: the dialog shows the result without the rules.
    } finally {
      if (this._explained === explained) this._dialogLoading = false;
    }
  }

  /**
   * Fills the dialog.
   * @param path The pages from the top down.
   * @param rows The rules on them.
   */
  #showRows(path: PathNode[], rows: { byNode: Map<string, ReasoningRoleEntries[]>; showStars: boolean }): void {
    this._dialogPath = path;
    this._dialogEntriesByNode = rows.byNode;
    this._dialogShowStars = rows.showStars;
  }

  /**
   * The user groups whose rules belong in the explanation. For a user group that is the group itself and All Users,
   * which counts for everybody in it. For a user it is All Users and every group that took part in the result,
   * also when its rule lost to a priority override or gave way.
   * @param effective The result.
   * @returns The aliases.
   */
  #rolesWithASay(effective: EffectivePermission | null): Set<string> {
    if (this._selectedRole) return new Set([this._selectedRole.alias, EVERYONE]);
    return new Set([
      EVERYONE,
      ...[effective?.reasoning, effective?.suppressedReasoning, effective?.gaveWayReasoning]
        .flatMap((steps) => steps ?? [])
        .map((step) => step.contributingRole),
    ]);
  }

  /**
   * The result that is explained, as it is now: a refresh replaces the answers while the dialog is open.
   * @param explained What is being explained.
   * @returns The result, or null when the page has no answer.
   */
  #effectiveOf({ node, contentTypeKey }: Explained): EffectivePermission | null {
    const audit = this._audits.get(node.key);
    if (!audit) return null;
    // The dialog needs a permission to draw anything, and doesn't look at this one.
    if (isBlocked(audit.startNodeAccess)) return blockedPlaceholderPermission(CREATE_VERB);
    if (contentTypeKey === null) return audit.createPermission;

    const row = audit.rows.find((r) => r.contentTypeKey === contentTypeKey);
    return row
      ? {
          verb: CREATE_VERB,
          isAllowed: row.isAllowed,
          isExplicit: row.isExplicit,
          reasoning: row.reasoning,
          wasPriorityOverrideActive: row.wasPriorityOverrideActive === true,
          suppressedReasoning: row.suppressedReasoning ?? [],
          ...(row.gaveWayReasoning ? { gaveWayReasoning: row.gaveWayReasoning } : {}),
        }
      : null;
  }

  // ── Rendering ───────────────────────────────────────────────────────────

  /** The selector options: who to look at, and then optionally which page types. */
  get #selectionGroups(): UapSelectorGroup[] {
    const subject: UapSelectorGroup = {
      options: [
        { id: 'group', label: this.#term('uap_chooseRole'), icon: 'icon-users', ...(this._selectedRole ? { selectedName: this._selectedRole.name } : {}) },
        { id: 'user', label: this.#term('uap_chooseUser'), icon: 'icon-user', ...(this._selectedUser ? { selectedName: this._selectedUser.name } : {}) },
      ],
    };
    if (!this.#subject) return [subject];
    const [only, ...others] = this._chosenTypes;
    return [subject, {
      options: [{
        id: 'docTypes',
        label: this.#term('uap_chooseDocType'),
        icon: only && others.length === 0 ? (only.icon ?? 'icon-document') : 'icon-documents',
        selectedName: only ? this._chosenTypes.map((type) => type.name).join(', ') : this.#term('uap_rulesAllTypes'),
      }],
    }];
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
      this.#renderRow(node, depth),
      ...(node.expanded && node.children ? this.#renderRows(node.children, depth + 1) : []),
    ]);
  }

  /**
   * Renders the row of a page.
   * @param node The page, or what stands for the top level.
   * @param depth How far to indent it, or null for the top level, which can't be opened.
   * @returns The row.
   */
  #renderRow(node: StructureNode | StructureTreeNode, depth: number | null): TemplateResult {
    const access = this._audits.get(node.key)?.startNodeAccess ?? null;
    return html`
      <tr>
        <td class="node-cell">
          <div class="node-inner" style="--depth: ${depth ?? 0}">
            ${renderTreeExpander(node, this.#term, () => void this.#toggleExpand(node as StructureTreeNode))}
            <umb-icon name=${node.icon ?? 'icon-document'}></umb-icon>
            <span class="node-name ${access === 'NotVisible' ? 'muted' : ''}">${node.name}</span>
            ${depth === null
              ? nothing
              : html`<uap-start-node-badge .badge=${rowBadge(node.key, access, this.#startNodes.data)}></uap-start-node-badge>`}
          </div>
        </td>
        <td class="menu-cell">${this.#renderMenu(node)}</td>
      </tr>
    `;
  }

  /**
   * Renders the create menu of a page.
   * @param node The page.
   * @returns The page types in it, or why there are none.
   */
  #renderMenu(node: StructureNode): TemplateResult {
    const audit = this._audits.get(node.key);
    if (!audit) return html`<div class="menu"><uap-perm-block class="wide" loading></uap-perm-block></div>`;
    if (isBlocked(audit.startNodeAccess)) {
      const title = this.#term('uap_startNodes_blockedCellTitle');
      return html`
        <div class="menu">
          <button type="button" class="item blocked" aria-label="${node.name}: ${title}" @click=${() => this.#explain({ node, contentTypeKey: undefined })}>
            <uap-perm-block class="wide" blocked blocked-title=${title}></uap-perm-block>
          </button>
        </div>
      `;
    }

    const chosen = new Set(this._chosenTypes.map((type) => type.key.toLowerCase()));
    const menu = createMenuOf(audit.rows, audit.createPermission, chosen, this._unfolded.has(node.key));
    switch (menu.kind) {
      case 'nothingAllowed':
        return html`<div class="menu none">${this.#term('uap_createMenu_nothingAllowed')}</div>`;
      case 'notChosen':
        return html`<div class="menu none">${this.#term('uap_createMenu_notChosen')}</div>`;
      case 'noPermission':
        return html`
          <div class="menu">
            <button type="button" class="item none" @click=${() => this.#explain({ node, contentTypeKey: null })}>
              ${this.#term('uap_createMenu_noPermission')}
            </button>
          </div>
        `;
      default:
        return html`
          <ul class="menu">
            ${menu.shown.map(({ row, hidden }) => html`<li>${this.#renderType(node, row, hidden)}</li>`)}
            ${menu.more > 0
              ? html`<li><button type="button" class="item more" @click=${(e: Event) => this.#unfold(node.key, e)}>${this.#term('uap_createMenu_more', menu.more)}</button></li>`
              : nothing}
          </ul>
        `;
    }
  }

  /**
   * Renders a page type in the menu of a page, as a button that explains it.
   * @param node The page.
   * @param row What the server says about the type.
   * @param hidden Whether the filter took it out.
   * @returns The button.
   */
  #renderType(node: StructureNode, row: DocTypeAuditForNodeRow, hidden: boolean): TemplateResult {
    const state = hidden ? 'deny' : 'allow';
    const byOverride = row.wasPriorityOverrideActive === true;
    const info: CellInfo = { split: false, nodeClass: state, descClass: state, nodeOverride: byOverride, descOverride: byOverride };
    return html`
      <button
        type="button"
        class="item ${hidden ? 'hidden-type' : ''}"
        title=${hidden ? `${row.contentTypeName}: ${this.#term('uap_createMenu_hidden')}` : row.contentTypeName}
        @click=${() => this.#explain({ node, contentTypeKey: row.contentTypeKey })}>
        <uap-perm-block
          aria-hidden="true"
          .info=${info}
          priority-override-title=${this.#term('uap_priorityOverrideWonTitle')}></uap-perm-block>
        <span class="type-name">${row.contentTypeName}</span>
        ${hidden ? html`<span class="sr-only">${this.#term('uap_createMenu_hidden')}</span>` : nothing}
      </button>
    `;
  }

  /**
   * Shows all page types of a page, and puts the focus on the first one that appears: the button that was clicked is
   * gone.
   * @param nodeKey The page.
   * @param e The click.
   */
  #unfold(nodeKey: string, e: Event): void {
    const list = (e.currentTarget as HTMLElement).closest('ul');
    const index = (list?.children.length ?? 1) - 1;
    this._unfolded = new Set([...this._unfolded, nodeKey]);
    void this.updateComplete.then(() => list?.children[index]?.querySelector('button')?.focus());
  }

  /**
   * Renders the explanation.
   * @returns The dialog.
   */
  #renderDialog(): TemplateResult {
    const explained = this._explained;
    const effective = explained ? this.#effectiveOf(explained) : null;
    const audit = explained ? this._audits.get(explained.node.key) : undefined;
    const access = audit?.startNodeAccess ?? 'Accessible';
    const row = audit?.rows.find((r) => r.contentTypeKey === explained?.contentTypeKey);
    const nodeName = explained?.node.name ?? '';
    const menuLabel = this.#term('uap_createMenu_viewerColumn');

    // The Create permission is explained as the permission it is, everything else as what is in the menu.
    const isPermission = explained?.contentTypeKey === null && !isBlocked(access);
    let headline = '';
    let result = '';
    if (!isPermission) headline = row ? this.#term('uap_createMenu_whyHeadline', row.contentTypeName, nodeName) : `${menuLabel}: ${nodeName}`;
    if (row) {
      result = this.#term(row.isAllowed ? 'uap_createMenu_whyShown' : 'uap_createMenu_whyHidden', row.contentTypeName, nodeName, this.#subjectName);
    }
    return html`
      <uap-reasoning-dialog
        .path=${this._dialogPath}
        .entriesByNode=${this._dialogEntriesByNode}
        .showStars=${this._dialogShowStars}
        .effectivePerm=${effective}
        .subjectName=${this.#subjectName}
        .verbLabel=${isPermission ? verbName(this.#localize, CREATE_PERMISSION, 'Create') : menuLabel}
        .nodeName=${nodeName}
        .headlineText=${headline}
        .resultText=${result}
        .loading=${this._dialogLoading}
        .defaultState=${isPermission ? 'deny' : 'allow'}
        .contentTypeName=${this._dialogTypeName}
        .virtualRootLabel=${isPermission ? '' : this.#term('uap_createMenu_wholeSite')}
        .startNodeAccess=${access}
        .startNodes=${this.#startNodes.data}
        .onlyStartNodes=${true}
        .outsideAllowed=${row ? !row.isInAllowedChildren : false}
        .roleNameLookup=${this.#roleName}
        @uap-reasoning-close=${() => { this._explained = null; }}>
      </uap-reasoning-dialog>
    `;
  }

  override render(): TemplateResult {
    const title = this.#term('uap_docTypePermissions_auditTitle');
    const topLevel: StructureNode = {
      key: VIRTUAL_ROOT_NODE_KEY,
      name: this.#term('uap_createMenu_topLevel'),
      icon: 'icon-globe',
      hasChildren: false,
    };
    return html`
      <umb-body-layout headline=${title}>
        <uap-page-intro surface="uap-doc-type-create-audit" headline=${title}></uap-page-intro>
        <uap-selection-panel
          .groups=${this.#selectionGroups}
          promptText=${this.#term('uap_createMenu_pickSubject')}
          ctaIcon="icon-diploma"
          orLabel=${this.#term('uap_subjectOr')}
          ?clearable=${true}
          clearLabel=${this.#term('uap_clearSelection')}
          @uap-selector-click=${(e: CustomEvent<{ id: string }>) => this.#onSelectorClick(e.detail.id)}
          @uap-selection-clear=${() => this.#onClearSelection()}>
          <uap-live-refresh
            slot="actions"
            .phase=${this._refreshPhase}
            @uap-live-refresh=${() => void this.#liveEvents.refresh()}>
          </uap-live-refresh>

          ${this._error ? html`<p class="error-msg">⚠ ${this._error}</p>` : nothing}
          <uap-start-node-strip
            .data=${this.#startNodes.data}
            ?loading=${this.#startNodes.loading}
            ?error=${this.#startNodes.error}
            subject-kind=${this._selectedRole ? 'role' : 'user'}></uap-start-node-strip>
          ${this._loading ? html`<div class="loading"><uui-loader></uui-loader></div>` : nothing}

          ${!this._loading && this._treeNodes
            ? html`
                <div class="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th class="node-header">${this.#term('uap_contentNodeHeader')}</th>
                        <th>${this.#term('uap_createMenu_viewerColumn')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${this.#renderRow(topLevel, null)}
                      ${this.#renderRows(this._treeNodes, 0)}
                    </tbody>
                  </table>
                </div>
              `
            : nothing}
        </uap-selection-panel>
      </umb-body-layout>
      ${this.#renderDialog()}
    `;
  }

  static override styles = [treeCellStyles, css`
    :host { display: block; height: 100%; }

    .loading { display: flex; justify-content: center; padding: 32px; }
    .error-msg { padding: 12px 18px; color: var(--uui-color-danger, #b91c1c); }

    .table-wrap { overflow-x: auto; }
    table { width: 100%; min-width: 560px; border-collapse: collapse; table-layout: fixed; }
    th {
      padding: 6px 0;
      text-align: left;
      border-bottom: 1px solid var(--uui-color-border, #ddd);
      font-weight: 600;
      line-height: 1.3;
      color: var(--uui-color-text, #333);
    }
    th.node-header { width: 34%; }
    td { padding: 0; border-bottom: 1px solid var(--uui-color-border, #f0f0f0); vertical-align: top; }

    .menu {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 2px 6px;
      box-sizing: border-box;
      min-height: var(--uui-size-12, 36px);
      margin: 0;
      padding: 4px 0;
      list-style: none;
    }
    .menu li { min-width: 0; max-width: 100%; }
    .none { color: var(--uui-color-text-alt); }

    .item {
      display: inline-flex;
      align-items: center;
      gap: var(--uui-size-space-2, 6px);
      max-width: 270px;
      padding: 1px 8px 1px 1px;
      border: none;
      border-radius: var(--uui-border-radius, 3px);
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .item:hover { background: var(--uui-color-surface-emphasis); }
    .item:focus-visible { outline: 2px solid var(--uui-color-focus); outline-offset: -1px; }
    .item uap-perm-block { flex: none; width: 26px; --uap-perm-block-height: 22px; }
    .item.none { padding-left: 0; color: var(--uui-color-text-alt); text-decoration: underline dotted; text-underline-offset: 3px; }
    .item.more { padding-left: 4px; color: var(--uui-color-interactive); font-weight: bold; }
    uap-perm-block.wide, .item uap-perm-block.wide { width: 120px; --uap-perm-block-height: 26px; }

    .type-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .hidden-type { color: var(--uui-color-text-alt); }
    .hidden-type .type-name { text-decoration: line-through; }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'uap-doc-type-create-audit-root': UapDocTypeCreateAuditRootElement;
  }
}

export default UapDocTypeCreateAuditRootElement;
