using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Web.Common.Authorization;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Security;
using Umbraco.Community.AdvancedPermissions.Services;

namespace Umbraco.Community.AdvancedPermissions.Controllers;

/// <summary>
/// Provides the Library tree narrowed down to the folders and elements a user group has permission entries on.
/// The Library counterpart of <see cref="AdvancedPermissionsRuleTreeController"/>.
/// </summary>
/// <remarks>
/// A management surface for the Library permissions editor, so it is gated on Users-section access.
/// </remarks>
/// <param name="repository">The store of Library permission entries.</param>
/// <param name="entityService">The Umbraco entity service.</param>
/// <param name="authorizer">Decides which Library nodes the current user may see.</param>
[ApiVersion("1.0")]
[Authorize(Policy = AuthorizationPolicies.SectionAccessUsers)]
public sealed class ElementPermissionsRuleTreeController(
    IElementPermissionRepository repository,
    IEntityService entityService,
    IPermissionManagementAuthorizer authorizer)
    : AdvancedPermissionsControllerBase
{
    /// <summary>
    /// The object types that make up the Library tree. They have to be asked for together: the overload for a
    /// single type does not support folders.
    /// </summary>
    private static readonly UmbracoObjectTypes[] LibraryObjectTypes =
        [UmbracoObjectTypes.ElementContainer, UmbracoObjectTypes.Element];

    /// <summary>
    /// Gets every Library folder and element the user group has permission entries on, with the folders above them.
    /// </summary>
    /// <remarks>
    /// Reads only. It is a POST because the list of extra nodes can be too long for a URL.
    /// </remarks>
    /// <param name="request">The user group, and nodes to return in any case.</param>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <returns>The nodes the current user may see, depth-first.</returns>
    [HttpPost("element/tree/with-rules", Name = "GetElementNodesWithRules")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<IReadOnlyList<ElementRuleTreeNodeResponseModel>>(StatusCodes.Status200OK)]
    [EndpointSummary("Gets the library nodes a role has permission entries on, with the folders above them.")]
    public async Task<IActionResult> GetElementNodesWithRules(
        [FromBody] RuleTreeRequestModel request,
        CancellationToken cancellationToken)
    {
        var entriesByNode = (await repository.GetByRoleAsync(request.RoleAlias, cancellationToken))
            .ToLookup(entry => entry.NodeKey, MapEntry);

        // Siblings in the order ElementPermissionsTreeController gives them: folders first, then by name.
        var nodes = RuleTree.Build(
            entriesByNode.Select(group => group.Key).Concat(request.IncludeNodeKeys ?? []),
            keys => entityService.GetAll(LibraryObjectTypes, keys),
            ids => entityService.GetAll(LibraryObjectTypes, ids),
            authorizer.CanSeeLibraryNode,
            siblings => siblings
                .OrderByDescending(IsFolder)
                .ThenBy(node => node.Name, StringComparer.OrdinalIgnoreCase),
            cancellationToken);

        return Ok(nodes.Select(node => Map(node, [.. entriesByNode[node.Entity.Key]])).ToList());
    }

    /// <summary>Whether a Library node is a folder rather than an element.</summary>
    /// <param name="node">The node.</param>
    /// <returns><see langword="true"/> for a folder.</returns>
    private static bool IsFolder(IEntitySlim node) => node.NodeObjectType == Constants.ObjectTypes.ElementContainer;

    /// <summary>Maps a node to its response model.</summary>
    /// <param name="node">The node.</param>
    /// <param name="entries">The user group's entries on it.</param>
    /// <returns>The response model.</returns>
    private static ElementRuleTreeNodeResponseModel Map(
        RuleTreeEntity node,
        IReadOnlyList<PermissionEntryResponseModel> entries)
    {
        var isFolder = IsFolder(node.Entity);
        return new ElementRuleTreeNodeResponseModel(
            node.Entity.Key,
            node.Entity.Name ?? string.Empty,
            isFolder ? "icon-folder" : (node.Entity as IContentEntitySlim)?.ContentTypeIcon,
            node.Entity.HasChildren,
            isFolder,
            node.ParentKey,
            entries,
            // Computed from exactly the entries being returned, as in the tree endpoints, so a client can save
            // a node it read here.
            entries.ComputeFromResponse());
    }
}
