using Microsoft.Extensions.Logging;
using Umbraco.Cms.Core.Events;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Exceptions;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Data.Repositories;
using Umbraco.Community.AdvancedPermissions.Notifications;

namespace Umbraco.Community.AdvancedPermissions.Services;

/// <summary>
/// Saves the rules of the Content Permissions Editor: general rules and rules for one document type, in one go.
/// </summary>
/// <remarks>
/// A save without rules for a document type takes the way it always took, through
/// <see cref="IAdvancedPermissionService"/>. On a site that replaced that service or its store, that is also how the
/// general rules of any other save are saved. They come first then, in a transaction of their own.
/// </remarks>
/// <param name="permissionService">The service general rules are saved through.</param>
/// <param name="permissionRepository">The store of the general rules, only to know whether it is the package's own.</param>
/// <param name="repository">Saves both kinds in one transaction.</param>
/// <param name="permissionCache">The cache of the general rules and the resolved permissions.</param>
/// <param name="docTypeCache">The cache of the document type table.</param>
/// <param name="eventAggregator">Used to announce what changed.</param>
/// <param name="logger">Used to record a notification handler's failure without letting it propagate.</param>
public sealed class PermissionRuleService(
    IAdvancedPermissionService permissionService,
    IAdvancedPermissionRepository permissionRepository,
    IPermissionRuleRepository repository,
    AdvancedPermissionCache permissionCache,
    DocTypePermissionCache docTypeCache,
    IEventAggregator eventAggregator,
    ILogger<PermissionRuleService> logger)
{
    /// <summary>
    /// Replaces the given rules, all or nothing, and announces each of them.
    /// </summary>
    /// <param name="changes">The rules to replace.</param>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <returns>A task that completes once everything is stored and announced.</returns>
    /// <exception cref="PermissionRuleConcurrencyException">
    /// At least one rule changed since the caller read it. Nothing was written, and nothing is announced.
    /// </exception>
    public async Task SaveManyAsync(IReadOnlyList<PermissionRuleChange> changes, CancellationToken cancellationToken = default)
    {
        if (changes.Count == 0)
        {
            return;
        }

        var general = changes.Where(change => change.ContentTypeKey is null).ToList();
        if (general.Count == changes.Count)
        {
            await SaveGeneralRulesAsync(changes, cancellationToken);
            return;
        }

        // The save of both kinds writes to the package's table, where a replaced store would never find them.
        if (general.Count > 0 && (permissionService is not AdvancedPermissionService || permissionRepository is not AdvancedPermissionRepository))
        {
            await SaveGeneralRulesAsync(general, cancellationToken);
            changes = [.. changes.Where(change => change.ContentTypeKey is not null)];
        }

        await repository.SaveManyAsync(changes, cancellationToken);

        ClearCaches(changes);

        // Strictly after the caches: who reads again because of a notification would otherwise find the old
        // answer, and isn't told a second time.
        foreach (var change in changes)
        {
            await AnnounceAsync(change, cancellationToken);
        }
    }

    /// <summary>Saves general rules the way they were always saved.</summary>
    /// <param name="changes">The rules, none of them for a document type.</param>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    private async Task SaveGeneralRulesAsync(IReadOnlyList<PermissionRuleChange> changes, CancellationToken cancellationToken)
    {
        try
        {
            await permissionService.SaveManyAsync(
                [.. changes.Select(change => (change.NodeKey, change.RoleAlias, change.Entries, change.ExpectedStamp))],
                cancellationToken);
        }
        catch (PermissionConcurrencyException exception)
        {
            throw new PermissionRuleConcurrencyException(
            [
                .. exception.Conflicts.Select(conflict => new PermissionRuleConflict(
                    conflict.NodeKey, conflict.RoleAlias, null, conflict.CurrentEntries, conflict.CurrentStamp)),
            ]);
        }
    }

    /// <summary>Forgets everything the changes make outdated.</summary>
    /// <param name="changes">The rules that were replaced.</param>
    private void ClearCaches(IReadOnlyList<PermissionRuleChange> changes)
    {
        foreach (var roleAlias in changes.Select(change => change.RoleAlias).Distinct(StringComparer.Ordinal))
        {
            permissionCache.InvalidateRoleEntries(roleAlias);
            docTypeCache.InvalidateRoleEntries(roleAlias);
        }

        permissionCache.InvalidateAllResolved();
        docTypeCache.InvalidateAllResolved();
    }

    /// <summary>
    /// Announces one rule. Permissions changed whatever its kind, which is what open editors and viewers listen
    /// to. A rule for a document type also changed the document type table, which has its own notification.
    /// </summary>
    /// <param name="change">The rule that was replaced.</param>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    private async Task AnnounceAsync(PermissionRuleChange change, CancellationToken cancellationToken)
    {
        IReadOnlyList<string> verbs = [.. change.Entries.Select(entry => entry.Verb).Distinct(StringComparer.Ordinal)];

        if (change.ContentTypeKey is { } contentTypeKey)
        {
            await PermissionChangePublisher.PublishSafelyAsync(
                eventAggregator,
                logger,
                new DocTypePermissionsChangedNotification(
                    change.NodeKey, change.RoleAlias, contentTypeKey, DocTypePermissionFamily.Document)
                {
                    Verbs = [.. verbs.Select(verb => ContentTypeRuleVerbs.TryGetStoredVerb(verb, out var stored) ? stored : verb)],
                },
                $"node {change.NodeKey}, user group {change.RoleAlias} and content type {contentTypeKey}",
                cancellationToken);
        }

        await PermissionChangePublisher.PublishSafelyAsync(
            eventAggregator,
            logger,
            new AdvancedPermissionsChangedNotification(change.NodeKey, change.RoleAlias, verbs),
            $"node {change.NodeKey} and user group {change.RoleAlias}",
            cancellationToken);
    }
}
