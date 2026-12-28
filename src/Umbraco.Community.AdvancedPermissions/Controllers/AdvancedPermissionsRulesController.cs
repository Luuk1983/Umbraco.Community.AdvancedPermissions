using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Web.Common.Authorization;
using Umbraco.Community.AdvancedPermissions.Abstractions.Concurrency;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Data.Repositories;
using Umbraco.Community.AdvancedPermissions.Security;
using Umbraco.Community.AdvancedPermissions.Services;

namespace Umbraco.Community.AdvancedPermissions.Controllers;

/// <summary>
/// Reads and saves the rules of the Content Permissions Editor, including rules for one document type.
/// </summary>
/// <remarks>
/// <para>
/// A rule for one document type says what a user group may do with the pages of that type below a page, or on the
/// whole site. The endpoints that existed before such rules keep their requests and answers; everything about
/// document types is here.
/// </para>
/// <para>
/// A management surface with a save, so it is gated on Users-section access, and every write asks
/// <see cref="IPermissionManagementAuthorizer"/> as well.
/// </para>
/// </remarks>
/// <param name="ruleService">Saves the rules.</param>
/// <param name="contentTypeService">Tells document types from element types.</param>
/// <param name="authorizer">Decides which groups and nodes the current user may change or see.</param>
/// <param name="docTypeRepository">The store of the rules for one document type.</param>
/// <param name="entityService">The Umbraco entity service.</param>
[ApiVersion("1.0")]
[Authorize(Policy = AuthorizationPolicies.SectionAccessUsers)]
public sealed class AdvancedPermissionsRulesController(
    PermissionRuleService ruleService,
    IContentTypeService contentTypeService,
    IPermissionManagementAuthorizer authorizer,
    IDocTypePermissionRepository docTypeRepository,
    IEntityService entityService)
    : AdvancedPermissionsControllerBase
{
    /// <summary>The permissions a rule for one document type can be about.</summary>
    private static readonly IReadOnlyList<string> ContentTypeVerbs =
        [.. AdvancedPermissionsConstants.AllVerbs.Where(verb => ContentTypeRuleVerbs.TryGetStoredVerb(verb, out _))];

    /// <summary>
    /// Gets every rule for one document type a user group has, on every node and in the defaults.
    /// </summary>
    /// <remarks>
    /// All at once, because there are few, so that an editor doesn't need a request for every page it opens.
    /// Nodes the current user can't see in the content tree are left out, like in the tree itself.
    /// </remarks>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <param name="roleAlias">The user group alias, or <c>$everyone</c>.</param>
    /// <returns>The rules. Those of one node are sorted by the name of the document type.</returns>
    [HttpGet("rules/content-types", Name = "GetContentTypeRules")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<IReadOnlyList<ContentTypeRuleResponseModel>>(StatusCodes.Status200OK)]
    [EndpointSummary("Gets every rule for one document type of a role.")]
    public async Task<IActionResult> GetContentTypeRules(CancellationToken cancellationToken, string roleAlias)
    {
        var rules = (await docTypeRepository.GetByRoleAsync(roleAlias, cancellationToken))
            .GroupBy(entry => (entry.NodeKey, entry.ContentTypeKey))
            .Select(group => (group.Key.NodeKey, group.Key.ContentTypeKey, Entries: ContentTypeRuleEntries.Read(group)))
            .Where(rule => rule.Entries.Count > 0)
            .ToList();

        var visibleNodes = GetVisibleNodes(rules.Select(rule => rule.NodeKey), cancellationToken);
        var documentTypes = rules.Count == 0
            ? []
            : contentTypeService.GetAll().Where(type => !type.IsElement).ToDictionary(type => type.Key);

        return Ok(rules
            .Where(rule => visibleNodes.Contains(rule.NodeKey) && documentTypes.ContainsKey(rule.ContentTypeKey))
            .Select(rule =>
            {
                IContentType type = documentTypes[rule.ContentTypeKey];
                var entries = rule.Entries.Select(MapEntry).ToList();
                return new ContentTypeRuleResponseModel(
                    rule.NodeKey, type.Key, type.Name ?? type.Alias, type.Icon, entries, entries.ComputeFromResponse());
            })
            .OrderBy(rule => rule.NodeKey)
            .ThenBy(rule => rule.Name, StringComparer.OrdinalIgnoreCase)
            .ToList());
    }

    /// <summary>
    /// Gets the rules for one document type that take part in one permission on a node, of every user group. Used
    /// by the Access Viewer to explain a result, next to the general rules on the path.
    /// </summary>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <param name="nodeKey">The content node.</param>
    /// <param name="verb">The permission verb.</param>
    /// <returns>
    /// The rules for the node's own document type, on the nodes above it and in the defaults. A rule on the node
    /// itself is about the nodes below it and is left out.
    /// </returns>
    [HttpGet("rules/for-path", Name = "GetContentTypeRulesForPath")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<ContentTypeRulesForPathResponseModel>(StatusCodes.Status200OK)]
    [EndpointSummary("Gets the rules for one document type that take part in a permission on a node.")]
    public async Task<IActionResult> GetContentTypeRulesForPath(CancellationToken cancellationToken, Guid nodeKey, string verb)
    {
        var documentPath = GetDocumentPath(nodeKey, entityService);
        if (documentPath is null)
        {
            return Ok(new ContentTypeRulesForPathResponseModel(null, null, []));
        }

        if (!authorizer.CanSeeNode(documentPath))
        {
            return ForbiddenProblem("This node is outside your start nodes.");
        }

        var path = BuildPathFromRoot(documentPath, entityService, out var contentTypeKey);
        if (contentTypeKey is not { } key)
        {
            return Ok(new ContentTypeRulesForPathResponseModel(null, null, []));
        }

        var rows = await docTypeRepository.GetByContentTypeAndNodesAsync(
            key,
            path.Where(node => node != nodeKey).Prepend(AdvancedPermissionsConstants.VirtualRootNodeKey),
            cancellationToken);
        var entries = ContentTypeRuleEntries.Read(rows)
            .Where(entry => string.Equals(entry.Verb, verb, StringComparison.Ordinal))
            .Select(MapEntry)
            .ToList();
        var type = contentTypeService.Get(key);

        return Ok(new ContentTypeRulesForPathResponseModel(key, type?.Name ?? type?.Alias, entries));
    }

    /// <summary>
    /// Replaces several rules at once, general ones and ones for a document type, refusing all of them if any has
    /// changed since the client read it.
    /// </summary>
    /// <param name="request">The rules to write, each with the stamp the client read.</param>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <returns>
    /// <see cref="StatusCodes.Status200OK"/> with the new stamp per rule, or
    /// <see cref="StatusCodes.Status409Conflict"/> naming the rules that changed.
    /// </returns>
    [HttpPut("rules/batch", Name = "PutRulesBatch")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<IReadOnlyList<SavedRuleStamp>>(StatusCodes.Status200OK)]
    [ProducesResponseType<SaveRulesConflictResponseModel>(StatusCodes.Status409Conflict)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [EndpointSummary("Saves general rules and rules for one document type at once, all or nothing.")]
    public async Task<IActionResult> SaveRules(
        [FromBody] SaveRulesRequestModel request,
        CancellationToken cancellationToken)
    {
        // All or nothing, so one rule the user may not change refuses the lot.
        foreach (var node in request.Nodes)
        {
            if (!authorizer.CanManageRole(node.RoleAlias) || !authorizer.CanManageNode(node.NodeKey))
            {
                return ForbiddenToManage(node.RoleAlias, node.NodeKey);
            }
        }

        var changes = new List<PermissionRuleChange>(request.Nodes.Count);
        foreach (var node in request.Nodes)
        {
            if (!TryMap(node, request.Force, out var change, out var problem))
            {
                return BadRequest(problem);
            }

            changes.Add(change!);
        }

        if (changes.DistinctBy(change => (change.NodeKey, change.RoleAlias, change.ContentTypeKey)).Count() != changes.Count)
        {
            return BadRequest(Invalid("Duplicate rule", "The same node, role and document type appear more than once in this batch."));
        }

        try
        {
            await ruleService.SaveManyAsync(changes, cancellationToken);
        }
        catch (PermissionRuleConcurrencyException exception)
        {
            return Conflict(ConflictProblemDetails.Create(
                exception.Conflicts
                    .Select(conflict => new SaveRulesConflict(
                        conflict.NodeKey,
                        conflict.RoleAlias,
                        conflict.ContentTypeKey,
                        conflict.CurrentEntries.Select(MapEntry).ToList(),
                        conflict.CurrentStamp))
                    .ToList()));
        }

        return Ok(request.Nodes
            .Select(node => new SavedRuleStamp(
                node.NodeKey,
                node.RoleAlias,
                node.ContentTypeKey,
                PermissionStamp.ComputeFromNames(
                    node.Entries.Select(entry => (entry.Verb, entry.State, entry.Scope, entry.IsPriorityOverride)))))
            .ToList());
    }

    /// <summary>Turns one rule of the request into a change, or says what is wrong with it.</summary>
    /// <param name="node">The rule as sent.</param>
    /// <param name="force">Whether to skip the concurrency check.</param>
    /// <param name="change">The change, when the rule is valid.</param>
    /// <param name="problem">What is wrong, when it is not.</param>
    /// <returns>Whether the rule is valid.</returns>
    private bool TryMap(SaveRulesNode node, bool force, out PermissionRuleChange? change, out ProblemDetails? problem)
    {
        change = null;
        var forContentType = node.ContentTypeKey is not null;

        if (!PermissionSaveRequests.TryMapEntries(
                node.Entries,
                forContentType ? ContentTypeVerbs : AdvancedPermissionsConstants.AllVerbs,
                forContentType ? "permission verb for a rule for one document type" : "permission verb",
                out var entries,
                out problem))
        {
            return false;
        }

        if (node.ContentTypeKey is { } contentTypeKey && entries.Count > 0)
        {
            // Removing the rule of a type that is gone is fine: refusing it would hold up the rest of the save.
            if (contentTypeService.Get(contentTypeKey) is not { IsElement: false })
            {
                problem = Invalid("Invalid document type", $"'{contentTypeKey}' is not a document type.");
                return false;
            }

            var scope = node.NodeKey == AdvancedPermissionsConstants.VirtualRootNodeKey
                ? PermissionScope.ThisNodeAndDescendants
                : PermissionScope.DescendantsOnly;
            if (entries.Any(entry => entry.Scope != scope))
            {
                problem = Invalid("Invalid scope", $"A rule for one document type on node '{node.NodeKey}' can only have the scope '{scope}'.");
                return false;
            }

            if (entries.DistinctBy(entry => entry.Verb).Count() != entries.Count)
            {
                problem = Invalid("Duplicate verb", "A rule for one document type can have each permission only once.");
                return false;
            }
        }

        change = new PermissionRuleChange(
            node.NodeKey, node.RoleAlias, node.ContentTypeKey, entries, force ? null : node.ExpectedStamp);
        return true;
    }

    /// <summary>
    /// Finds out which nodes the current user can see in the content tree.
    /// </summary>
    /// <param name="nodeKeys">The nodes to look at. The virtual root is always visible.</param>
    /// <param name="cancellationToken">Checked before every batch.</param>
    /// <returns>The nodes that exist, are not in the recycle bin and are within the user's start-node branch.</returns>
    private HashSet<Guid> GetVisibleNodes(IEnumerable<Guid> nodeKeys, CancellationToken cancellationToken)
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

    /// <summary>Describes a mistake in the request.</summary>
    /// <param name="title">What kind of mistake.</param>
    /// <param name="detail">What exactly.</param>
    /// <returns>The problem.</returns>
    private static ProblemDetails Invalid(string title, string detail) =>
        new() { Title = title, Detail = detail, Status = StatusCodes.Status400BadRequest };
}
