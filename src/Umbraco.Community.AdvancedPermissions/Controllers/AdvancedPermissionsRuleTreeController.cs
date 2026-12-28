using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Web.Common.Authorization;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Security;
using Umbraco.Community.AdvancedPermissions.Services;

namespace Umbraco.Community.AdvancedPermissions.Controllers;

/// <summary>
/// Provides the content tree narrowed down to the nodes a user group has permission entries on. Used by the
/// Permissions Editor to show only the pages with rules.
/// </summary>
/// <remarks>
/// A management surface for the Permissions Editor, so it is gated on Users-section access. Separate from
/// <see cref="AdvancedPermissionsTreeController"/>, whose public constructor has to stay as it is.
/// </remarks>
/// <param name="repository">The store of content permission entries.</param>
/// <param name="entityService">The Umbraco entity service.</param>
/// <param name="authorizer">Decides which nodes the current user may see.</param>
/// <param name="docTypeRepository">
/// The store of the rules for one document type. A node that only has such a rule is a node with rules too.
/// </param>
[ApiVersion("1.0")]
[Authorize(Policy = AuthorizationPolicies.SectionAccessUsers)]
public sealed class AdvancedPermissionsRuleTreeController(
    IAdvancedPermissionRepository repository,
    IEntityService entityService,
    IPermissionManagementAuthorizer authorizer,
    IDocTypePermissionRepository? docTypeRepository = null)
    : AdvancedPermissionsControllerBase
{
    /// <summary>
    /// Gets every content node the user group has permission entries on, with the nodes above them.
    /// </summary>
    /// <remarks>
    /// Reads only. It is a POST because the list of extra nodes can be too long for a URL.
    /// </remarks>
    /// <param name="request">The user group, and nodes to return in any case.</param>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <returns>The nodes the current user may see, depth-first.</returns>
    [HttpPost("tree/with-rules", Name = "GetNodesWithRules")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<IReadOnlyList<RuleTreeNodeResponseModel>>(StatusCodes.Status200OK)]
    [EndpointSummary("Gets the content nodes a role has permission entries on, with the nodes above them.")]
    public async Task<IActionResult> GetNodesWithRules(
        [FromBody] RuleTreeRequestModel request,
        CancellationToken cancellationToken)
    {
        var entriesByNode = (await repository.GetByRoleAsync(request.RoleAlias, cancellationToken))
            .ToLookup(entry => entry.NodeKey, MapEntry);
        var contentTypeRules = docTypeRepository is null
            ? []
            : DocTypePermissionCache.SelectContentTypeRules(
                await docTypeRepository.GetByRoleAsync(request.RoleAlias, cancellationToken));

        var nodes = RuleTree.Build(
            entriesByNode
                .Select(group => group.Key)
                .Concat(contentTypeRules.Select(rule => rule.NodeKey))
                .Concat(request.IncludeNodeKeys ?? []),
            keys => entityService.GetAll(UmbracoObjectTypes.Document, keys),
            ids => entityService.GetAll(UmbracoObjectTypes.Document, ids),
            authorizer.CanSeeNode,
            siblings => siblings.OrderBy(node => node.SortOrder),
            cancellationToken);

        return Ok(nodes.Select(node => Map(node, [.. entriesByNode[node.Entity.Key]])).ToList());
    }

    /// <summary>Maps a node to its response model.</summary>
    /// <param name="node">The node.</param>
    /// <param name="entries">The user group's entries on it.</param>
    /// <returns>The response model.</returns>
    private static RuleTreeNodeResponseModel Map(RuleTreeEntity node, IReadOnlyList<PermissionEntryResponseModel> entries) =>
        new(
            node.Entity.Key,
            node.Entity.Name ?? string.Empty,
            (node.Entity as IContentEntitySlim)?.ContentTypeIcon,
            node.Entity.HasChildren,
            node.ParentKey,
            entries,
            // Computed from exactly the entries being returned, as in the tree endpoints, so a client can save
            // a node it read here.
            entries.ComputeFromResponse());
}
