using Microsoft.Extensions.Logging;
using Umbraco.Cms.Core.Events;
using Umbraco.Cms.Core.Notifications;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Services;

namespace Umbraco.Community.AdvancedPermissions.Notifications;

/// <summary>
/// Deletes orphaned <c>DocTypePermission</c> rows when the referenced node, content type, or
/// user group is permanently removed.
/// </summary>
/// <remarks>
/// When a deleted content type had rules for that type, permissions change. Nothing else in the package notices
/// that, so this handler then forgets the resolved permissions and raises
/// <see cref="AdvancedPermissionsChangedNotification"/> for every page and user group that had such a rule.
/// </remarks>
/// <param name="repository">The doc-type permission repository.</param>
/// <param name="cache">The doc-type cache to invalidate after cleanup.</param>
/// <param name="logger">Logger for cleanup status messages.</param>
public sealed class DocTypePermissionCleanup(
    IDocTypePermissionRepository repository,
    DocTypePermissionCache cache,
    ILogger<DocTypePermissionCleanup> logger)
    : INotificationAsyncHandler<ContentDeletedNotification>,
      INotificationAsyncHandler<ContentTypeDeletedNotification>,
      INotificationAsyncHandler<UserGroupDeletedNotification>
{
    private readonly AdvancedPermissionCache? _permissionCache;
    private readonly IEventAggregator? _eventAggregator;

    /// <summary>
    /// Creates the handler with what it needs to pass on that permissions changed. The one the container uses.
    /// </summary>
    /// <param name="repository">The doc-type permission repository.</param>
    /// <param name="cache">The doc-type cache to invalidate after cleanup.</param>
    /// <param name="logger">Logger for cleanup status messages.</param>
    /// <param name="permissionCache">The cache of resolved content permissions.</param>
    /// <param name="eventAggregator">Used to announce the pages and user groups whose rules are gone.</param>
    public DocTypePermissionCleanup(
        IDocTypePermissionRepository repository,
        DocTypePermissionCache cache,
        ILogger<DocTypePermissionCleanup> logger,
        AdvancedPermissionCache permissionCache,
        IEventAggregator eventAggregator)
        : this(repository, cache, logger)
    {
        _permissionCache = permissionCache;
        _eventAggregator = eventAggregator;
    }

    /// <summary>Cleans up doc-type entries referencing the deleted node.</summary>
    /// <param name="notification">The notification.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    public async Task HandleAsync(ContentDeletedNotification notification, CancellationToken cancellationToken)
    {
        var count = 0;
        foreach (var entity in notification.DeletedEntities)
        {
            try
            {
                await repository.DeleteAllForNodeAsync(entity.Key, cancellationToken);
                count++;
            }
            catch (Exception ex)
            {
                logger.LogWarning(
                    ex,
                    "Advanced Permissions: failed to clean up doc-type entries for deleted node {NodeKey}",
                    entity.Key);
            }
        }

        if (count > 0)
        {
            cache.InvalidateAllRoleEntries();
            cache.InvalidateAllResolved();
        }
    }

    /// <summary>
    /// Cleans up doc-type entries referencing the deleted content type, and announces the rules for one document
    /// type that were among them.
    /// </summary>
    /// <param name="notification">The notification.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    public async Task HandleAsync(ContentTypeDeletedNotification notification, CancellationToken cancellationToken)
    {
        var count = 0;
        var removedRules = new List<DocTypePermissionEntry>();
        foreach (var entity in notification.DeletedEntities)
        {
            try
            {
                var rules = _eventAggregator is null
                    ? []
                    : DocTypePermissionCache.SelectContentTypeRules(
                        await repository.GetByContentTypeAsync(entity.Key, cancellationToken));
                await repository.DeleteAllForContentTypeAsync(entity.Key, cancellationToken);
                removedRules.AddRange(rules);
                count++;
            }
            catch (Exception ex)
            {
                logger.LogWarning(
                    ex,
                    "Advanced Permissions: failed to clean up doc-type entries for deleted content type {ContentTypeKey}",
                    entity.Key);
            }
        }

        if (count > 0)
        {
            cache.InvalidateAllRoleEntries();
            cache.InvalidateAllResolved();
        }

        await AnnounceRemovedRulesAsync(removedRules, cancellationToken);
    }

    /// <summary>Cleans up doc-type entries referencing the deleted node.</summary>
    /// <param name="notification">The notification.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    public async Task HandleAsync(UserGroupDeletedNotification notification, CancellationToken cancellationToken)
    {
        var count = 0;
        foreach (var group in notification.DeletedEntities)
        {
            try
            {
                await repository.DeleteAllForRoleAsync(group.Alias, cancellationToken);
                count++;
            }
            catch (Exception ex)
            {
                logger.LogWarning(
                    ex,
                    "Advanced Permissions: failed to clean up doc-type entries for deleted user group {RoleAlias}",
                    group.Alias);
            }
        }

        if (count > 0)
        {
            cache.InvalidateAllRoleEntries();
            cache.InvalidateAllResolved();
        }
    }

    /// <summary>
    /// Forgets the resolved permissions and raises one notification per page and user group. In that order: who
    /// reads again because of the notification must not find the old answer.
    /// </summary>
    /// <param name="removedRules">The rules for one document type that were removed.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    private async Task AnnounceRemovedRulesAsync(
        IReadOnlyList<DocTypePermissionEntry> removedRules,
        CancellationToken cancellationToken)
    {
        if (removedRules.Count == 0 || _permissionCache is null || _eventAggregator is null)
        {
            return;
        }

        _permissionCache.InvalidateAllResolved();

        foreach (var target in removedRules.GroupBy(rule => (rule.NodeKey, rule.RoleAlias)))
        {
            var verbs = target
                .Select(rule => ContentTypeRuleVerbs.TryGetVerb(rule.Verb, out var verb) ? verb : rule.Verb)
                .Distinct(StringComparer.Ordinal)
                .ToList();

            await PermissionChangePublisher.PublishSafelyAsync(
                _eventAggregator,
                logger,
                new AdvancedPermissionsChangedNotification(target.Key.NodeKey, target.Key.RoleAlias, verbs),
                $"node {target.Key.NodeKey} and user group {target.Key.RoleAlias}",
                cancellationToken);
        }
    }
}
