using Microsoft.Extensions.Logging;
using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Events;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Notifications;

namespace Umbraco.Community.AdvancedPermissions.Services;

/// <summary>
/// Resolves and manages advanced security permissions for content nodes. Binds the shared
/// <see cref="NodePermissionServiceBase{TNotification}"/> orchestration to the content repository, the
/// content cache (<c>UAP</c> prefix), the content verb set
/// (<see cref="AdvancedPermissionsConstants.AllVerbs"/>) and the content change notification
/// (<see cref="AdvancedPermissionsChangedNotification"/>).
/// </summary>
/// <remarks>
/// Content is the one family with rules for one document type. They only take part when the service is created
/// with the longer constructor, which is the one the container uses. The shorter one is what earlier releases
/// had; it resolves as they did.
/// </remarks>
/// <param name="repository">The content-node permission repository.</param>
/// <param name="resolver">The pure resolver that applies inheritance and priority rules.</param>
/// <param name="userService">The Umbraco user service used to look up user group memberships.</param>
/// <param name="cache">The content two-level permission cache.</param>
/// <param name="eventAggregator">
/// Used to publish <see cref="AdvancedPermissionsChangedNotification"/> after a write has been
/// persisted and the cache invalidated.
/// </param>
/// <param name="logger">Used to record a notification handler's failure without letting it propagate.</param>
public sealed class AdvancedPermissionService(
    IAdvancedPermissionRepository repository,
    IPermissionResolver resolver,
    IUserService userService,
    AdvancedPermissionCache cache,
    IEventAggregator eventAggregator,
    ILogger<AdvancedPermissionService> logger)
    : NodePermissionServiceBase<AdvancedPermissionsChangedNotification>(
            repository, resolver, userService, cache, AdvancedPermissionsConstants.AllVerbs, eventAggregator, logger),
        IAdvancedPermissionService
{
    private readonly ContentTypeRuleSource? _contentTypeRules;
    private readonly IPermissionResolver _resolver = resolver;

    /// <summary>
    /// Creates the service with rules for one document type.
    /// </summary>
    /// <param name="repository">The content-node permission repository.</param>
    /// <param name="resolver">The pure resolver that applies inheritance and priority rules.</param>
    /// <param name="userService">The Umbraco user service used to look up user group memberships.</param>
    /// <param name="cache">The content two-level permission cache.</param>
    /// <param name="eventAggregator">Used to publish a notification after a write.</param>
    /// <param name="logger">Used to record a notification handler's failure.</param>
    /// <param name="docTypeRepository">The store the rules for one document type are in.</param>
    /// <param name="docTypeCache">The cache of that store, shared with the create rules.</param>
    /// <param name="entityService">Umbraco's entity service, for the document type of a page nobody loaded yet.</param>
    /// <param name="appCaches">Umbraco's application caches, which hold the document type of pages.</param>
    public AdvancedPermissionService(
        IAdvancedPermissionRepository repository,
        IPermissionResolver resolver,
        IUserService userService,
        AdvancedPermissionCache cache,
        IEventAggregator eventAggregator,
        ILogger<AdvancedPermissionService> logger,
        IDocTypePermissionRepository docTypeRepository,
        DocTypePermissionCache docTypeCache,
        IEntityService entityService,
        AppCaches appCaches)
        : this(repository, resolver, userService, cache, eventAggregator, logger) =>
        _contentTypeRules = new ContentTypeRuleSource(docTypeRepository, docTypeCache, entityService, appCaches);

    /// <inheritdoc />
    protected override Task<PermissionResolutionContext> CompleteContextAsync(
        PermissionResolutionContext context,
        CancellationToken cancellationToken) =>
        _contentTypeRules?.CompleteAsync(context, cancellationToken) ?? Task.FromResult(context);

    /// <summary>
    /// Resolves one permission for a page that doesn't exist yet, as far as a rule for its document type has a say
    /// in it.
    /// </summary>
    /// <param name="userKey">The user.</param>
    /// <param name="parentPath">The path to the page above it, from the root. Empty at the top of the tree.</param>
    /// <param name="contentTypeKey">The document type of the new page.</param>
    /// <param name="verb">The permission.</param>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <returns>
    /// The result, or <see langword="null"/> when no rule for the document type is about this permission here. What
    /// Umbraco decides for a new page is then left as it is.
    /// </returns>
    internal async Task<EffectivePermission?> ResolveForNewPageAsync(
        Guid userKey,
        IReadOnlyList<Guid> parentPath,
        Guid contentTypeKey,
        string verb,
        CancellationToken cancellationToken = default)
    {
        if (_contentTypeRules is null || !ContentTypeRuleVerbs.TryGetStoredVerb(verb, out var storedVerb))
        {
            return null;
        }

        // A key of its own, and nothing is cached: the page may never be made.
        var newPage = Guid.NewGuid();
        var context = await _contentTypeRules.CompleteAsync(
            await BuildUserContextAsync(userKey, newPage, [.. parentPath, newPage], cancellationToken),
            contentTypeKey,
            cancellationToken);

        return context.ContentTypeEntries.Any(rule => rule.Verb == storedVerb)
            ? _resolver.Resolve(context, verb)
            : null;
    }

    /// <inheritdoc />
    protected override AdvancedPermissionsChangedNotification CreateChangedNotification(
        Guid nodeKey,
        string roleAlias,
        IReadOnlyList<string> verbs) =>
        new(nodeKey, roleAlias, verbs);
}
