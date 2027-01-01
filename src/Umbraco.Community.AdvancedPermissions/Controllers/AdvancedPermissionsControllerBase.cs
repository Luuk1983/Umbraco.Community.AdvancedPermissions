using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Umbraco.Cms.Api.Management.Controllers;
using Umbraco.Cms.Api.Management.Routing;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Security;
using Umbraco.Community.AdvancedPermissions.Services;

namespace Umbraco.Community.AdvancedPermissions.Controllers;

/// <summary>
/// Base controller for all Advanced Security management API endpoints.
/// Provides shared utilities for building paths from root and mapping domain models to view models.
/// </summary>
/// <remarks>
/// The base only inherits the backoffice-access gate from <see cref="ManagementApiControllerBase"/>
/// (every endpoint still requires an authenticated backoffice user). The Users-section gate is applied
/// per management controller/action instead of here, because a base-class authorization attribute
/// inherits to every endpoint and cannot be removed by a derived controller — which previously forced
/// even the element current-user endpoint (used to gate library editing) behind the Users section and
/// left library content read-only for users without that section. See the individual controllers for
/// where the section gate is applied.
/// </remarks>
[VersionedApiBackOfficeRoute("advanced-permissions")]
[ApiExplorerSettings(GroupName = "Advanced Permissions")]
public abstract class AdvancedPermissionsControllerBase : ManagementApiControllerBase
{
    /// <summary>
    /// Builds an ordered list of content node keys from the tree root to (and including) the given node.
    /// Returns an empty list if the node is not found.
    /// </summary>
    /// <param name="nodeKey">The key of the target content node.</param>
    /// <param name="entityService">The Umbraco entity service.</param>
    /// <returns>An ordered list of node keys from root to the target node (inclusive).</returns>
    protected internal static IReadOnlyList<Guid> BuildPathFromRoot(Guid nodeKey, IEntityService entityService)
    {
        var path = GetDocumentPath(nodeKey, entityService);
        return path is null ? [] : BuildPathFromRoot(path, entityService);
    }

    /// <summary>
    /// Builds an ordered list of content node keys from the tree root to (and including) the node a
    /// materialised path ends at. For callers that already read the path and need it again, for
    /// example to classify the node against start nodes, so it is read once.
    /// </summary>
    /// <param name="path">The document's materialised path, e.g. <c>-1,1050,1063</c>.</param>
    /// <param name="entityService">The Umbraco entity service.</param>
    /// <returns>An ordered list of node keys from root to the target node (inclusive).</returns>
    protected static IReadOnlyList<Guid> BuildPathFromRoot(string path, IEntityService entityService) =>
        BuildPathFromRoot(path, entityService, out _);

    /// <summary>
    /// Builds the same list as <see cref="BuildPathFromRoot(string, IEntityService)"/> and also gives the
    /// document type of the node the path ends at, which comes along with the nodes.
    /// </summary>
    /// <param name="path">The document's materialised path, e.g. <c>-1,1050,1063</c>.</param>
    /// <param name="entityService">The Umbraco entity service.</param>
    /// <param name="contentTypeKey">The document type of the last node, if known.</param>
    /// <returns>An ordered list of node keys from root to the target node (inclusive).</returns>
    protected static IReadOnlyList<Guid> BuildPathFromRoot(string path, IEntityService entityService, out Guid? contentTypeKey)
    {
        contentTypeKey = null;
        var pathIds = path
            .Split(',')
            .Select(s => int.TryParse(s, out var id) ? id : 0)
            .Where(id => id > 0)
            .ToArray();

        if (pathIds.Length == 0)
        {
            return [];
        }

        var idToNode = entityService
            .GetAll(UmbracoObjectTypes.Document, pathIds)
            .ToDictionary(e => e.Id);

        var result = new List<Guid>(pathIds.Length);
        foreach (var id in pathIds)
        {
            if (idToNode.TryGetValue(id, out IEntitySlim? node))
            {
                result.Add(node.Key);
                contentTypeKey = ContentTypeOfNodeCache.ContentTypeOf(node);
            }
        }

        return result;
    }

    /// <summary>
    /// Gets a document's materialised path (e.g. <c>-1,1050,1063</c>), read fresh from the database.
    /// </summary>
    /// <param name="nodeKey">The document key.</param>
    /// <param name="entityService">The Umbraco entity service.</param>
    /// <returns>The path, or <see langword="null"/> when the document does not exist.</returns>
    protected static string? GetDocumentPath(Guid nodeKey, IEntityService entityService) =>
        entityService.GetAllPaths(UmbracoObjectTypes.Document, nodeKey).FirstOrDefault()?.Path;

    /// <summary>
    /// Finds out which nodes the current user can see in the content tree.
    /// </summary>
    /// <param name="nodeKeys">The nodes to look at. The virtual root is always visible.</param>
    /// <param name="entityService">The Umbraco entity service.</param>
    /// <param name="authorizer">Decides which nodes the current user may see.</param>
    /// <param name="cancellationToken">Checked before every batch.</param>
    /// <returns>The nodes that exist, are not in the recycle bin and are within the user's start-node branch.</returns>
    private protected static HashSet<Guid> GetVisibleNodes(
        IEnumerable<Guid> nodeKeys,
        IEntityService entityService,
        IPermissionManagementAuthorizer authorizer,
        CancellationToken cancellationToken)
    {
        HashSet<Guid> visible = [AdvancedPermissionsConstants.VirtualRootNodeKey];

        // In batches, and never with an empty list: see RuleTree.
        foreach (var keys in nodeKeys.Distinct().Where(key => !visible.Contains(key)).ToList().Chunk(RuleTree.BatchSize))
        {
            cancellationToken.ThrowIfCancellationRequested();
            visible.UnionWith(entityService
                .GetAll(UmbracoObjectTypes.Document, keys)
                .Where(node => !node.Trashed && authorizer.CanSeeNode(node.Path))
                .Select(node => node.Key));
        }

        return visible;
    }

    /// <summary>
    /// Lists the nodes whose create rules count for a node: the whole site and the nodes from the top down to the
    /// node itself. At the top level, and for a node that doesn't exist, that is the whole site only.
    /// </summary>
    /// <param name="nodeKey">The node, or the virtual root for the top level.</param>
    /// <param name="entityService">The Umbraco entity service.</param>
    /// <param name="authorizer">Decides which nodes the current user may see.</param>
    /// <returns>The nodes, or <see langword="null"/> when the node is outside the current user's start nodes.</returns>
    private protected static IReadOnlyList<PathNodeModel>? GetCreateRulePath(
        Guid nodeKey,
        IEntityService entityService,
        IPermissionManagementAuthorizer authorizer)
    {
        var isVirtualRoot = nodeKey == AdvancedPermissionsConstants.VirtualRootNodeKey;

        // The path lists the names of the node and its ancestors: only show it for a node in the user's own
        // start-node branch.
        var documentPath = isVirtualRoot ? null : GetDocumentPath(nodeKey, entityService);
        if (documentPath is not null && !authorizer.CanSeeNode(documentPath))
        {
            return null;
        }

        var contentPath = documentPath is null ? [] : BuildPathFromRoot(documentPath, entityService);

        var pathNodes = new List<PathNodeModel>
        {
            new(
                AdvancedPermissionsConstants.VirtualRootNodeKey,
                AdvancedPermissionsConstants.EveryoneRoleDisplayName,
                "icon-globe"),
        };

        if (contentPath.Count > 0)
        {
            var entities = entityService
                .GetAll(UmbracoObjectTypes.Document, contentPath.ToArray())
                .ToDictionary(e => e.Key);

            foreach (var key in contentPath)
            {
                if (entities.TryGetValue(key, out var entity))
                {
                    var icon = entity is IContentEntitySlim contentSlim ? contentSlim.ContentTypeIcon : null;
                    pathNodes.Add(new PathNodeModel(key, entity.Name ?? string.Empty, icon));
                }
            }
        }

        return pathNodes;
    }

    /// <summary>
    /// Builds the <c>403 Forbidden</c> returned when the current user may not change or see what was asked
    /// for, with a readable reason the backoffice can show.
    /// </summary>
    /// <param name="detail">Why the request was refused.</param>
    /// <returns>The 403 result.</returns>
    protected ObjectResult ForbiddenProblem(string detail) =>
        StatusCode(
            StatusCodes.Status403Forbidden,
            new ProblemDetails
            {
                Title = "Not allowed",
                Detail = detail,
                Status = StatusCodes.Status403Forbidden,
            });

    /// <summary>
    /// The refusal for a write to a user group or node the current user may not change.
    /// </summary>
    /// <param name="roleAlias">The user group alias.</param>
    /// <param name="nodeKey">The node key.</param>
    /// <returns>The 403 result.</returns>
    protected ObjectResult ForbiddenToManage(string roleAlias, Guid nodeKey) =>
        ForbiddenProblem(
            $"You may not change the permissions of user group '{roleAlias}' on node '{nodeKey}'. " +
            "Only administrators may change other user groups, the All Users group, or nodes outside their own start nodes.");

    /// <summary>
    /// Maps a domain <see cref="AdvancedPermissionEntry"/> to an API <see cref="PermissionEntryResponseModel"/>.
    /// </summary>
    /// <param name="entry">The domain entry to map.</param>
    /// <returns>The mapped response model.</returns>
    protected static PermissionEntryResponseModel MapEntry(AdvancedPermissionEntry entry) =>
        new(
            entry.Id,
            entry.NodeKey,
            entry.RoleAlias,
            entry.Verb,
            entry.State.ToString(),
            entry.Scope.ToString(),
            entry.IsPriorityOverride);

    /// <summary>
    /// Maps a domain entry of the document type table to the API response shape.
    /// </summary>
    /// <param name="entry">The domain entry.</param>
    /// <returns>The response model.</returns>
    private protected static DocTypePermissionEntryResponseModel MapDocTypeEntry(DocTypePermissionEntry entry) =>
        new(
            entry.Id,
            entry.NodeKey,
            entry.ContentTypeKey,
            entry.RoleAlias,
            entry.Verb,
            entry.State.ToString(),
            entry.Scope.ToString(),
            entry.IsPriorityOverride);

    /// <summary>Maps a domain entry of the document type table to the API shape along a path.</summary>
    /// <param name="entry">The domain entry.</param>
    /// <returns>The response model.</returns>
    private protected static DocTypePathEntryResponseModel MapPathEntry(DocTypePermissionEntry entry) =>
        new(
            entry.Id,
            entry.NodeKey,
            entry.ContentTypeKey,
            entry.RoleAlias,
            entry.Verb,
            entry.State.ToString(),
            entry.Scope.ToString(),
            entry.IsPriorityOverride);

    /// <summary>
    /// Maps a domain <see cref="EffectivePermission"/> to an API <see cref="EffectivePermissionItem"/>.
    /// </summary>
    /// <param name="ep">The effective permission to map.</param>
    /// <returns>The mapped item.</returns>
    protected static EffectivePermissionItem MapEffective(EffectivePermission ep) =>
        new(
            ep.Verb,
            ep.IsAllowed,
            ep.IsExplicit,
            ep.Reasoning.Select(MapReasoning).ToList(),
            ep.WasPriorityOverrideActive,
            (ep.SuppressedReasoning ?? []).Select(MapReasoning).ToList())
        {
            GaveWayReasoning = ep.GaveWayReasoning?.Select(MapReasoning).ToList(),
        };

    /// <summary>
    /// Maps a single <see cref="PermissionReasoning"/> entry to the API <see cref="ReasoningItem"/>.
    /// </summary>
    /// <param name="r">The domain reasoning entry.</param>
    /// <returns>The mapped item.</returns>
    private protected static ReasoningItem MapReasoning(PermissionReasoning r) =>
        new(
            r.ContributingRole,
            r.State.ToString(),
            r.IsExplicit,
            r.SourceNodeKey,
            r.SourceScope?.ToString(),
            r.IsFromGroupDefault,
            r.IsPriorityOverride)
        {
            ContentTypeKey = r.ContentTypeKey,
        };
}
