using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Web.Common.Authorization;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Services;
using Umbraco.Community.AdvancedPermissions.Services.StartNodes;
using Umbraco.Community.AdvancedPermissions.Security;

namespace Umbraco.Community.AdvancedPermissions.Controllers;

/// <summary>
/// Management API for the document-type permission editor and the Create Audit view.
/// </summary>
/// <remarks>
/// <para>
/// A management surface (doc-type editor + Create Audit) exposing a mutating save endpoint, so it is
/// gated on Users-section access.
/// </para>
/// <para>
/// About create rules only. Rules for one document type are stored under the same key, but these endpoints
/// neither return nor touch them: see <c>AdvancedPermissionsRulesController</c>.
/// </para>
/// </remarks>
/// <param name="docTypeService">The doc-type permission service, without the rules for one document type.</param>
/// <param name="docTypeRepository">The doc-type permission repository (raw entry lookups for the reasoning dialog).</param>
/// <param name="contentTypeService">The Umbraco content-type service used to list doc-types.</param>
/// <param name="entityService">Used to resolve content node paths for the audit.</param>
/// <param name="userService">Used to look up the audited user's groups.</param>
/// <param name="startNodeAccessService">Classifies the audited node against the subject's start nodes.</param>
/// <param name="authorizer">Decides which groups, nodes and users the current user may change or see.</param>
[ApiVersion("1.0")]
[Authorize(Policy = AuthorizationPolicies.SectionAccessUsers)]
public sealed class DocTypePermissionsController(
    [FromKeyedServices(CreateRuleService.ServiceKey)] IDocTypePermissionService docTypeService,
    IDocTypePermissionRepository docTypeRepository,
    IContentTypeService contentTypeService,
    IEntityService entityService,
    IUserService userService,
    IStartNodeAccessService startNodeAccessService,
    IPermissionManagementAuthorizer authorizer)
    : AdvancedPermissionsControllerBase
{
    /// <summary>
    /// The verbs the save endpoints accept: the document-type verbs and the library element-type
    /// verbs, because one table and one editor serve both and the save endpoints take either family
    /// for any content type.
    /// </summary>
    private static readonly IReadOnlyList<string> AcceptedVerbs =
        [.. AdvancedPermissionsConstants.DocTypeVerbs, .. AdvancedPermissionsConstants.ElementTypeVerbs];

    /// <summary>What the accepted verb set is called in a validation error message.</summary>
    private const string AcceptedVerbsDescription = "doc-type or element-type permission verb";

    private readonly IAdvancedPermissionService? _permissionService;
    private readonly ContentTypeOfNodeCache? _contentTypes;

    /// <summary>
    /// Creates the controller with what the audit needs to say whether the subject may create at a node at all.
    /// The one the framework uses.
    /// </summary>
    /// <param name="docTypeService">The doc-type permission service, without the rules for one document type.</param>
    /// <param name="docTypeRepository">The doc-type permission repository.</param>
    /// <param name="contentTypeService">The Umbraco content-type service used to list doc-types.</param>
    /// <param name="entityService">Used to resolve content node paths for the audit.</param>
    /// <param name="userService">Used to look up the audited user's groups.</param>
    /// <param name="startNodeAccessService">Classifies the audited node against the subject's start nodes.</param>
    /// <param name="authorizer">Decides which groups, nodes and users the current user may change or see.</param>
    /// <param name="permissionService">
    /// Resolves the Create permission. Without it the audit leaves that out, like in earlier releases.
    /// </param>
    /// <param name="appCaches">
    /// Umbraco's application caches, in which the audit leaves the document type of the node, so that a rule for
    /// one document type doesn't cost an extra read per node.
    /// </param>
    [ActivatorUtilitiesConstructor]
    public DocTypePermissionsController(
        [FromKeyedServices(CreateRuleService.ServiceKey)] IDocTypePermissionService docTypeService,
        IDocTypePermissionRepository docTypeRepository,
        IContentTypeService contentTypeService,
        IEntityService entityService,
        IUserService userService,
        IStartNodeAccessService startNodeAccessService,
        IPermissionManagementAuthorizer authorizer,
        IAdvancedPermissionService? permissionService = null,
        AppCaches? appCaches = null)
        : this(docTypeService, docTypeRepository, contentTypeService, entityService, userService, startNodeAccessService, authorizer)
    {
        _permissionService = permissionService;
        _contentTypes = appCaches is null ? null : new ContentTypeOfNodeCache(appCaches);
    }

    /// <summary>
    /// Lists every non-element document type. Used by the editor's doc-type picker.
    /// </summary>
    /// <returns>The list of non-element doc-types.</returns>
    [HttpGet("doc-type-permissions/doc-types", Name = "GetDocTypes")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<IReadOnlyList<DocTypeListItemModel>>(StatusCodes.Status200OK)]
    [EndpointSummary("Lists non-element document types.")]
    public IActionResult GetDocTypes()
    {
        var allTypes = contentTypeService.GetAll();
        var items = allTypes
            .Where(ct => !ct.IsElement)
            .OrderBy(ct => ct.Name, StringComparer.OrdinalIgnoreCase)
            .Select(ct => new DocTypeListItemModel(
                ct.Key,
                ct.Alias,
                ct.Name ?? ct.Alias,
                ct.Icon))
            .ToList();

        return Ok(items);
    }

    /// <summary>
    /// Lists every element type that is allowed in the Library (<c>IsElement &amp;&amp; AllowedInLibrary</c>).
    /// Used by the type editor's element-type picker for library create-filtering.
    /// </summary>
    /// <returns>The list of library-allowed element types.</returns>
    [HttpGet("doc-type-permissions/element-types", Name = "GetLibraryElementTypes")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<IReadOnlyList<DocTypeListItemModel>>(StatusCodes.Status200OK)]
    [EndpointSummary("Lists element types allowed in the Library.")]
    public IActionResult GetElementTypes()
    {
        var items = contentTypeService.GetAll()
            .Where(ct => ct.IsElement && ct.AllowedInLibrary)
            .OrderBy(ct => ct.Name, StringComparer.OrdinalIgnoreCase)
            .Select(ct => new DocTypeListItemModel(
                ct.Key,
                ct.Alias,
                ct.Name ?? ct.Alias,
                ct.Icon))
            .ToList();

        return Ok(items);
    }

    /// <summary>
    /// Gets all stored entries for a selected (role, doc-type) combination, grouped by node with
    /// each node's own concurrency stamp. The editor uses these to render the tree with the
    /// current state per node, and sends the stamp back when saving that node's triple.
    /// </summary>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <param name="roleAlias">The role alias selected in the editor.</param>
    /// <param name="contentTypeKey">The doc-type selected in the editor.</param>
    /// <returns>One entry per node that has stored entries for the combination.</returns>
    [HttpGet("doc-type-permissions", Name = "GetForEditor")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<IReadOnlyList<DocTypeEditorNodeResponseModel>>(StatusCodes.Status200OK)]
    [EndpointSummary("Gets all doc-type permission entries for a (role, content-type) combination.")]
    public async Task<IActionResult> GetForEditor(
        CancellationToken cancellationToken,
        string roleAlias,
        Guid contentTypeKey)
    {
        var entries = await docTypeService.GetEditorEntriesAsync(roleAlias, contentTypeKey, cancellationToken);

        // Grouped by node because the stamp has to describe each node's own set of entries, not the
        // whole result together, and is computed from the mapped models so it matches the body.
        var byNode = entries
            .GroupBy(e => e.NodeKey)
            .Select(g =>
            {
                var mapped = g.Select(MapDocTypeEntry).ToList();
                return new DocTypeEditorNodeResponseModel(g.Key, mapped, mapped.ComputeFromResponse());
            })
            .ToList();

        return Ok(byNode);
    }

    /// <summary>
    /// Saves (replaces) the entries for a (node, role, content-type) triple. Empty list clears.
    /// </summary>
    /// <param name="request">The entries to save.</param>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <returns>
    /// <see cref="StatusCodes.Status200OK"/> on success, or <see cref="StatusCodes.Status409Conflict"/>
    /// when <see cref="SaveDocTypePermissionsRequestModel.ExpectedStamp"/> no longer matches what is stored.
    /// </returns>
    [HttpPut("doc-type-permissions", Name = "PutDocTypePermissions")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<BatchSaveDocTypeConflictResponseModel>(StatusCodes.Status409Conflict)]
    [EndpointSummary("Saves (replaces) doc-type permission entries for a node+role+content-type triple.")]
    public async Task<IActionResult> Save(
        [FromBody] SaveDocTypePermissionsRequestModel request,
        CancellationToken cancellationToken)
    {
        if (!authorizer.CanManageRole(request.RoleAlias) || !authorizer.CanManageNode(request.NodeKey))
        {
            return ForbiddenToManage(request.RoleAlias, request.NodeKey);
        }

        return await PermissionSaveRequests.SaveDocTypeAsync(
            docTypeService,
            request,
            AcceptedVerbs,
            AcceptedVerbsDescription,
            MapDocTypeEntry,
            cancellationToken);
    }

    /// <summary>
    /// Replaces doc-type permission entries for several node, user group and document type triples
    /// at once, refusing the whole batch if any triple has changed since the client read it.
    /// </summary>
    /// <remarks>
    /// All or nothing, deliberately - same reasoning as
    /// <see cref="AdvancedPermissionsPermissionController.BatchSavePermissions"/>. The one
    /// structural difference is the extra <c>ContentTypeKey</c> dimension: every key this endpoint
    /// compares, guards or reports on is the full (node, role, content-type) triple, never just
    /// the node and role. The stamp check is made by the write itself, inside its transaction,
    /// never in this controller.
    /// </remarks>
    /// <param name="request">The triples to write, each with the stamp the client read.</param>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <returns>
    /// <see cref="StatusCodes.Status200OK"/> with the new stamp per triple, or
    /// <see cref="StatusCodes.Status409Conflict"/> naming the triples that moved.
    /// </returns>
    [HttpPut("doc-type-permissions/batch", Name = "PutDocTypePermissionsBatch")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<IReadOnlyList<BatchSavedDocTypeStamp>>(StatusCodes.Status200OK)]
    [ProducesResponseType<BatchSaveDocTypeConflictResponseModel>(StatusCodes.Status409Conflict)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [EndpointSummary("Saves doc-type permission entries for several node+role+content-type triples at once, all or nothing.")]
    public async Task<IActionResult> BatchSaveDocTypePermissions(
        [FromBody] BatchSaveDocTypePermissionsRequestModel request,
        CancellationToken cancellationToken)
    {
        // Authorize every triple before anything else: the batch is all or nothing, so one triple the
        // user may not change refuses the lot rather than riding along with the ones they may change.
        foreach (var node in request.Nodes)
        {
            if (!authorizer.CanManageRole(node.RoleAlias) || !authorizer.CanManageNode(node.NodeKey))
            {
                return ForbiddenToManage(node.RoleAlias, node.NodeKey);
            }
        }

        return await PermissionSaveRequests.SaveDocTypeBatchAsync(
            docTypeService,
            request,
            AcceptedVerbs,
            AcceptedVerbsDescription,
            MapDocTypeEntry,
            cancellationToken);
    }

    /// <summary>
    /// Tree-style audit endpoint: for one node, returns one row per non-element doc-type with
    /// whether the audited subject may create it, plus an <c>IsInAllowedChildren</c> flag so
    /// the UI can render a distinct `n/a` state when the type is structurally disallowed under
    /// the parent (regardless of resolver outcome).
    ///
    /// Supply EITHER <paramref name="userKey"/> (audits a user — all their groups plus $everyone)
    /// or <paramref name="roleAlias"/> (audits a single role — just that role plus $everyone).
    /// </summary>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <param name="nodeKey">
    /// The parent node, or <c>AdvancedPermissionsConstants.VirtualRootNodeKey</c> for root-level audits.
    /// </param>
    /// <param name="userKey">The user whose effective permissions to compute. Mutually exclusive with <paramref name="roleAlias"/>.</param>
    /// <param name="roleAlias">A specific role to audit. Mutually exclusive with <paramref name="userKey"/>.</param>
    [HttpGet("doc-type-permissions/audit-for-node", Name = "GetDocTypeAudit")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<DocTypeAuditForNodeResponseModel>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    [EndpointSummary("Audits which doc-types a subject may create under a given parent (tree-style).")]
    public async Task<IActionResult> AuditForNode(
        CancellationToken cancellationToken,
        Guid nodeKey,
        Guid? userKey = null,
        string? roleAlias = null)
    {
        var hasUser = userKey.HasValue && userKey.Value != Guid.Empty;
        var hasRole = !string.IsNullOrWhiteSpace(roleAlias);
        if (hasUser == hasRole)
        {
            return BadRequest(new ProblemDetails
            {
                Title = "Invalid subject",
                Detail = "Supply exactly one of userKey or roleAlias.",
                Status = StatusCodes.Status400BadRequest,
            });
        }

        if (hasUser && !await authorizer.CanViewUserAsync(userKey!.Value))
        {
            return ForbiddenProblem("Only administrators may look at an administrator's access.");
        }

        IReadOnlyList<string> roleAliases;
        if (hasUser)
        {
            var user = await userService.GetAsync(userKey!.Value);
            if (user is null)
            {
                return NotFound(new ProblemDetails
                {
                    Title = "User not found",
                    Detail = $"No user with key {userKey}.",
                    Status = StatusCodes.Status404NotFound,
                });
            }
            var aliases = new List<string>(user.Groups.Count() + 1);
            aliases.AddRange(user.Groups.Select(g => g.Alias));
            aliases.Add(AdvancedPermissionsConstants.EveryoneRoleAlias);
            roleAliases = aliases;
        }
        else
        {
            // Role mode: just the chosen role + $everyone.
            roleAliases = [roleAlias!, AdvancedPermissionsConstants.EveryoneRoleAlias];
        }

        var isVirtualRoot = nodeKey == AdvancedPermissionsConstants.VirtualRootNodeKey;
        // Read once: the same path resolves the rows and classifies the node against start nodes.
        var nodePath = isVirtualRoot ? Constants.System.RootString : GetDocumentPath(nodeKey, entityService);
        Guid? contentTypeOfNode = null;
        IReadOnlyList<Guid> path = isVirtualRoot
            ? [AdvancedPermissionsConstants.VirtualRootNodeKey]
            : nodePath is null ? [] : BuildPathFromRoot(nodePath, entityService, out contentTypeOfNode);
        var nodeExists = path.Count > 0;
        if (!nodeExists)
        {
            path = [AdvancedPermissionsConstants.VirtualRootNodeKey];
        }

        var allowedChildren = await GetAllowedChildrenKeysAsync(nodeKey, isVirtualRoot);

        var candidates = contentTypeService.GetAll()
            .Where(ct => !ct.IsElement)
            .OrderBy(ct => ct.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var rows = new List<DocTypeAuditForNodeRowResponseModel>(candidates.Count);
        foreach (var ct in candidates)
        {
            var effective = await docTypeService.ResolveCreateForRolesAsync(
                roleAliases,
                path,
                ct.Key,
                cancellationToken: cancellationToken);

            rows.Add(new DocTypeAuditForNodeRowResponseModel(
                ContentTypeKey: ct.Key,
                ContentTypeAlias: ct.Alias,
                ContentTypeName: ct.Name ?? ct.Alias,
                ContentTypeIcon: ct.Icon,
                IsAllowed: effective.IsAllowed,
                IsExplicit: effective.IsExplicit,
                IsInAllowedChildren: allowedChildren.Contains(ct.Key),
                Reasoning: effective.Reasoning.Select(MapReasoning).ToList(),
                WasPriorityOverrideActive: effective.WasPriorityOverrideActive,
                SuppressedReasoning: (effective.SuppressedReasoning ?? []).Select(MapReasoning).ToList())
            {
                GaveWayReasoning = effective.GaveWayReasoning?.Select(MapReasoning).ToList(),
            });
        }

        var scope = hasUser
            ? await startNodeAccessService.GetScopeForUserAsync(userKey!.Value, StartNodeTree.Content)
            : await startNodeAccessService.GetScopeForUserGroupAsync(roleAlias!, StartNodeTree.Content);
        var access = scope is null
            ? StartNodeAccess.Accessible
            : nodePath is null
                ? StartNodeAccess.NotVisible
                : startNodeAccessService.Classify(scope, nodePath);

        EffectivePermission? create = null;
        if (nodeExists && _permissionService is not null)
        {
            if (hasUser)
            {
                _contentTypes?.Offer(userKey!.Value, nodeKey, contentTypeOfNode);
                create = await _permissionService.ResolveAsync(
                    userKey!.Value, nodeKey, path, AdvancedPermissionsConstants.VerbCreate, cancellationToken);
            }
            else
            {
                foreach (var alias in roleAliases)
                {
                    _contentTypes?.Offer(alias, nodeKey, contentTypeOfNode);
                }

                create = await _permissionService.ResolveForRolesAsync(
                    [.. roleAliases.Distinct(StringComparer.Ordinal)],
                    nodeKey,
                    path,
                    AdvancedPermissionsConstants.VerbCreate,
                    cancellationToken);
            }
        }

        return Ok(new DocTypeAuditForNodeResponseModel(nodeKey, rows, access.ToString())
        {
            CreatePermission = create is null ? null : MapEffective(create),
        });
    }

    /// <summary>
    /// Audits which library element types a subject may create. Library element-type create-filtering is
    /// section-global (Umbraco supplies no parent context for Library creates), so this resolves every
    /// library element type (<c>IsElement &amp;&amp; AllowedInLibrary</c>) at the virtual root against the
    /// element-type verb and returns one row per type. The response reuses the per-node audit shape with
    /// the virtual-root key; every row is flagged as an allowed child because the candidate list is already
    /// the library-allowed set.
    ///
    /// Supply EITHER <paramref name="userKey"/> (audits a user — all their groups plus <c>$everyone</c>)
    /// or <paramref name="roleAlias"/> (audits a single role — that role plus <c>$everyone</c>).
    /// </summary>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <param name="userKey">The user to audit. Mutually exclusive with <paramref name="roleAlias"/>.</param>
    /// <param name="roleAlias">The role to audit. Mutually exclusive with <paramref name="userKey"/>.</param>
    [HttpGet("doc-type-permissions/element-types/audit", Name = "GetElementTypeAudit")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<DocTypeAuditForNodeResponseModel>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    [EndpointSummary("Audits which library element types a subject may create (section-global).")]
    public async Task<IActionResult> ElementTypeAudit(
        CancellationToken cancellationToken,
        Guid? userKey = null,
        string? roleAlias = null)
    {
        var hasUser = userKey.HasValue && userKey.Value != Guid.Empty;
        var hasRole = !string.IsNullOrWhiteSpace(roleAlias);
        if (hasUser == hasRole)
        {
            return BadRequest(new ProblemDetails
            {
                Title = "Invalid subject",
                Detail = "Supply exactly one of userKey or roleAlias.",
                Status = StatusCodes.Status400BadRequest,
            });
        }

        if (hasUser && !await authorizer.CanViewUserAsync(userKey!.Value))
        {
            return ForbiddenProblem("Only administrators may look at an administrator's access.");
        }

        IReadOnlyList<string> roleAliases;
        if (hasUser)
        {
            var user = await userService.GetAsync(userKey!.Value);
            if (user is null)
            {
                return NotFound(new ProblemDetails
                {
                    Title = "User not found",
                    Detail = $"No user with key {userKey}.",
                    Status = StatusCodes.Status404NotFound,
                });
            }
            var aliases = new List<string>(user.Groups.Count() + 1);
            aliases.AddRange(user.Groups.Select(g => g.Alias));
            aliases.Add(AdvancedPermissionsConstants.EveryoneRoleAlias);
            roleAliases = aliases;
        }
        else
        {
            roleAliases = [roleAlias!, AdvancedPermissionsConstants.EveryoneRoleAlias];
        }

        // Section-global: resolve at the virtual root for every library-allowed element type.
        IReadOnlyList<Guid> path = [AdvancedPermissionsConstants.VirtualRootNodeKey];

        var candidates = contentTypeService.GetAll()
            .Where(ct => ct.IsElement && ct.AllowedInLibrary)
            .OrderBy(ct => ct.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var rows = new List<DocTypeAuditForNodeRowResponseModel>(candidates.Count);
        foreach (var ct in candidates)
        {
            var effective = await docTypeService.ResolveCreateForRolesAsync(
                roleAliases,
                path,
                ct.Key,
                AdvancedPermissionsConstants.VerbElementCreateOfType,
                cancellationToken);

            rows.Add(new DocTypeAuditForNodeRowResponseModel(
                ContentTypeKey: ct.Key,
                ContentTypeAlias: ct.Alias,
                ContentTypeName: ct.Name ?? ct.Alias,
                ContentTypeIcon: ct.Icon,
                IsAllowed: effective.IsAllowed,
                IsExplicit: effective.IsExplicit,
                IsInAllowedChildren: true,
                Reasoning: effective.Reasoning.Select(MapReasoning).ToList(),
                WasPriorityOverrideActive: effective.WasPriorityOverrideActive,
                SuppressedReasoning: (effective.SuppressedReasoning ?? []).Select(MapReasoning).ToList()));
        }

        // Element-type creation is section-global, so the verdict is per subject: blocked only when the
        // subject cannot reach the Library at all. A restricted subject still creates inside its folders.
        var scope = hasUser
            ? await startNodeAccessService.GetScopeForUserAsync(userKey!.Value, StartNodeTree.Element)
            : await startNodeAccessService.GetScopeForUserGroupAsync(roleAlias!, StartNodeTree.Element);
        var access = scope?.State == StartNodeSubjectState.NoAccess
            ? StartNodeAccess.NotVisible
            : StartNodeAccess.Accessible;

        return Ok(new DocTypeAuditForNodeResponseModel(AdvancedPermissionsConstants.VirtualRootNodeKey, rows, access.ToString()));
    }

    /// <summary>
    /// Returns the inheritance path for a node together with all stored doc-type entries along
    /// that path filtered to the supplied content-type-key. Powers the reasoning dialog of the
    /// tree-style audit.
    /// </summary>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <param name="nodeKey">The audited node, or virtual root.</param>
    /// <param name="contentTypeKey">The doc-type whose reasoning to surface.</param>
    [HttpGet("doc-type-permissions/path-entries", Name = "GetDocTypePathEntries")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<DocTypePathEntriesResponseModel>(StatusCodes.Status200OK)]
    [EndpointSummary("Gets the inheritance path and stored doc-type entries along that path for a content-type.")]
    public async Task<IActionResult> PathEntries(
        CancellationToken cancellationToken,
        Guid nodeKey,
        Guid contentTypeKey)
    {
        if (GetCreateRulePath(nodeKey, entityService, authorizer) is not { } pathNodes)
        {
            return ForbiddenProblem("This node is outside your start nodes.");
        }

        var entries = CreateRuleService.WithoutContentTypeRules(await docTypeRepository.GetByContentTypeAndNodesAsync(
            contentTypeKey,
            pathNodes.Select(p => p.Key),
            cancellationToken));

        return Ok(new DocTypePathEntriesResponseModel(pathNodes, entries.Select(MapPathEntry).ToList()));
    }

    /// <summary>
    /// Resolves the set of doc-type keys structurally allowed as children of the supplied parent.
    /// For the virtual root, returns the set of doc-types flagged <c>IsAllowedAsRoot</c>.
    /// </summary>
    /// <param name="parentNodeKey">The parent node key, or virtual root.</param>
    /// <param name="isVirtualRoot">Whether the parent is the virtual root.</param>
    /// <returns>A set of doc-type keys structurally permitted under the parent.</returns>
    private Task<HashSet<Guid>> GetAllowedChildrenKeysAsync(Guid parentNodeKey, bool isVirtualRoot)
    {
        if (isVirtualRoot)
        {
            return Task.FromResult(contentTypeService.GetAll()
                .Where(ct => !ct.IsElement && ct.AllowedAsRoot)
                .Select(ct => ct.Key)
                .ToHashSet());
        }

        // Resolve the parent's content type, then read its allowed-children list
        var parent = entityService.Get(parentNodeKey, UmbracoObjectTypes.Document);
        if (parent is null)
        {
            return Task.FromResult(new HashSet<Guid>());
        }

        // The parent's content-type key comes through IContentEntitySlim
        if (parent is not IContentEntitySlim slim)
        {
            return Task.FromResult(new HashSet<Guid>());
        }

        var parentContentType = contentTypeService.Get(slim.ContentTypeAlias);
        if (parentContentType?.AllowedContentTypes is null)
        {
            return Task.FromResult(new HashSet<Guid>());
        }

        return Task.FromResult(parentContentType.AllowedContentTypes
            .Select(c => c.Key)
            .Where(k => k != Guid.Empty)
            .ToHashSet());
    }
}
