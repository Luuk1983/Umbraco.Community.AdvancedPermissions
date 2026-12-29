using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;

namespace Umbraco.Community.AdvancedPermissions.Caching;

/// <summary>
/// Remembers the document type of pages for ten minutes, so that rules for one document type don't cost a
/// database query per page. The answer is the same for every user.
/// </summary>
/// <remarks>
/// <para>
/// A rule for the whole site matches every page. Looking up the type of each page would then add a query per
/// page: 5,000 when a page with 5,000 pages below it is deleted. But whoever asks for the permissions of a page
/// has just loaded it, to know its path, and its type came along. <see cref="Offer(IUser, Guid, Guid?)"/> takes it from there.
/// Only a page nobody offered is read, once.
/// </para>
/// <para>
/// The type of an existing page can't be changed in the backoffice. Code can do it. Loading the page offers the
/// new type, so an answer based on the old one lasts no longer than resolved permissions are kept.
/// </para>
/// <para>
/// Key: <c>UAP.NodeType.{nodeKey}</c>. The class holds nothing itself, so any number can exist over the same
/// <see cref="AppCaches"/>.
/// </para>
/// </remarks>
/// <param name="appCaches">Umbraco's application caches.</param>
internal sealed class ContentTypeOfNodeCache(AppCaches appCaches)
{
    private const string Prefix = "UAP.NodeType.";

    private static readonly TimeSpan Ttl = TimeSpan.FromMinutes(10);

    private readonly AdvancedPermissionCache _resolved = new(appCaches);
    private readonly DocTypePermissionCache _rules = new(appCaches);

    /// <summary>Remembers the document type of a page.</summary>
    /// <param name="nodeKey">The page.</param>
    /// <param name="contentTypeKey">Its document type.</param>
    public void Set(Guid nodeKey, Guid contentTypeKey) =>
        appCaches.RuntimeCache.Insert(Prefix + nodeKey, () => contentTypeKey, Ttl);

    /// <summary>Gets the document type of a page, reading the page when it is not known yet.</summary>
    /// <param name="nodeKey">The page.</param>
    /// <param name="entityService">Umbraco's entity service.</param>
    /// <returns>
    /// The document type, or <see langword="null"/> when the page doesn't exist. That is not remembered: the
    /// page may be about to be saved for the first time.
    /// </returns>
    public Guid? GetOrRead(Guid nodeKey, IEntityService entityService)
    {
        if (appCaches.RuntimeCache.Get(Prefix + nodeKey) is Guid known)
        {
            return known;
        }

        var contentTypeKey = ContentTypeOf(entityService.Get(nodeKey, UmbracoObjectTypes.Document));
        if (contentTypeKey is { } key)
        {
            Set(nodeKey, key);
        }

        return contentTypeKey;
    }

    /// <summary>
    /// Offers the document type of a page whose permissions are about to be resolved for a user, by whoever has
    /// loaded the page. It is only remembered when the resolution may need it.
    /// </summary>
    /// <param name="user">The user.</param>
    /// <param name="nodeKey">The page.</param>
    /// <param name="contentTypeKey">Its document type, if known.</param>
    public void Offer(IUser user, Guid nodeKey, Guid? contentTypeKey)
    {
        // The answer is there already, so the type won't be asked for.
        if (contentTypeKey is not { } key || _resolved.GetResolved(user.Key, nodeKey) is not null)
        {
            return;
        }

        if (MayHaveRules(AdvancedPermissionsConstants.EveryoneRoleAlias) || user.Groups.Any(group => MayHaveRules(group.Alias)))
        {
            Set(nodeKey, key);
        }
    }

    /// <summary>
    /// Offers the document type of a page whose permissions are about to be resolved for one user group.
    /// </summary>
    /// <param name="roleAlias">The user group.</param>
    /// <param name="nodeKey">The page.</param>
    /// <param name="contentTypeKey">Its document type, if known.</param>
    public void Offer(string roleAlias, Guid nodeKey, Guid? contentTypeKey)
    {
        if (contentTypeKey is { } key && MayHaveRules(roleAlias))
        {
            Set(nodeKey, key);
        }
    }

    /// <summary>
    /// Offers the document type of a page whose permissions are about to be resolved for a user of whom only the
    /// key is known. Finding out the groups would cost more than remembering one type.
    /// </summary>
    /// <param name="userKey">The user.</param>
    /// <param name="nodeKey">The page.</param>
    /// <param name="contentTypeKey">Its document type, if known.</param>
    public void Offer(Guid userKey, Guid nodeKey, Guid? contentTypeKey)
    {
        if (contentTypeKey is { } key && _resolved.GetResolved(userKey, nodeKey) is null)
        {
            Set(nodeKey, key);
        }
    }

    /// <summary>Reads the document type from a page as Umbraco loads it.</summary>
    /// <param name="page">The page.</param>
    /// <returns>The document type, or <see langword="null"/> when there is none.</returns>
    public static Guid? ContentTypeOf(IEntitySlim? page) =>
        page is IContentEntitySlim content && content.ContentTypeKey != Guid.Empty ? content.ContentTypeKey : null;

    /// <summary>
    /// Whether a user group has rules for one document type, as far as is known without asking the database.
    /// </summary>
    /// <param name="roleAlias">The user group.</param>
    /// <returns><see langword="false"/> only when its rules have been read and there are none.</returns>
    private bool MayHaveRules(string roleAlias) => _rules.GetContentTypeRules(roleAlias) is not { Count: 0 };
}
