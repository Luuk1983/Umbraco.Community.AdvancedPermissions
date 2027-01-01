using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Umbraco.Cms.Api.Management.Controllers;
using Umbraco.Cms.Api.Management.Routing;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;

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
    private static ReasoningItem MapReasoning(PermissionReasoning r) =>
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
