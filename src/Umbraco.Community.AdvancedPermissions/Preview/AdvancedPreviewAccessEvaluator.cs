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
using Umbraco.Community.AdvancedPermissions.Services;

namespace Umbraco.Community.AdvancedPermissions.Preview;

/// <summary>
/// Decides whether the current website-preview user may see a draft document or Library element, using
/// Advanced Permissions' Read verdicts instead of Umbraco's native group permissions.
/// </summary>
/// <remarks>
/// <para>
/// Since Umbraco 18.3.0 the website preview only shows a draft to a previewing user who may browse it.
/// Umbraco's own evaluator reads that from the native group permissions, bypassing
/// <see cref="IContentPermissionService"/> and <see cref="IElementPermissionService"/>. Once this package is
/// installed those native permissions are no longer the authority — they are frozen at install time and still
/// editable through Umbraco's user group API — so an editor the package denies Read could still read the draft
/// through preview.
/// </para>
/// <para>
/// This evaluator mirrors Umbraco's own step for step (no preview user means server-side code asked and is
/// allowed; a preview user needs the section, start-node access and Read) and only swaps the Read decision.
/// <see cref="PreviewAccessHook"/> puts it in place of Umbraco's evaluator where that hook exists.
/// </para>
/// </remarks>
/// <param name="previewService">Resolves the verified preview session's identity.</param>
/// <param name="userService">Looks up the previewing user.</param>
/// <param name="entityService">Resolves node keys and element paths.</param>
/// <param name="appCaches">Holds the per-request preview user and per-path answers.</param>
/// <param name="advancedPermissionService">Resolves the document Read verdict.</param>
/// <param name="elementPermissionService">Resolves the Library element Read verdict.</param>
public sealed class AdvancedPreviewAccessEvaluator(
    IPreviewService previewService,
    IUserService userService,
    IEntityService entityService,
    AppCaches appCaches,
    IAdvancedPermissionService advancedPermissionService,
    IElementNodePermissionService elementPermissionService)
{
    private const string PreviewUserCacheKey = "UAP.PreviewAccess.PreviewUser";

    /// <summary>Where the document type of a draft is left for the resolution, so it isn't read again.</summary>
    private readonly ContentTypeOfNodeCache _contentTypes = new(appCaches);

    /// <summary>
    /// Whether the current preview user may see a draft document.
    /// </summary>
    /// <param name="content">The draft being rendered.</param>
    /// <returns>
    /// <see langword="true"/> when there is no preview user (the draft was asked for by server-side code), or
    /// the preview user has the Content section, start-node access to the draft and Read on it.
    /// </returns>
    public bool CanPreviewDocument(IPublishedContent content)
    {
        var previewUser = GetPreviewUser();

        if (previewUser.User is null)
        {
            return true;
        }

        if (!previewUser.User.HasSectionAccess(Constants.Applications.Content) || string.IsNullOrWhiteSpace(content.Path))
        {
            return false;
        }

        return previewUser.DocumentAccess.GetOrAdd(
            content.Path,
            path => HasDocumentReadAccess(previewUser.User, content.Key, path));
    }

    /// <summary>
    /// Whether the current preview user may see a draft Library element.
    /// </summary>
    /// <param name="element">The draft being rendered.</param>
    /// <returns>
    /// <see langword="true"/> when there is no preview user (the draft was asked for by server-side code), or
    /// the preview user has the Library section, Library start-node access to the element and Read on it.
    /// </returns>
    public bool CanPreviewElement(IPublishedElement element)
    {
        var previewUser = GetPreviewUser();

        if (previewUser.User is null)
        {
            return true;
        }

        if (!previewUser.User.HasSectionAccess(Constants.Applications.Library))
        {
            return false;
        }

        // Published elements do not carry their tree path, so it is looked up once per element per request.
        var path = previewUser.ElementPaths.GetOrAdd(
            element.Key,
            key => entityService.GetAllPaths(UmbracoObjectTypes.Element, key).FirstOrDefault()?.Path);

        return !string.IsNullOrWhiteSpace(path)
               && previewUser.ElementAccess.GetOrAdd(path, p => HasElementReadAccess(previewUser.User, element.Key, p));
    }

    /// <summary>
    /// Whether the preview user has start-node access to the draft document and Advanced Permissions allows
    /// Read on it.
    /// </summary>
    /// <param name="user">The preview user.</param>
    /// <param name="nodeKey">The draft's key.</param>
    /// <param name="path">The draft's materialised path.</param>
    /// <returns><see langword="true"/> when the draft may be shown.</returns>
    private bool HasDocumentReadAccess(IUser user, Guid nodeKey, string path)
    {
        if (!ContentPermissions.HasPathAccess(
                path,
                user.CalculateContentStartNodeIds(entityService, appCaches),
                Constants.System.RecycleBinContent))
        {
            return false;
        }

        var pathFromRoot = BuildDocumentPathFromRoot(path, out var contentTypeKey);
        _contentTypes.Offer(user, nodeKey, contentTypeKey);

        // Synchronous because Umbraco's hook is; Umbraco's own evaluator waits on its async calls the same way.
        var resolved = advancedPermissionService
            .ResolveAllAsync(user.Key, nodeKey, pathFromRoot, [AdvancedPermissionsConstants.VerbRead])
            .GetAwaiter()
            .GetResult();

        return resolved.TryGetValue(AdvancedPermissionsConstants.VerbRead, out var read) && read.IsAllowed;
    }

    /// <summary>
    /// Whether the preview user has Library start-node access to the draft element and Advanced Permissions
    /// allows Read on it.
    /// </summary>
    /// <param name="user">The preview user.</param>
    /// <param name="elementKey">The element's key.</param>
    /// <param name="path">The element's materialised path in the Library tree.</param>
    /// <returns><see langword="true"/> when the draft may be shown.</returns>
    private bool HasElementReadAccess(IUser user, Guid elementKey, string path)
    {
        if (!ContentPermissions.HasPathAccess(
                path,
                user.CalculateElementStartNodeIds(entityService, appCaches),
                Constants.System.RecycleBinElement))
        {
            return false;
        }

        var resolved = elementPermissionService
            .ResolveAllAsync(
                user.Key,
                elementKey,
                ElementTreePathResolver.BuildPathFromRoot(entityService, path),
                [AdvancedPermissionsConstants.VerbElementRead])
            .GetAwaiter()
            .GetResult();

        return resolved.TryGetValue(AdvancedPermissionsConstants.VerbElementRead, out var read) && read.IsAllowed;
    }

    /// <summary>
    /// Converts a document's materialised path such as <c>-1,1050,1063</c> into the node keys from the root down.
    /// </summary>
    /// <param name="path">The materialised path.</param>
    /// <param name="contentTypeKey">The document type of the last node on the path, if known.</param>
    /// <returns>The keys of the real nodes on the path, root first.</returns>
    private IReadOnlyList<Guid> BuildDocumentPathFromRoot(string path, out Guid? contentTypeKey)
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

    /// <summary>Gets the preview user of the current request, resolving it once.</summary>
    /// <returns>The preview user.</returns>
    private PreviewUser GetPreviewUser() =>
        (PreviewUser)appCaches.RequestCache.Get(PreviewUserCacheKey, ResolvePreviewUser)!;

    /// <summary>
    /// Resolves the user of the verified preview session, as Umbraco's own evaluator does.
    /// </summary>
    /// <returns>The preview user, or <see cref="PreviewUser.None"/> when there is no preview session.</returns>
    private PreviewUser ResolvePreviewUser()
    {
        var identityAttempt = previewService.TryGetPreviewClaimsIdentityAsync().GetAwaiter().GetResult();
        var userKey = identityAttempt.Success ? identityAttempt.Result?.GetUserKey() : null;
        var user = userKey.HasValue ? userService.GetAsync(userKey.Value).GetAwaiter().GetResult() : null;

        return user is null ? PreviewUser.None : new PreviewUser(user);
    }

    /// <summary>
    /// The preview user of one request, with the answers already given for it.
    /// </summary>
    /// <param name="User">The previewing user, or <see langword="null"/> when there is none.</param>
    private sealed record PreviewUser(IUser? User)
    {
        /// <summary>No preview session.</summary>
        public static readonly PreviewUser None = new((IUser?)null);

        /// <summary>Answers per document path, so a page listing many drafts resolves each one once.</summary>
        public ConcurrentDictionary<string, bool> DocumentAccess { get; } = new(StringComparer.Ordinal);

        /// <summary>Answers per Library element path.</summary>
        public ConcurrentDictionary<string, bool> ElementAccess { get; } = new(StringComparer.Ordinal);

        /// <summary>Library element paths per element key; <see langword="null"/> when not in the tree.</summary>
        public ConcurrentDictionary<Guid, string?> ElementPaths { get; } = new();
    }
}
