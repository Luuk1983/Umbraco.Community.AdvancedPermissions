using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Caching;

namespace Umbraco.Community.AdvancedPermissions.Services;

/// <summary>
/// Adds the rules for one document type to a resolution, when there are any that can reach the page.
/// </summary>
/// <remarks>
/// Permissions are resolved all the time, so this does nothing it can avoid. The rules of a user group are read
/// once, into the cache the create rules already use. The document type of the page is only needed, and only
/// looked up, when one of them is on the path.
/// </remarks>
/// <param name="repository">The store of the document type table.</param>
/// <param name="cache">The cache of that table, per user group.</param>
/// <param name="entityService">Umbraco's entity service.</param>
/// <param name="appCaches">Umbraco's application caches.</param>
internal sealed class ContentTypeRuleSource(
    IDocTypePermissionRepository repository,
    DocTypePermissionCache cache,
    IEntityService entityService,
    AppCaches appCaches)
{
    private readonly ContentTypeOfNodeCache _contentTypes = new(appCaches);

    /// <summary>Adds the rules for the page's document type to the context.</summary>
    /// <param name="context">The context, with everything but these rules.</param>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <returns>The same context when no such rule can reach the page.</returns>
    public Task<PermissionResolutionContext> CompleteAsync(PermissionResolutionContext context, CancellationToken cancellationToken) =>
        CompleteAsync(context, null, cancellationToken);

    /// <summary>Adds the rules for a document type to the context of a page that may not exist yet.</summary>
    /// <param name="context">The context, with everything but these rules.</param>
    /// <param name="newPageType">The document type of a new page, or <see langword="null"/> to look it up.</param>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <returns>The same context when no such rule can reach the page.</returns>
    public async Task<PermissionResolutionContext> CompleteAsync(
        PermissionResolutionContext context,
        Guid? newPageType,
        CancellationToken cancellationToken)
    {
        // The content root and the recycle bin are resolved on the virtual root. They are no pages.
        var path = context.PathFromRoot;
        if (path.Count == 0 || path[^1] == AdvancedPermissionsConstants.VirtualRootNodeKey)
        {
            return context;
        }

        List<DocTypePermissionEntry>? reaching = null;
        foreach (var roleAlias in context.RoleAliases)
        {
            foreach (var rule in await GetRulesAsync(roleAlias, cancellationToken))
            {
                if (IsAbove(rule.NodeKey, path))
                {
                    (reaching ??= []).Add(rule);
                }
            }
        }

        if (reaching is null || (newPageType ?? _contentTypes.GetOrRead(context.TargetNodeKey, entityService)) is not { } contentTypeKey)
        {
            return context;
        }

        reaching.RemoveAll(rule => rule.ContentTypeKey != contentTypeKey);

        return reaching.Count == 0
            ? context
            : context with { TargetContentTypeKey = contentTypeKey, ContentTypeEntries = reaching };
    }

    /// <summary>Gets the rules for one document type of a user group, on every page.</summary>
    /// <param name="roleAlias">The user group.</param>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <returns>The rules, without create rules and anything else in the table.</returns>
    private async Task<IReadOnlyList<DocTypePermissionEntry>> GetRulesAsync(string roleAlias, CancellationToken cancellationToken)
    {
        if (cache.GetContentTypeRules(roleAlias) is { } cached)
        {
            return cached;
        }

        var entries = await repository.GetByRoleAsync(roleAlias, cancellationToken);
        cache.SetRoleEntries(roleAlias, entries);
        return DocTypePermissionCache.SelectContentTypeRules(entries);
    }

    /// <summary>Whether a rule is on a page above the target, or on the whole site.</summary>
    /// <param name="nodeKey">Where the rule is.</param>
    /// <param name="path">The path, with the target last.</param>
    /// <returns>Whether it can reach the target.</returns>
    private static bool IsAbove(Guid nodeKey, IReadOnlyList<Guid> path)
    {
        if (nodeKey == AdvancedPermissionsConstants.VirtualRootNodeKey)
        {
            return true;
        }

        for (var i = 0; i < path.Count - 1; i++)
        {
            if (path[i] == nodeKey)
            {
                return true;
            }
        }

        return false;
    }
}
