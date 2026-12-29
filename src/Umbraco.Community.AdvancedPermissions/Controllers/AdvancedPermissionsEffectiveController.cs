using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Web.Common.Authorization;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Services.StartNodes;
using Umbraco.Community.AdvancedPermissions.Security;

namespace Umbraco.Community.AdvancedPermissions.Controllers;

/// <summary>
/// Provides endpoints for resolving effective (inherited + explicit) permissions for users and roles.
/// Used by the Access Viewer to explain why a permission resolved the way it did.
/// </summary>
/// <remarks>
/// A management surface for the Access Viewer, so it is gated on Users-section access. (Content-editing
/// action visibility for documents is gated by the replacement document condition via Umbraco's native
/// per-document current-user endpoint, not these endpoints, so no consumption endpoint is needed here.)
/// </remarks>
/// <param name="permissionService">The advanced permission service.</param>
/// <param name="entityService">The Umbraco entity service (for path resolution).</param>
/// <param name="startNodeAccessService">
/// Classifies the node against the subject's content start nodes and reports the subject's Document
/// Blueprint access, which creating a blueprint from a document also needs.
/// </param>
/// <param name="authorizer">Decides which users the current user may look at.</param>
[ApiVersion("1.0")]
[Authorize(Policy = AuthorizationPolicies.SectionAccessUsers)]
public sealed class AdvancedPermissionsEffectiveController(
    IAdvancedPermissionService permissionService,
    IEntityService entityService,
    IStartNodeAccessService startNodeAccessService,
    IPermissionManagementAuthorizer authorizer)
    : AdvancedPermissionsControllerBase
{
    private readonly ContentTypeOfNodeCache? _contentTypes;

    /// <summary>
    /// Creates the controller with the caches in which it leaves the document type of the node, so that a rule
    /// for one document type doesn't cost an extra read per node. The one the framework uses.
    /// </summary>
    /// <param name="permissionService">The advanced permission service.</param>
    /// <param name="entityService">The Umbraco entity service (for path resolution).</param>
    /// <param name="startNodeAccessService">Classifies the node against the subject's start nodes.</param>
    /// <param name="authorizer">Decides which users the current user may look at.</param>
    /// <param name="appCaches">Umbraco's application caches.</param>
    [ActivatorUtilitiesConstructor]
    public AdvancedPermissionsEffectiveController(
        IAdvancedPermissionService permissionService,
        IEntityService entityService,
        IStartNodeAccessService startNodeAccessService,
        IPermissionManagementAuthorizer authorizer,
        AppCaches appCaches)
        : this(permissionService, entityService, startNodeAccessService, authorizer) =>
        _contentTypes = new ContentTypeOfNodeCache(appCaches);

    /// <summary>
    /// Resolves all effective permissions for a specific user at a content node.
    /// Includes reasoning for each verb showing which role(s) contributed and at what scope.
    /// </summary>
    /// <remarks>
    /// When <paramref name="nodeKey"/> does not resolve to an existing content node, this
    /// endpoint returns <c>200 OK</c> with an empty <c>Permissions</c> list rather than
    /// <c>404 Not Found</c>. This lets the backoffice safely query permissions for
    /// transient keys (e.g. drafts that have been pre-assigned a Guid but not yet saved)
    /// without triggering error-handling code paths. Callers that need to distinguish
    /// "node exists but has no permissions" from "node does not exist" should verify the
    /// node via another means.
    /// </remarks>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <param name="userKey">The key of the user to resolve for.</param>
    /// <param name="nodeKey">The key of the content node to resolve at.</param>
    /// <returns>The effective permissions for all standard verbs, with full reasoning, plus the node's start-node access.</returns>
    [HttpGet("effective", Name = "GetEffectiveForUser")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<EffectivePermissionsResponseModel>(StatusCodes.Status200OK)]
    [EndpointSummary("Resolves effective permissions for a user at a content node.")]
    public async Task<IActionResult> GetEffectiveForUser(
        CancellationToken cancellationToken,
        Guid userKey,
        Guid nodeKey)
    {
        if (!await authorizer.CanViewUserAsync(userKey))
        {
            return ForbiddenProblem("Only administrators may look at an administrator's access.");
        }

        var path = GetDocumentPath(nodeKey, entityService);
        Guid? contentTypeKey = null;
        var pathFromRoot = path is null ? [] : BuildPathFromRoot(path, entityService, out contentTypeKey);
        if (path is null || pathFromRoot.Count == 0)
        {
            return Ok(new EffectivePermissionsResponseModel(nodeKey, [], nameof(StartNodeAccess.NotVisible)));
        }

        _contentTypes?.Offer(userKey, nodeKey, contentTypeKey);
        var resolved = await permissionService.ResolveAllAsync(userKey, nodeKey, pathFromRoot, cancellationToken: cancellationToken);
        var items = resolved.Values.Select(MapEffective).ToList();
        var access = Classify(await startNodeAccessService.GetScopeForUserAsync(userKey, StartNodeTree.Content), path);
        var blueprintScope = await startNodeAccessService.GetScopeForUserAsync(userKey, StartNodeTree.DocumentBlueprint);
        return Ok(new EffectivePermissionsResponseModel(nodeKey, items, access.ToString(), blueprintScope?.State.ToString()));
    }

    /// <summary>
    /// Resolves all effective permissions for a specific role at a content node.
    /// Only the role's own entries are considered — <c>$everyone</c> is excluded.
    /// </summary>
    /// <remarks>
    /// When <paramref name="nodeKey"/> does not resolve to an existing content node, this
    /// endpoint returns <c>200 OK</c> with an empty <c>Permissions</c> list rather than
    /// <c>404 Not Found</c>. See <see cref="GetEffectiveForUser"/> for rationale.
    /// </remarks>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <param name="roleAlias">The role alias to resolve for.</param>
    /// <param name="nodeKey">The key of the content node to resolve at.</param>
    /// <returns>The effective permissions for all standard verbs, with full reasoning, plus the node's start-node access.</returns>
    [HttpGet("effective/by-role", Name = "GetEffectiveForRole")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<EffectivePermissionsResponseModel>(StatusCodes.Status200OK)]
    [EndpointSummary("Resolves effective permissions for a role at a content node.")]
    public async Task<IActionResult> GetEffectiveForRole(
        CancellationToken cancellationToken,
        string roleAlias,
        Guid nodeKey)
    {
        var path = GetDocumentPath(nodeKey, entityService);
        Guid? contentTypeKey = null;
        var pathFromRoot = path is null ? [] : BuildPathFromRoot(path, entityService, out contentTypeKey);
        if (path is null || pathFromRoot.Count == 0)
        {
            return Ok(new EffectivePermissionsResponseModel(nodeKey, [], nameof(StartNodeAccess.NotVisible)));
        }

        _contentTypes?.Offer(roleAlias, nodeKey, contentTypeKey);
        var resolved = await permissionService.ResolveForRoleAsync(
            roleAlias, nodeKey, pathFromRoot, cancellationToken: cancellationToken);

        var items = resolved.Values.Select(MapEffective).ToList();
        var access = Classify(await startNodeAccessService.GetScopeForUserGroupAsync(roleAlias, StartNodeTree.Content), path);
        var blueprintScope = await startNodeAccessService.GetScopeForUserGroupAsync(roleAlias, StartNodeTree.DocumentBlueprint);
        return Ok(new EffectivePermissionsResponseModel(nodeKey, items, access.ToString(), blueprintScope?.State.ToString()));
    }

    /// <summary>
    /// Classifies a node for a subject. A subject that cannot be found reports <c>Accessible</c>, so
    /// the viewer never shows a restriction it could not verify.
    /// </summary>
    /// <param name="scope">The subject's start-node scope, or <see langword="null"/> when unknown.</param>
    /// <param name="path">The node's path, as already read to resolve its permissions.</param>
    /// <returns>The node's start-node access.</returns>
    private StartNodeAccess Classify(StartNodeScope? scope, string path) =>
        scope is null ? StartNodeAccess.Accessible : startNodeAccessService.Classify(scope, path);
}
