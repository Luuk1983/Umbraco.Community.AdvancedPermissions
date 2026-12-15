using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Web.Common.Authorization;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Security;

namespace Umbraco.Community.AdvancedPermissions.Controllers;

/// <summary>
/// Provides content tree data with per-node permission summaries for a given role.
/// Used by the Security Editor to render the permission grid.
/// </summary>
/// <remarks>
/// A management surface for the Permissions Editor, so it is gated on Users-section access.
/// </remarks>
/// <param name="permissionService">The advanced permission service.</param>
/// <param name="entityService">The Umbraco entity service.</param>
/// <param name="authorizer">Decides which nodes the current user may see.</param>
[ApiVersion("1.0")]
[Authorize(Policy = AuthorizationPolicies.SectionAccessUsers)]
public sealed class AdvancedPermissionsTreeController(
    IAdvancedPermissionService permissionService,
    IEntityService entityService,
    IPermissionManagementAuthorizer authorizer)
    : AdvancedPermissionsControllerBase
{
    /// <summary>
    /// Gets the root content nodes with stored permission entries for the given role.
    /// </summary>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <param name="roleAlias">The role alias to load entries for.</param>
    /// <returns>Root content nodes, each with the stored permission entries for the role.</returns>
    [HttpGet("tree/root", Name = "GetRoot")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<IReadOnlyList<TreeNodeResponseModel>>(StatusCodes.Status200OK)]
    [EndpointSummary("Gets root content nodes with permission entries for a role.")]
    public async Task<IActionResult> GetRoot(
        CancellationToken cancellationToken,
        string roleAlias)
    {
        var roots = entityService.GetRootEntities(UmbracoObjectTypes.Document);
        return Ok(await MapNodesWithEntriesAsync(roots, roleAlias, cancellationToken));
    }

    /// <summary>
    /// Gets the child content nodes of a given parent with stored permission entries for the given role.
    /// </summary>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <param name="parentKey">The key of the parent content node.</param>
    /// <param name="roleAlias">The role alias to load entries for.</param>
    /// <returns>Child content nodes, each with the stored permission entries for the role.</returns>
    [HttpGet("tree/children", Name = "GetChildren")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<IReadOnlyList<TreeNodeResponseModel>>(StatusCodes.Status200OK)]
    [EndpointSummary("Gets child content nodes with permission entries for a role.")]
    public async Task<IActionResult> GetChildren(
        CancellationToken cancellationToken,
        Guid parentKey,
        string roleAlias)
    {
        var children = entityService.GetChildren(parentKey, UmbracoObjectTypes.Document);
        return Ok(await MapNodesWithEntriesAsync(children, roleAlias, cancellationToken));
    }

    /// <summary>
    /// Maps a collection of entity slims to tree node response models, loading their permission entries
    /// in a single batch query to avoid N+1 database round trips.
    /// </summary>
    /// <param name="nodes">The content node entities to map.</param>
    /// <param name="roleAlias">The role alias to load entries for.</param>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <returns>The mapped tree node models with entries.</returns>
    private async Task<IReadOnlyList<TreeNodeResponseModel>> MapNodesWithEntriesAsync(
        IEnumerable<IEntitySlim> nodes,
        string roleAlias,
        CancellationToken cancellationToken)
    {
        // Only nodes in the user's own start-node branch, as in Umbraco's own content tree, so the names of
        // nodes elsewhere in the site stay hidden.
        var nodeList = nodes.Where(node => authorizer.CanSeeNode(node.Path)).ToList();

        // Single batch query for all nodes instead of one query per node
        var allEntries = await permissionService.GetEntriesByNodesAndRoleAsync(
            nodeList.Select(n => n.Key), roleAlias, cancellationToken);

        // Group entries by node key for fast lookup
        var entriesByNode = allEntries
            .GroupBy(e => e.NodeKey)
            .ToDictionary(g => g.Key, g => g.Select(MapEntry).ToList());

        var result = new List<TreeNodeResponseModel>(nodeList.Count);
        foreach (var node in nodeList)
        {
            var icon = node is IContentEntitySlim contentSlim ? contentSlim.ContentTypeIcon : null;
            entriesByNode.TryGetValue(node.Key, out var nodeEntries);
            var entries = nodeEntries ?? [];

            // The stamp is computed from exactly the entries being returned, so a client that saves
            // back what it was given is never told it conflicts.
            result.Add(new TreeNodeResponseModel(
                node.Key,
                node.Name ?? string.Empty,
                icon,
                node.HasChildren,
                entries,
                entries.ComputeFromResponse()));
        }

        return result;
    }
}
