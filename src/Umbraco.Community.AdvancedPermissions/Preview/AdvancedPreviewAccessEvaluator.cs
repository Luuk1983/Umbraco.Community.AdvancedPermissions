using System.Collections.Concurrent;
using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Models.PublishedContent;
using Umbraco.Cms.Core.Security;
using Umbraco.Cms.Core.Services;
using Umbraco.Extensions;
using Umbraco.Community.AdvancedPermissions.Core.Constants;
using Umbraco.Community.AdvancedPermissions.Core.Interfaces;
using Umbraco.Community.AdvancedPermissions.Caching;

namespace Umbraco.Community.AdvancedPermissions.Preview;

/// <summary>
/// Decides whether the current website-preview user may see a draft, using Advanced Permissions' Read verdict
/// instead of Umbraco's native group permissions.
/// </summary>
/// <remarks>
/// <para>
/// Since Umbraco 17.7.2 the website preview only shows a draft to a previewing user who may browse it.
/// Umbraco's own evaluator reads that from the native group permissions, bypassing
/// <see cref="IContentPermissionService"/>. Once this package is installed those native permissions are no
/// longer the authority — they are frozen at install time and still editable through Umbraco's user group
/// API — so an editor the package denies Read could still read the draft through preview.
/// </para>
/// <para>
/// This evaluator mirrors Umbraco's own step for step (no preview user means server-side code asked and is
/// allowed; a preview user needs the Content section, start-node access and Read) and only swaps the Read
/// decision. <see cref="PreviewAccessHook"/> puts it in place of Umbraco's evaluator where that hook exists.
/// </para>
/// </remarks>
/// <param name="previewService">Resolves the verified preview session's identity.</param>
/// <param name="userService">Looks up the previewing user.</param>
/// <param name="entityService">Resolves node keys along a path.</param>
/// <param name="appCaches">Holds the per-request preview user and per-path answers.</param>
/// <param name="advancedPermissionService">Resolves the Read verdict.</param>
public sealed class AdvancedPreviewAccessEvaluator(
    IPreviewService previewService,
    IUserService userService,
    IEntityService entityService,
    AppCaches appCaches,
    IAdvancedPermissionService advancedPermissionService)
{
    private const string PreviewUserCacheKey = "UAP.PreviewAccess.PreviewUser";

    /// <summary>Where the document type of a draft is left for the resolution, so it isn't read again.</summary>
    private readonly ContentTypeOfNodeCache _contentTypes = new(appCaches);

    /// <summary>
    /// Whether the current preview user may see a draft.
    /// </summary>
    /// <param name="content">The draft being rendered.</param>
    /// <returns>
    /// <see langword="true"/> when there is no preview user (the draft was asked for by server-side code), or
    /// the preview user has the Content section, start-node access to the draft and Read on it.
    /// </returns>
    public bool CanPreviewDocument(IPublishedContent content)
    {
        var previewUser = (PreviewUser)appCaches.RequestCache.Get(PreviewUserCacheKey, ResolvePreviewUser)!;

        if (previewUser.User is null)
        {
            return true;
        }

        if (!previewUser.HasContentSectionAccess || string.IsNullOrWhiteSpace(content.Path))
        {
            return false;
        }

        return previewUser.ReadAccess.GetOrAdd(content.Path, path => HasReadAccess(previewUser, content.Key, path));
    }

    /// <summary>
    /// Whether the preview user has start-node access to the draft and Advanced Permissions allows Read on it.
    /// </summary>
    /// <param name="previewUser">The preview user.</param>
    /// <param name="nodeKey">The draft's key.</param>
    /// <param name="path">The draft's materialised path.</param>
    /// <returns><see langword="true"/> when the draft may be shown.</returns>
    private bool HasReadAccess(PreviewUser previewUser, Guid nodeKey, string path)
    {
        if (!ContentPermissions.HasPathAccess(path, previewUser.StartNodeIds, Constants.System.RecycleBinContent))
        {
            return false;
        }

        var user = previewUser.User!;
        var pathFromRoot = BuildPathFromRoot(path, out var contentTypeKey);
        _contentTypes.Offer(user, nodeKey, contentTypeKey);

        // Synchronous because Umbraco's hook is; Umbraco's own evaluator waits on its async calls the same way.
        var resolved = advancedPermissionService
            .ResolveAllAsync(user.Key, nodeKey, pathFromRoot, [AdvancedPermissionsConstants.VerbRead])
            .GetAwaiter()
            .GetResult();

        return resolved.TryGetValue(AdvancedPermissionsConstants.VerbRead, out var read) && read.IsAllowed;
    }

    /// <summary>
    /// Converts a materialised path such as <c>-1,1050,1063</c> into the node keys from the root down.
    /// </summary>
    /// <param name="path">The materialised path.</param>
    /// <param name="contentTypeKey">The document type of the last node on the path, if known.</param>
    /// <returns>The keys of the real nodes on the path, root first.</returns>
    private IReadOnlyList<Guid> BuildPathFromRoot(string path, out Guid? contentTypeKey)
    {
        contentTypeKey = null;
        var ids = path
            .Split(',')
            .Select(segment => int.TryParse(segment, out var id) ? id : 0)
            .Where(id => id > 0)
            .ToArray();

        if (ids.Length == 0)
        {
            return [];
        }

        var nodesById = entityService
            .GetAll(UmbracoObjectTypes.Document, ids)
            .ToDictionary(entity => entity.Id);

        var nodes = ids.Where(nodesById.ContainsKey).Select(id => nodesById[id]).ToList();
        contentTypeKey = ContentTypeOfNodeCache.ContentTypeOf(nodes.LastOrDefault());
        return nodes.ConvertAll(node => node.Key);
    }

    /// <summary>
    /// Resolves the user of the verified preview session, as Umbraco's own evaluator does.
    /// </summary>
    /// <returns>The preview user, or <see cref="PreviewUser.None"/> when there is no preview session.</returns>
    private PreviewUser ResolvePreviewUser()
    {
        var identityAttempt = previewService.TryGetPreviewClaimsIdentityAsync().GetAwaiter().GetResult();
        var userKey = identityAttempt.Success ? identityAttempt.Result?.GetUserKey() : null;
        var user = userKey.HasValue ? userService.GetAsync(userKey.Value).GetAwaiter().GetResult() : null;

        return user is null
            ? PreviewUser.None
            : new PreviewUser(
                user,
                user.HasSectionAccess(Constants.Applications.Content),
                user.CalculateContentStartNodeIds(entityService, appCaches));
    }

    /// <summary>
    /// The preview user of one request, with the answers already given for it.
    /// </summary>
    /// <param name="User">The previewing user, or <see langword="null"/> when there is none.</param>
    /// <param name="HasContentSectionAccess">Whether the user has the Content section.</param>
    /// <param name="StartNodeIds">The user's combined content start nodes.</param>
    private sealed record PreviewUser(IUser? User, bool HasContentSectionAccess, int[]? StartNodeIds)
    {
        /// <summary>No preview session.</summary>
        public static readonly PreviewUser None = new(null, false, null);

        /// <summary>Answers per draft path, so a page listing many drafts resolves each one once.</summary>
        public ConcurrentDictionary<string, bool> ReadAccess { get; } = new(StringComparer.Ordinal);
    }
}
