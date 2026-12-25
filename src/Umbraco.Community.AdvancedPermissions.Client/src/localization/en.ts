import type { UmbLocalizationDictionary } from '@umbraco-cms/backoffice/localization-api';

export default {
  uap: {
    // ── Navigation ────────────────────────────────────────────────────────
    sectionLabel: 'Advanced Permissions',
    // Domain group headers (sidebar app labels). They carry the domain AND the purpose
    // ('… Permissions') because these live in the native Users section, where a bare
    // domain word wouldn't convey that the group is about permissions. Each item's label
    // stays short ('Permissions Editor' / 'Access Viewer').
    group_content: 'Content Permissions',
    group_documentTypes: 'Document Type Permissions',
    group_library: 'Library Permissions',
    group_libraryElementTypes: 'Library Element Type Permissions',
    // Shared menu-item labels — every editor reads the first, every viewer the second.
    menuItem_permissionsEditor: 'Permissions Editor',
    menuItem_accessViewer: 'Access Viewer',
    // Dormant (kept for locale key-parity; no longer referenced by menu items):
    editorsSectionLabel: 'Editors',
    viewersSectionLabel: 'Viewers',
    permissionsEditor: 'Content Permissions Editor',
    accessViewer: 'Access Viewer',

    // ── Common ────────────────────────────────────────────────────────────
    roleLabel: 'User Group',
    rolePlaceholder: '\u2014 Select a user group \u2014',
    userLabel: 'User',
    saveChanges: 'Save Changes',
    discard: 'Discard',
    cancel: 'Cancel',
    apply: 'Apply',
    close: 'Close',
    inherit: 'Inherit',
    allow: 'Allow',
    deny: 'Deny',
    umbracoUsers: 'All Users',

    // ── Help ──────────────────────────────────────────────────────────────
    help_contentPermissions_description: 'Manage Allow/Deny permissions per user group across your content tree.',
    help_accessViewer_description: 'See the effective permissions a user or group has at any node, with full reasoning.',
    help_docTypePermissions_description: 'Decide which document types each user group can create, and where.',
    help_insertOptions_description: 'Audit which document types a user or user group can create at each node.',
    help_libraryPermissions_description: 'Manage Allow/Deny permissions per user group across the Library tree.',
    help_elementTypePermissions_description: 'Control which element types each user group can use in the Library.',
    help_libraryAccessViewer_description: 'See the effective Library permissions a user or user group has at each node.',
    help_libraryInsertViewer_description: 'Audit which element types a user or user group can insert in the Library.',
    help_learnMore: 'Learn more',
    help_modalTitle: 'Help',
    help_tabAbout: 'About this page',
    help_tabConcepts: 'Concepts',
    help_concept_scope_tip: 'Scope controls how far a rule reaches: this node, this node and its descendants, or descendants only.',
    help_concept_priorityOverride_tip: 'Priority override forces this entry to win over the normal resolution order.',
    help_concept_allowDeny_tip: 'Allow grants the permission, Deny revokes it, and leaving it unset inherits from the nearest ancestor.',
    help_concept_reasoning_tip: 'Click any cell to see exactly how the permission was resolved.',

    // ── Permissions Editor ───────────────────────────────────────────────
    editorHeadline: 'Content Permissions Editor',
    selectRolePrompt: 'Select a user group to manage its permissions.',
    permissionsSaved: 'Permissions saved.',
    saveFailed: (error: string) => `Save failed: ${error}`,
    contentNodeHeader: 'Content Node',
    contentRoot: 'Default permissions',
    expand: 'Expand',
    collapse: 'Collapse',

    // ── Permission dialog ─────────────────────────────────────────────────
    dialogHeadline: (verb: string, nodeName: string) => `Set ${verb} permission for \u2018${nodeName}\u2019`,
    descendantsSection: 'Descendants (if different)',
    dialogInstructions: 'Set the permission for this node. By default, this also applies to all descendants. Use “Descendants (if different)” to set a different permission for descendant nodes.',
    virtualRootInherit: 'Not set (remove entry)',
    virtualRootAllow: 'Allow (all content)',
    virtualRootDeny: 'Deny (all content)',
    dialogResult: 'Result',
    previewBothInherit: 'No permission set. Inherits from parent.',
    previewUniform: (action: string) => `${action} on this node and all descendants.`,
    previewNodeOnly: (action: string) => `${action} on this node only. Descendants are not affected by this rule.`,
    previewDescOnly: (action: string) => `No explicit permission on this node. ${action} on all descendants.`,
    previewSplit: (nodeAction: string, descAction: string) => `${nodeAction} on this node. ${descAction} on all descendants.`,
    previewElementFolderSet: (action: string) => `Does not apply to this folder. ${action} on the elements inside it.`,
    previewElementFolderInherit: 'Does not apply to this folder. The elements inside it inherit from their parent.',
    dialogElementFolderNote: (verb: string) => `“${verb}” doesn’t apply to a folder — only to the elements inside it.`,
    elementFolderDescSection: 'Elements inside',
    naChip: 'N/A',
    previewVirtualInherit: 'No default permission set.',
    previewVirtualSet: (action: string) => `${action} by default for all content.`,
    previewPriorityNode: 'Priority override is set on this node.',
    previewPriorityDesc: 'Priority override is set on descendants.',
    previewPriorityBoth: 'Priority override is set.',

    // ── Priority override ─────────────────────────────────────────────────
    priorityOverride: 'Priority override',
    priorityOverrideTooltip: (permission: string, nodeName: string) =>
      `A user can belong to several user groups. Normally, the effective permission follows a fixed priority order. Checking this box overrides that order, so the “${permission}” setting you choose here almost always becomes the result for “${nodeName}”, regardless of the user’s other groups. Use sparingly.`,
    priorityOverrideBadgeTitle: 'Priority override is set on this entry',
    priorityOverrideWonTitle: 'Resolved via priority override',
    priorityOverrideSuppressedHeader: 'Priority override changed the result',
    priorityOverrideSuppressedHint: 'Without it, the result would have been:',

    // ── Access Viewer ─────────────────────────────────────────────────────
    viewerHeadline: 'Content Access Viewer',
    byRole: 'By User Group',
    byUser: 'By User',
    chooseRole: 'Choose user group',
    chooseUser: 'Choose user',
    clearSelection: 'Clear selection',
    selectSubjectPrompt: 'Select a user group or user to view effective permissions.',
    legendAllow: 'Allow',
    legendDeny: 'Deny',
    clickForReasoning: (label: string) => `${label} \u2014 click for reasoning`,
    subjectOr: 'or',

    // ── Role picker modal ─────────────────────────────────────────────────
    rolePickerHeadline: 'Select a user group',
    rolePickerFilter: 'Type to filter\u2026',
    rolePickerNoResults: 'No user groups match the filter.',
    rolePickerNameHeader: 'User Group',

    // ── User picker modal ─────────────────────────────────────────────────
    userPickerHeadline: 'Select a user',
    userPickerFilter: 'Type to filter\u2026',
    userPickerNoResults: 'No users match the filter.',
    userPickerNameHeader: 'User',

    // ── Reasoning dialog ──────────────────────────────────────────────────
    reasoningHeadline: (verb: string, nodeName: string) => `${verb} permission for \u201c${nodeName}\u201d`,
    effectiveAllowed: (subject: string, verb: string, nodeName: string) =>
      `${subject} has been allowed ${verb} permission for \u201c${nodeName}\u201d.`,
    effectiveDenied: (subject: string, verb: string, nodeName: string) =>
      `${subject} has been denied ${verb} permission for \u201c${nodeName}\u201d.`,
    dialogSecurityHeader: 'Security',
    defaultPermissions: 'Default permissions',
    determiningEntry: 'This entry takes precedence',
    noReasoningData: 'No permission data available for this verb.',
    defaultAllowNote: 'No permissions are set, this is allowed by default.',
    defaultDenyNote: 'No permissions are set, this is denied by default.',

    // ── Granular permission redirect ──────────────────────────────────────
    redirectMessage:
      'Document permissions for this user group are managed by the Advanced Permissions package. Open the Content Permissions Editor in the Users section to configure permissions.',
    redirectMessageElement:
      'Library (element) permissions for this user group are managed by the Advanced Permissions package. Open the Library Permissions Editor in the Users section to configure permissions.',

    // ── Doc-Type Permissions ──────────────────────────────────────────────
    role: 'User Group',
    pickRole: 'Pick user group',
    user: 'User',
    pickUser: 'Pick user',
    node: 'Node',
    pickNode: 'Pick node',
    state: 'State',
    scope: 'Scope',
    scope_thisNodeOnly: 'This node only',
    scope_thisNodeAndDescendants: 'This node and descendants',
    scope_descendantsOnly: 'Descendants only',

    docTypePermissions_menuLabel: 'Document Type Permissions Editor',
    docTypePermissions_insertOptionsMenuLabel: 'Insert Options Viewer',
    docTypePermissions_workspaceTitle: 'Document Type Permissions Editor',
    docTypePermissions_auditTitle: 'Document Type Access Viewer',
    docTypePermissions_allDocTypes: 'All document types',
    docTypePermissions_verbInsert: 'Insert',
    docTypePermissions_documentType: 'Document Type',
    chooseDocType: 'Choose document type',
    notAnInsertOption: 'This document type is not currently an insert option on this node.',
    notAnInsertOptionAllowedNote: 'This document type is not an insert option on this node, but it would otherwise be allowed.',
    notAnInsertOptionDeniedNote: 'This document type is not an insert option on this node, but it would otherwise be denied.',

    // ── Start nodes (issue #66) ───────────────────────────────────────────
    startNodes_loading: 'Loading start nodes…',
    startNodes_error: "Start nodes couldn't be loaded.",
    startNodes_introRestrictedUser: 'Start nodes are in effect: this user can only reach content at or under the start nodes below. Everything else is blocked in the grid.',
    startNodes_introRestrictedRole: 'Start nodes are in effect: this user group only gives access to content at or under the start node below. Everything else is blocked in the grid.',
    startNodes_introRootUser: "Start nodes don't limit this user: they have root access, so every node is reachable.",
    startNodes_introRootRole: "Start nodes don't limit this user group: it has root access, so every node is reachable.",
    startNodes_introNoAccessUser: "This user has no start nodes, so they can't reach any content. Every node is blocked.",
    startNodes_introNoAccessRole: 'This user group has no start node, so on its own it gives no content access. Every node is blocked.',
    startNodes_introNotApplicable: "Start nodes don't apply to the All Users group.",
    startNodes_sourceUser: 'set on the user',
    startNodes_sourceGroups: (groups: string) => `from ${groups}`,
    startNodes_sourceUserAndGroups: (groups: string) => `set on the user and from ${groups}`,
    startNodes_roleModeNote: 'Users get the combined start nodes of all their groups. Pick a user to see the real result.',
    startNodes_badgeStartNode: 'Start node',
    startNodes_badgePathOnly: 'Browse only (start nodes)',
    startNodes_badgePathOnlyTitle: "Above a start node. Umbraco shows it in the tree only so users can browse down to their start node; it can't be opened.",
    startNodes_badgeNotVisible: 'Not visible (start nodes)',
    startNodes_badgeNotVisibleTitle: 'Outside every start node, so Umbraco hides it from the tree.',
    startNodes_blockedCellTitle: 'Blocked by start nodes — click for details',
    startNodes_blockedNotVisible: (subject: string, verb: string, nodePath: string) =>
      `${subject} can't use ${verb} on “${nodePath}”: this node is outside their start nodes.`,
    startNodes_blockedPathOnly: (subject: string, verb: string, nodePath: string) =>
      `${subject} can't use ${verb} on “${nodePath}”: this node is only shown so they can browse to their start node.`,
    startNodes_blockedNote: (nodes: string) => `Start nodes: ${nodes}.`,
    startNodes_blockedNoAccessNote: 'There are no start nodes, so there is no content access at all.',
    startNodes_blockedNoListNote: "The start nodes couldn't be loaded.",
    startNodes_ifInsideHeading: 'If this node were inside a start node:',
    startNodes_library_introRestrictedUser: 'Element start nodes are in effect: this user can only reach Library folders and items at or under the start nodes below. Everything else is blocked in the grid.',
    startNodes_library_introRestrictedRole: 'Element start nodes are in effect: this user group only gives access to the Library at or under the start node below. Everything else is blocked in the grid.',
    startNodes_library_introRootUser: "Element start nodes don't limit this user: they can reach the whole Library.",
    startNodes_library_introRootRole: "Element start nodes don't limit this user group: it gives access to the whole Library.",
    startNodes_library_introNoAccessUser: "This user has no element start nodes, so they can't reach the Library at all. Everything is blocked.",
    startNodes_library_introNoAccessRole: 'This user group has no element start node, so on its own it gives no Library access. Everything is blocked.',
    startNodes_library_createInsideNote: 'They can only create inside their element start nodes, not at the Library root.',
    startNodes_library_blockedNote: (nodes: string) => `Element start nodes: ${nodes}.`,
    startNodes_library_blockedNoAccessNote: 'There are no element start nodes, so there is no Library access at all.',
    startNodes_library_blockedNoAccess: (subject: string, verb: string, typeName: string) =>
      `${subject} can't use ${verb} for “${typeName}”: they have no access to the Library.`,
    startNodes_library_ifAccessHeading: 'If they had access to the Library:',
    startNodes_blueprintCellTitle: 'Allowed here, but no Document Blueprint access — click for details',
    startNodes_blueprintAccess: (subject: string) =>
      `Creating a Document Blueprint also needs Document Blueprint access. ${subject} has it through a Document Blueprint start node.`,
    startNodes_blueprintNoAccess: (subject: string) =>
      `${subject} also has no Document Blueprint access. Creating a Document Blueprint needs this permission and a Document Blueprint start node.`,
    startNodes_blueprintNoAccessAllowed: (subject: string) =>
      `Allowed here, but ${subject} has no Document Blueprint access, so the action won't appear in the backoffice. Creating a Document Blueprint also needs a Document Blueprint start node, set on a user group or on the user.`,
    docTypePermissions_pickDocType: '— Select a document type —',
    docTypePermissions_pickToStart: 'Pick a role and document type to start.',
    docTypePermissions_defaultRowLabel: 'Default (applies everywhere)',
    docTypePermissions_pendingNodeLabel: '(unsaved node)',
    docTypePermissions_addScopeNode: 'Add scope override',
    docTypePermissions_notSet: 'Not set',
    docTypePermissions_noResults: 'No document types found.',
    docTypePermissions_useRoot: 'Use root',
    docTypePermissions_pickedNode: 'Node:',
    docTypePermissions_rootLevel: 'Root level',
    docTypePermissions_reasoning: 'Reasoning',
    docTypePermissions_defaultAllow: 'Allowed by default',
    docTypePermissions_viaDefault: 'from default row',

    // ── Library (element) permissions ─────────────────────────────────────
    library_menuLabel: 'Library Permissions Editor',
    library_editorHeadline: 'Library Permissions Editor',
    library_accessViewerMenuLabel: 'Library Access Viewer',
    library_accessViewerHeadline: 'Library Access Viewer',
    library_nodeHeader: 'Library Item',
    library_root: 'Default permissions',
    library_selectRolePrompt: 'Select a user group to manage its library permissions.',
    library_permissionsSaved: 'Library permissions saved.',
    library_notApplicableTitle: (verb: string) => `${verb} does not apply to folders — it can still be set for the items inside.`,
    library_folderInheritLabel: 'Items inside (descendants)',

    // ── Library Insert Viewer (element-type create audit) ─────────────────
    libraryInsertViewer_menuLabel: 'Library Insert Viewer',
    libraryInsertViewer_headline: 'Library Element Type Access Viewer',
    libraryInsertViewer_intro: 'Shows which library element types a user group or user may create, resolved across all their groups. Click a row to see the reasoning.',

    // ── Library element-type create permissions ───────────────────────────
    elementTypePermissions_menuLabel: 'Library Element Type Permissions',
    elementTypePermissions_headline: 'Library Element Type Permissions Editor',
    elementTypePermissions_intro: 'Control which element types each user group may create in the Library. Element types are creatable by default; set Allow or Deny — with an optional priority override — to control how the choice resolves when a user belongs to several groups.',
    elementTypePermissions_typeHeader: 'Element Type',
    elementTypePermissions_verbCreate: 'Create in Library',
    elementTypePermissions_noTypes: 'No library element types found. Mark a document type as an element type and enable “Allow in Library”.',
    elementType_dialogHeadline: (type: string) => `Create permission for ‘${type}’ in the Library`,
    elementType_inheritLabel: 'Not set (allowed by default)',
    elementType_allowLabel: 'Allow (creatable in the Library)',
    elementType_denyLabel: 'Deny (hidden from the Library)',
    elementType_previewInherit: 'No explicit rule. This element type is creatable in the Library by default.',
    elementType_previewSet: (action: string) => `${action} creating this element type in the Library.`,

    // ── Live updates & conflicts ────────────────────────────────────────
    liveUpdated: 'Updated just now',
    liveRefresh: 'Refresh',
    liveRefreshing: 'Updating…',
    liveRefreshFailed: 'Refresh failed',
    liveConflictTitle: 'Someone changed these permissions while you were editing',
    liveConflictBody: '%0% of your unsaved changes collide with what is stored now. Nothing of yours has been changed.',
    liveConflictBodyOne: 'One of your unsaved changes collides with what is stored now. Nothing of yours has been changed.',
    liveLoadStored: 'Load stored values',
    liveKeepMine: 'Keep my changes',
    liveFlagLegend: 'Changed by someone else since you loaded',
    conflictDialogTitle: 'Overwrite the stored changes?',
    conflictDialogBody: 'Saving replaces what is stored now. %0% changes made by someone else will be lost, and this cannot be undone.',
    conflictDialogBodyOne: 'Saving replaces what is stored now. One change made by someone else will be lost, and this cannot be undone.',
    conflictStoredLabel: 'stored',
    conflictYoursLabel: 'yours',
    conflictOverwrite: 'Overwrite anyway',
    conflictCancel: 'Cancel',
    scopeConflictTitle: 'Someone changed this permission while you had this window open',
    scopeConflictStored: 'Stored now: %0%',
    scopeConflictHint: 'Choose which one to use before you apply.',
    scopeConflictUseStored: 'Use stored value',
    scopeConflictKeepMine: 'Keep my choice',
    scopeConflictKeeping: 'Applying replaces what is stored now: %0%',

    // ── Unsaved-changes prompt ──────────────────────────────────────────
    discardPromptTitle: 'Discard unsaved changes?',
    discardPromptBody: 'You have unsaved permission changes. If you continue, they will be discarded and cannot be recovered.',
    discardPromptStay: 'Keep editing',
    discardPromptConfirm: 'Discard changes',
  },
} satisfies UmbLocalizationDictionary;
