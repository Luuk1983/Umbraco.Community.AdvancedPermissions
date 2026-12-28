using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Security;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Core.Services.AuthorizationStatus;
using Umbraco.Extensions;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Caching;

namespace Umbraco.Community.AdvancedPermissions.Services;

/// <summary>
/// Replaces Umbraco's built-in <see cref="IContentPermissionService"/> with the Advanced Security
/// permission model that supports explicit Allow/Deny states, per-verb scope, and tree inheritance.
/// </summary>
/// <remarks>
/// <para>
/// The Advanced Security system is always the single authority for content permission decisions.
/// Umbraco group default permissions are respected via the <see cref="IAdvancedPermissionService"/>
/// resolution pipeline (they are treated as virtual root entries with <c>ThisNodeAndDescendants</c> scope).
/// </para>
/// <para>
/// Culture access is not part of the advanced permission model and is handled directly
/// using the standard Umbraco language group settings.
/// </para>
/// </remarks>
/// <param name="advancedPermissionService">The advanced permission service that resolves effective permissions.</param>
/// <param name="entityService">The Umbraco entity service used to get content paths and start nodes.</param>
/// <param name="appCaches">The Umbraco application caches, used for start node calculations.</param>
/// <param name="languageService">The language service used for culture access checks.</param>
/// <param name="userService">
/// The user service, whose path permissions decide the verbs this package does not manage, exactly as
/// Umbraco's own <see cref="IContentPermissionService"/> would.
/// </param>
public sealed class AdvancedContentPermissionService(
    IAdvancedPermissionService advancedPermissionService,
    IEntityService entityService,
    AppCaches appCaches,
    ILanguageService languageService,
    IUserService userService)
    : IContentPermissionService
{
    /// <summary>
    /// Where the document type of a page is left for the resolution, which would have to read the page again
    /// otherwise.
    /// </summary>
    private readonly ContentTypeOfNodeCache _contentTypes = new(appCaches);

    /// <inheritdoc />
    /// <remarks>
    /// Umbraco 19 removed this overload's default implementation. It checks one node for one verb and
    /// decides exactly as <see cref="AuthorizeAccessAsync(IUser, IEnumerable{Guid}, ISet{string})"/> does.
    /// </remarks>
    public Task<ContentAuthorizationStatus> AuthorizeAccessAsync(IUser user, Guid contentKey, string permissionToCheck)
        => AuthorizeAccessAsync(user, [contentKey], new HashSet<string> { permissionToCheck });

    /// <inheritdoc />
    public async Task<ContentAuthorizationStatus> AuthorizeAccessAsync(
        IUser user,
        IEnumerable<Guid> contentKeys,
        ISet<string> permissionsToCheck)
    {
        Guid[] keysArray = contentKeys.ToArray();

        if (keysArray.Length == 0)
        {
            return ContentAuthorizationStatus.Success;
        }

        TreeEntityPath[] entityPaths = entityService
            .GetAllPaths(UmbracoObjectTypes.Document, keysArray)
            .ToArray();

        if (entityPaths.Length == 0)
        {
            return ContentAuthorizationStatus.NotFound;
        }

        // Check that each content item falls within the user's start node subtree
        var startNodeIds = user.CalculateContentStartNodeIds(entityService, appCaches);
        foreach (TreeEntityPath entityPath in entityPaths)
        {
            if (!ContentPermissions.HasPathAccess(
                    entityPath.Path, startNodeIds, Constants.System.RecycleBinContent))
            {
                return ContentAuthorizationStatus.UnauthorizedMissingPathAccess;
            }
        }

        // Resolve advanced security permissions for each content item — all verbs in one call.
        // Share a single cache of loaded pages across all path lookups to avoid redundant DB calls.
        var idToPageCache = new Dictionary<int, PathPage>();
        foreach (TreeEntityPath entityPath in entityPaths)
        {
            DocumentPath path = BuildPathFromRoot(entityPath.Path, idToPageCache);

            if (!await AreAllowedAsync(user, entityPath.Key, path, entityPath.Path, permissionsToCheck))
            {
                return ContentAuthorizationStatus.UnauthorizedMissingPermissionAccess;
            }
        }

        return ContentAuthorizationStatus.Success;
    }

    /// <inheritdoc />
    public async Task<ContentAuthorizationStatus> AuthorizeDescendantsAccessAsync(
        IUser user,
        Guid parentKey,
        ISet<string> permissionsToCheck)
    {
        var denied = new List<IEntitySlim>();
        var page = 0;
        const int pageSize = 500;
        var total = long.MaxValue;

        IEntitySlim? parentEntity = entityService.Get(parentKey, UmbracoObjectTypes.Document);

        if (parentEntity is null)
        {
            return ContentAuthorizationStatus.NotFound;
        }

        // Share a single cache of loaded pages across all descendant path lookups
        var idToPageCache = new Dictionary<int, PathPage>();

        while (page * pageSize < total)
        {
            // Order descendants from shallowest to deepest to allow early exit
            IEnumerable<IEntitySlim> descendants = entityService.GetPagedDescendants(
                parentEntity.Id,
                UmbracoObjectTypes.Document,
                page++,
                pageSize,
                out total,
                ordering: Ordering.By("path"));

            foreach (IEntitySlim descendant in descendants)
            {
                var hasPathAccess = user.HasContentPathAccess(descendant, entityService, appCaches);

                if (!hasPathAccess || denied.Any(d => descendant.Path.StartsWith($"{d.Path},")))
                {
                    denied.Add(descendant);
                    continue;
                }

                DocumentPath path = BuildPathFromRoot(descendant.Path, idToPageCache);

                if (!await AreAllowedAsync(user, descendant.Key, path, descendant.Path, permissionsToCheck))
                {
                    denied.Add(descendant);
                }
            }
        }

        return denied.Count == 0
            ? ContentAuthorizationStatus.Success
            : ContentAuthorizationStatus.UnauthorizedMissingDescendantAccess;
    }

    /// <inheritdoc />
    /// <remarks>
    /// Umbraco asks this whenever a document is created, moved, copied, published or sorted at the content
    /// root. The root (<c>-1</c>) is not a real content item: the user needs start-node access to it, and
    /// every requested verb must be allowed at the package's virtual root, which holds the group defaults.
    /// That is the same answer the Access Viewer shows for the root.
    /// </remarks>
    public async Task<ContentAuthorizationStatus> AuthorizeRootAccessAsync(IUser user, ISet<string> permissionsToCheck)
    {
        var startNodeIds = user.CalculateContentStartNodeIds(entityService, appCaches);
        if (!ContentPermissions.HasPathAccess(
                Constants.System.RootString, startNodeIds, Constants.System.RecycleBinContent))
        {
            return ContentAuthorizationStatus.UnauthorizedMissingRootAccess;
        }

        return await AreAllowedByGroupDefaultsAsync(user, Constants.System.RootString, permissionsToCheck)
            ? ContentAuthorizationStatus.Success
            : ContentAuthorizationStatus.UnauthorizedMissingPermissionAccess;
    }

    /// <summary>
    /// Recycle bin check. Umbraco asks this to delete a document permanently or empty the bin (Delete), to
    /// restore one (Move) and to look up its original parent (Read).
    /// </summary>
    /// <remarks>
    /// The recycle bin (<c>-20</c>) is not a real content item: the user needs start-node access to it, and,
    /// as in Umbraco's own service, every requested verb must be allowed by the group defaults, which the
    /// package keeps at its virtual root.
    /// </remarks>
    /// <param name="user">The user to authorize.</param>
    /// <param name="permissionsToCheck">The verbs that must all be allowed.</param>
    /// <returns>The authorization status.</returns>
    public async Task<ContentAuthorizationStatus> AuthorizeBinAccessAsync(IUser user, ISet<string> permissionsToCheck)
    {
        var startNodeIds = user.CalculateContentStartNodeIds(entityService, appCaches);
        if (!ContentPermissions.HasPathAccess(
                Constants.System.RecycleBinContentString, startNodeIds, Constants.System.RecycleBinContent))
        {
            return ContentAuthorizationStatus.UnauthorizedMissingBinAccess;
        }

        return await AreAllowedByGroupDefaultsAsync(user, Constants.System.RecycleBinContentString, permissionsToCheck)
            ? ContentAuthorizationStatus.Success
            : ContentAuthorizationStatus.UnauthorizedMissingPermissionAccess;
    }

    /// <summary>
    /// Whether every verb is allowed by the user's group defaults, which the package keeps at its virtual
    /// root. The root and the recycle bin are not nodes in the tree, so their checks are decided here.
    /// </summary>
    /// <param name="user">The user to resolve for.</param>
    /// <param name="umbracoPath">
    /// The path Umbraco itself checks for this location (<c>-1</c> or <c>-20</c>), used for the verbs this
    /// package does not manage.
    /// </param>
    /// <param name="permissionsToCheck">The verbs that must all be allowed; none means allowed.</param>
    /// <returns><see langword="true"/> when every verb is allowed.</returns>
    private Task<bool> AreAllowedByGroupDefaultsAsync(IUser user, string umbracoPath, ISet<string> permissionsToCheck) =>
        permissionsToCheck.Count == 0
            ? Task.FromResult(true)
            : AreAllowedAsync(
                user,
                AdvancedPermissionsConstants.VirtualRootNodeKey,
                new DocumentPath([AdvancedPermissionsConstants.VirtualRootNodeKey], null),
                umbracoPath,
                permissionsToCheck);

    /// <summary>
    /// Whether every requested verb is allowed for the user at one location.
    /// </summary>
    /// <remarks>
    /// <para>
    /// The verbs this package manages (<see cref="AdvancedPermissionsConstants.AllVerbs"/>) are decided by
    /// the Advanced Permissions resolution. Each one must be present in its answer and allowed, so a verb the
    /// resolution did not answer for counts as denied, never as allowed.
    /// </para>
    /// <para>
    /// Any other verb, for example one another package asks for, is decided exactly as Umbraco's own
    /// <see cref="IContentPermissionService"/> would: by the user's group permissions on the path. Those verbs
    /// used to be allowed unconditionally, because the resolution returns nothing for them and an empty answer
    /// read as "nothing denied".
    /// </para>
    /// </remarks>
    /// <param name="user">The user to authorize.</param>
    /// <param name="nodeKey">The node key, or the virtual root for the content root and recycle bin.</param>
    /// <param name="path">The node keys from the root to the node, and the node's document type.</param>
    /// <param name="umbracoPath">The materialised path Umbraco checks the unmanaged verbs on.</param>
    /// <param name="permissionsToCheck">The verbs that must all be allowed.</param>
    /// <returns><see langword="true"/> when every verb is allowed.</returns>
    private async Task<bool> AreAllowedAsync(
        IUser user,
        Guid nodeKey,
        DocumentPath path,
        string umbracoPath,
        ISet<string> permissionsToCheck)
    {
        var managed = permissionsToCheck
            .Where(verb => AdvancedPermissionsConstants.AllVerbs.Contains(verb, StringComparer.Ordinal))
            .ToList();
        var unmanaged = permissionsToCheck
            .Where(verb => !AdvancedPermissionsConstants.AllVerbs.Contains(verb, StringComparer.Ordinal))
            .ToList();

        if (managed.Count > 0)
        {
            _contentTypes.Offer(user, nodeKey, path.ContentTypeKey);
            var resolved = await advancedPermissionService.ResolveAllAsync(user.Key, nodeKey, path.PathFromRoot, managed);
            if (!managed.All(verb => resolved.TryGetValue(verb, out var permission) && permission.IsAllowed))
            {
                return false;
            }
        }

        if (unmanaged.Count > 0)
        {
            var granted = userService.GetPermissionsForPath(user, umbracoPath).GetAllPermissions();
            if (!unmanaged.All(granted.Contains))
            {
                return false;
            }
        }

        return true;
    }

    /// <inheritdoc />
    public async Task<ContentAuthorizationStatus> AuthorizeCultureAccessAsync(
        IUser user,
        ISet<string> culturesToCheck)
    {
        // Culture access is not part of the advanced permission model.
        // We delegate to the standard Umbraco group language settings.
        if (user.Groups.Any(group => group.HasAccessToAllLanguages))
        {
            return ContentAuthorizationStatus.Success;
        }

        var allowedLanguages = user.Groups.SelectMany(g => g.AllowedLanguages).Distinct().ToArray();
        var allowedLanguageIsoCodes = await languageService.GetIsoCodesByIdsAsync(allowedLanguages);

        return culturesToCheck.All(culture => allowedLanguageIsoCodes.InvariantContains(culture))
            ? ContentAuthorizationStatus.Success
            : ContentAuthorizationStatus.UnauthorizedMissingCulture;
    }

    /// <inheritdoc />
    public async Task<ISet<Guid>> FilterAuthorizedAccessAsync(
        IUser user,
        IEnumerable<Guid> contentKeys,
        ISet<string> permissionsToCheck)
    {
        Guid[] keysArray = contentKeys.ToArray();
        var authorizedKeys = new HashSet<Guid>();

        if (keysArray.Length == 0)
        {
            return authorizedKeys;
        }

        TreeEntityPath[] entityPaths = entityService
            .GetAllPaths(UmbracoObjectTypes.Document, keysArray)
            .ToArray();

        if (entityPaths.Length == 0)
        {
            return authorizedKeys;
        }

        var startNodeIds = user.CalculateContentStartNodeIds(entityService, appCaches);
        var idToPageCache = new Dictionary<int, PathPage>();

        foreach (TreeEntityPath entityPath in entityPaths)
        {
            if (!ContentPermissions.HasPathAccess(
                    entityPath.Path, startNodeIds, Constants.System.RecycleBinContent))
            {
                continue;
            }

            DocumentPath path = BuildPathFromRoot(entityPath.Path, idToPageCache);

            if (await AreAllowedAsync(user, entityPath.Key, path, entityPath.Path, permissionsToCheck))
            {
                authorizedKeys.Add(entityPath.Key);
            }
        }

        return authorizedKeys;
    }

    /// <summary>
    /// Gets the effective permissions for a user on the specified content items.
    /// </summary>
    /// <remarks>
    /// <para>
    /// This is the Umbraco 18 extension point (introduced by
    /// <see href="https://github.com/umbraco/Umbraco-CMS/pull/22400">PR #22400</see>) that routes the
    /// backoffice UI's permission resolution — the current-user permission endpoints and
    /// <c>DocumentPermissionMapper</c> — through <see cref="IContentPermissionService"/>. Implementing it
    /// makes the Advanced Security model the authority for the verbs surfaced to the UI for content the
    /// native granular store knows about, and for the dedicated per-document current-user endpoint.
    /// </para>
    /// <para>
    /// Each verb is resolved per-node via <see cref="INodePermissionService.ResolveAllAsync"/> so the
    /// returned set already reflects inheritance, scope, and priority overrides. Exactly one
    /// <see cref="NodePermissions"/> is returned per requested key — including keys that do not resolve to
    /// an existing node (e.g. an unsaved draft's pre-assigned Guid), which return an empty verb set. This
    /// keeps parity with the package's "200 with empty list" contract and avoids the spurious 404 the
    /// per-document current-user endpoint returns when fewer entries come back than ids requested.
    /// </para>
    /// </remarks>
    /// <param name="user">The user to resolve permissions for.</param>
    /// <param name="contentKeys">The identifiers of the content items to resolve permissions for.</param>
    /// <returns>The effective (allowed) permission verbs for each requested content item.</returns>
    public async Task<IEnumerable<NodePermissions>> GetPermissionsAsync(IUser user, IEnumerable<Guid> contentKeys)
    {
        Guid[] keysArray = contentKeys.ToArray();
        var result = new List<NodePermissions>(keysArray.Length);

        if (keysArray.Length == 0)
        {
            return result;
        }

        // Map each existing node key to its materialised path; keys that don't resolve are simply absent.
        var pathsByKey = entityService
            .GetAllPaths(UmbracoObjectTypes.Document, keysArray)
            .ToDictionary(p => p.Key, p => p.Path);

        // Share a single cache of loaded pages across all path lookups to avoid redundant DB calls.
        var idToPageCache = new Dictionary<int, PathPage>();

        foreach (Guid key in keysArray)
        {
            var allowedVerbs = new HashSet<string>();

            if (pathsByKey.TryGetValue(key, out var umbracoPath))
            {
                DocumentPath path = BuildPathFromRoot(umbracoPath, idToPageCache);
                if (path.PathFromRoot.Count > 0)
                {
                    _contentTypes.Offer(user, key, path.ContentTypeKey);
                    var resolved = await advancedPermissionService.ResolveAllAsync(user.Key, key, path.PathFromRoot);
                    foreach (var permission in resolved.Values)
                    {
                        if (permission.IsAllowed)
                        {
                            allowedVerbs.Add(permission.Verb);
                        }
                    }
                }
            }

            result.Add(new NodePermissions { NodeKey = key, Permissions = allowedVerbs });
        }

        return result;
    }

    /// <summary>
    /// Filters the user-group default ("fallback") permissions surfaced to the backoffice UI, removing only
    /// the document node verbs this package manages and passing every other verb through unchanged.
    /// </summary>
    /// <remarks>
    /// <para>
    /// The Advanced Security model has no independent fallback layer for the document <em>node</em> verbs it
    /// owns (<see cref="AdvancedPermissionsConstants.AllVerbs"/>): group defaults are represented as virtual-root
    /// entries and are already resolved per-node by <see cref="GetPermissionsAsync"/>. Those verbs are therefore
    /// stripped here so the native UI never grants a document action purely on an un-scoped group default —
    /// per-node resolution stays the sole authority for content action visibility.
    /// </para>
    /// <para>
    /// Verbs the package does <em>not</em> manage are passed through untouched. In Umbraco 18 these include the
    /// property-value (<c>Umb.Document.PropertyValue.Read/Write</c>) and element (<c>Umb.Element.*</c>) permissions,
    /// whose enforcement is driven client-side from these fallback permissions. Returning an empty set (as a
    /// previous version did) silently disabled that native gating — hiding document property fields and locking
    /// element editing. Passing non-managed verbs through keeps all such native behaviour working, now and for
    /// any future verb Umbraco introduces.
    /// </para>
    /// </remarks>
    /// <param name="user">The user whose fallback permissions are being filtered.</param>
    /// <param name="fallbackPermissions">The fallback permissions aggregated from the user's groups.</param>
    /// <returns>The fallback permissions with this package's managed document node verbs removed.</returns>
    public Task<ISet<string>> FilterFallbackPermissionsAsync(IUser user, ISet<string> fallbackPermissions)
        => Task.FromResult<ISet<string>>(
            fallbackPermissions
                .Where(verb => !AdvancedPermissionsConstants.AllVerbs.Contains(verb, StringComparer.Ordinal))
                .ToHashSet(StringComparer.Ordinal));

    /// <summary>
    /// Parses an Umbraco content path string (e.g. <c>"-1,1001,1002,1003"</c>) and returns the ordered
    /// list of content node Guids from the root down to the target node, with the target's document type.
    /// Maintains an in-memory cache of the loaded pages to reduce database calls when resolving
    /// multiple paths within a single authorization operation.
    /// </summary>
    /// <remarks>
    /// The root node (<c>-1</c>) is excluded from the result because it is a virtual node.
    /// Group defaults cover the "virtual root" layer via the resolution algorithm.
    /// </remarks>
    /// <param name="path">The Umbraco path string, e.g. <c>"-1,1001,1002"</c>.</param>
    /// <param name="idToPageCache">
    /// Accumulates the loaded pages across multiple calls. Prevents repeated database lookups for ancestors
    /// shared by sibling content nodes.
    /// </param>
    /// <returns>The keys of the real content nodes in the path, and the document type of the last one.</returns>
    private DocumentPath BuildPathFromRoot(string path, Dictionary<int, PathPage> idToPageCache)
    {
        var pathIds = path.Split(',')
            .Select(int.Parse)
            .Where(id => id > 0)
            .ToArray();

        // Find IDs that are not yet cached
        var uncachedIds = pathIds.Where(id => !idToPageCache.ContainsKey(id)).ToArray();

        if (uncachedIds.Length > 0)
        {
            foreach (IEntitySlim page in entityService.GetAll(UmbracoObjectTypes.Document, uncachedIds))
            {
                idToPageCache[page.Id] = new PathPage(page.Key, ContentTypeOfNodeCache.ContentTypeOf(page));
            }
        }

        var pathFromRoot = new List<Guid>(pathIds.Length);
        Guid? contentTypeKey = null;
        foreach (var id in pathIds)
        {
            if (idToPageCache.TryGetValue(id, out PathPage page))
            {
                pathFromRoot.Add(page.Key);
                contentTypeKey = page.ContentTypeKey;
            }
        }

        return new DocumentPath(pathFromRoot, contentTypeKey);
    }

    /// <summary>What is remembered of a loaded page during one operation.</summary>
    /// <param name="Key">The page's key.</param>
    /// <param name="ContentTypeKey">Its document type, if known.</param>
    private readonly record struct PathPage(Guid Key, Guid? ContentTypeKey);

    /// <summary>The way from the root to a page.</summary>
    /// <param name="PathFromRoot">The keys from the root down to and including the page.</param>
    /// <param name="ContentTypeKey">The page's document type, if known.</param>
    private readonly record struct DocumentPath(IReadOnlyList<Guid> PathFromRoot, Guid? ContentTypeKey);
}
