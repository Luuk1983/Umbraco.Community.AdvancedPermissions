using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Web.Common.Authorization;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Security;
using Umbraco.Community.AdvancedPermissions.Services;
using static Umbraco.Community.AdvancedPermissions.Abstractions.Constants.AdvancedPermissionsConstants;

namespace Umbraco.Community.AdvancedPermissions.Controllers;

/// <summary>
/// Reads the create rules for the Create Menu Filter Editor and Viewer: which document types a user group finds in
/// Umbraco's Create menu, and what counts for the types without a rule (the default behaviour).
/// </summary>
/// <remarks>
/// Reads only. The rules are saved through <see cref="DocTypePermissionsController"/>, whose endpoints keep their
/// requests and answers. A management surface, so it is gated on Users-section access.
/// </remarks>
/// <param name="docTypeRepository">The store of the create rules.</param>
/// <param name="contentTypeService">The Umbraco content type service.</param>
/// <param name="entityService">The Umbraco entity service.</param>
/// <param name="authorizer">Decides which nodes the current user may see.</param>
[ApiVersion("1.0")]
[Authorize(Policy = AuthorizationPolicies.SectionAccessUsers)]
public sealed class CreateMenuController(
    IDocTypePermissionRepository docTypeRepository,
    IContentTypeService contentTypeService,
    IEntityService entityService,
    IPermissionManagementAuthorizer authorizer)
    : AdvancedPermissionsControllerBase
{
    /// <summary>
    /// Gets every create rule a user group has, on every node and for the whole site.
    /// </summary>
    /// <remarks>
    /// Left out are nodes the current user can't see in the content tree, like in the tree itself, and document
    /// types that no longer exist.
    /// </remarks>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <param name="roleAlias">The user group alias, or <c>$everyone</c>.</param>
    /// <returns>The rules. Those of one node start with its default behaviour, then go by name.</returns>
    [HttpGet("create-menu/rules", Name = "GetCreateRules")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<IReadOnlyList<CreateRuleResponseModel>>(StatusCodes.Status200OK)]
    [EndpointSummary("Gets every create rule of a role, default behaviours included.")]
    public async Task<IActionResult> GetCreateRules(CancellationToken cancellationToken, string roleAlias)
    {
        var rules = CreateRuleService
            .WithoutContentTypeRules(await docTypeRepository.GetByRoleAsync(roleAlias, cancellationToken))
            .GroupBy(entry => (entry.NodeKey, entry.ContentTypeKey))
            .Where(rule => rule.Any(IsCreateRule))
            .ToList();

        if (rules.Count == 0)
        {
            return Ok(Array.Empty<CreateRuleResponseModel>());
        }

        var visibleNodes = GetVisibleNodes(
            rules.Select(rule => rule.Key.NodeKey), entityService, authorizer, cancellationToken);
        var documentTypes = contentTypeService.GetAll().Where(type => !type.IsElement).ToDictionary(type => type.Key);

        return Ok(rules
            .Where(rule => visibleNodes.Contains(rule.Key.NodeKey)
                && (IsDefaultBehaviour(rule.Key.ContentTypeKey) || documentTypes.ContainsKey(rule.Key.ContentTypeKey)))
            .Select(rule =>
            {
                var type = documentTypes.GetValueOrDefault(rule.Key.ContentTypeKey);
                var entries = rule.Select(MapDocTypeEntry).ToList();
                return new CreateRuleResponseModel(
                    rule.Key.NodeKey,
                    rule.Key.ContentTypeKey,
                    type is null ? null : type.Name ?? type.Alias,
                    type?.Icon,
                    entries,
                    entries.ComputeFromResponse());
            })
            .OrderBy(rule => rule.NodeKey)
            .ThenByDescending(rule => IsDefaultBehaviour(rule.ContentTypeKey))
            .ThenBy(rule => rule.Name, StringComparer.OrdinalIgnoreCase)
            .ToList());
    }

    /// <summary>
    /// Gets every content node the user group has create rules on, with the nodes above them.
    /// </summary>
    /// <remarks>
    /// Reads only. It is a POST because the list of extra nodes can be too long for a URL.
    /// </remarks>
    /// <param name="request">The user group, and nodes to return in any case.</param>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <returns>The nodes the current user may see, depth-first.</returns>
    [HttpPost("create-menu/tree/with-rules", Name = "GetNodesWithCreateRules")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<IReadOnlyList<CreateRuleTreeNodeResponseModel>>(StatusCodes.Status200OK)]
    [EndpointSummary("Gets the content nodes a role has create rules on, with the nodes above them.")]
    public async Task<IActionResult> GetNodesWithCreateRules(
        [FromBody] RuleTreeRequestModel request,
        CancellationToken cancellationToken)
    {
        var nodes = RuleTree.Build(
            (await docTypeRepository.GetByRoleAsync(request.RoleAlias, cancellationToken))
                .Where(IsCreateRule)
                .Select(entry => entry.NodeKey)
                .Concat(request.IncludeNodeKeys ?? []),
            keys => entityService.GetAll(UmbracoObjectTypes.Document, keys),
            ids => entityService.GetAll(UmbracoObjectTypes.Document, ids),
            authorizer.CanSeeNode,
            siblings => siblings.OrderBy(node => node.SortOrder),
            cancellationToken);

        return Ok(nodes
            .Select(node => new CreateRuleTreeNodeResponseModel(
                node.Entity.Key,
                node.Entity.Name ?? string.Empty,
                (node.Entity as IContentEntitySlim)?.ContentTypeIcon,
                node.Entity.HasChildren,
                node.ParentKey))
            .ToList());
    }

    /// <summary>
    /// Lists every document type, with whether a page of it can be created anywhere.
    /// </summary>
    /// <returns>The document types, by name.</returns>
    [HttpGet("create-menu/document-types", Name = "GetCreateMenuDocumentTypes")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<IReadOnlyList<CreateMenuDocumentTypeModel>>(StatusCodes.Status200OK)]
    [EndpointSummary("Lists the document types and whether they can be created anywhere.")]
    public IActionResult GetCreateMenuDocumentTypes()
    {
        var types = contentTypeService.GetAll().Where(type => !type.IsElement).ToList();
        var allowedBelowAPage = types
            .SelectMany(type => type.AllowedContentTypes ?? [])
            .Select(allowed => allowed.Key)
            .ToHashSet();

        return Ok(types
            .OrderBy(type => type.Name, StringComparer.OrdinalIgnoreCase)
            .Select(type => new CreateMenuDocumentTypeModel(
                type.Key,
                type.Alias,
                type.Name ?? type.Alias,
                type.Icon,
                type.AllowedAsRoot || allowedBelowAPage.Contains(type.Key)))
            .ToList());
    }

    /// <summary>
    /// Gets the path to a node with every rule that takes part in whether a document type is in the Create menu
    /// there: the rules for the type and the default behaviours, of every user group. Used by the viewer to
    /// explain a result.
    /// </summary>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <param name="nodeKey">The node whose Create menu it is, or the virtual root for the top level.</param>
    /// <param name="contentTypeKey">The document type.</param>
    /// <returns>The path, starting with the whole site, and the rules on it.</returns>
    [HttpGet("create-menu/path-entries", Name = "GetCreateMenuPathEntries")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<DocTypePathEntriesResponseModel>(StatusCodes.Status200OK)]
    [EndpointSummary("Gets the path to a node with the create rules for a document type and the default behaviours on it.")]
    public async Task<IActionResult> GetCreateMenuPathEntries(
        CancellationToken cancellationToken,
        Guid nodeKey,
        Guid contentTypeKey)
    {
        if (GetCreateRulePath(nodeKey, entityService, authorizer) is not { } path)
        {
            return ForbiddenProblem("This node is outside your start nodes.");
        }

        var nodeKeys = path.Select(node => node.Key).ToList();
        var entries = new List<DocTypePermissionEntry>();
        foreach (var key in new[] { contentTypeKey, DefaultBehaviourContentTypeKey }.Distinct())
        {
            entries.AddRange(await docTypeRepository.GetByContentTypeAndNodesAsync(key, nodeKeys, cancellationToken));
        }

        return Ok(new DocTypePathEntriesResponseModel(
            path, CreateRuleService.WithoutContentTypeRules(entries).Select(MapPathEntry).ToList()));
    }

    /// <summary>Whether an entry is about the Create menu. The same table has other rules too.</summary>
    /// <param name="entry">The entry.</param>
    /// <returns>Whether it is a create rule.</returns>
    private static bool IsCreateRule(DocTypePermissionEntry entry) =>
        string.Equals(entry.Verb, VerbCreateOfType, StringComparison.Ordinal);

    /// <summary>Whether a rule is the default behaviour instead of a rule for a document type.</summary>
    /// <param name="contentTypeKey">The key the rule is stored under.</param>
    /// <returns>Whether it is the default behaviour.</returns>
    private static bool IsDefaultBehaviour(Guid contentTypeKey) => contentTypeKey == DefaultBehaviourContentTypeKey;
}
