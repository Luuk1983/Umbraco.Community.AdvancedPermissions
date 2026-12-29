using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Umbraco.Cms.Core.Events;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Notifications;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Data.Context;
using Umbraco.Community.AdvancedPermissions.Data.Entities;

namespace Umbraco.Community.AdvancedPermissions.Notifications;

/// <summary>
/// When a user group is created, seeds root-level permission entries from the group's native Umbraco permissions.
/// </summary>
/// <remarks>
/// This ensures that user groups created after the initial data import also receive a
/// sensible starting set of permissions, consistent with what the admin set in the native UI.
/// If the admin creates a group without any native permissions, no entries are seeded and
/// the group defaults to Deny all — permissions must be configured via the Security Editor.
/// <para>
/// A group that is saved again is left alone, also without any entries: "Not set" for every permission is a choice
/// too, and renaming a group must not give it permissions.
/// </para>
/// </remarks>
/// <param name="dbContextFactory">Factory for creating short-lived database contexts.</param>
/// <param name="logger">Logger for seeding status messages.</param>
public sealed class UserGroupPermissionSeeder(
    IDbContextFactory<AdvancedPermissionsDbContext> dbContextFactory,
    ILogger<UserGroupPermissionSeeder> logger)
    : INotificationAsyncHandler<UserGroupSavedNotification>
{
    /// <inheritdoc />
    public async Task HandleAsync(
        UserGroupSavedNotification notification,
        CancellationToken cancellationToken)
    {
        // Only the save that inserts a group sets its id.
        foreach (var group in notification.SavedEntities.Where(group => group.WasPropertyDirty(nameof(IEntity.Id))))
        {
            try
            {
                await using var db = await dbContextFactory.CreateDbContextAsync(cancellationToken);

                // Entries can be left from a deleted group with the same alias — don't overwrite
                var hasEntries = await db.Permissions
                    .AnyAsync(p => p.RoleAlias == group.Alias, cancellationToken);

                if (hasEntries)
                {
                    continue;
                }

                // New group — seed virtual-root entries from native group permissions.
                // Only seed verbs this package manages (AllVerbs): an Umbraco user group's default
                // permissions also include verbs outside our model (e.g. Umbraco 18's
                // Umb.Document.PropertyValue.* and Umb.Element.*), which we neither resolve nor display.
                // Storing one would later be re-sent by the editor and rejected by the save endpoint.
                var entriesToAdd = group.Permissions
                    .Where(verb => AdvancedPermissionsConstants.AllVerbs.Contains(verb, StringComparer.Ordinal))
                    .Select(verb => new AdvancedPermissionEntity
                    {
                        Id = Guid.NewGuid(),
                        NodeKey = AdvancedPermissionsConstants.VirtualRootNodeKey,
                        RoleAlias = group.Alias,
                        Verb = verb,
                        State = PermissionState.Allow,
                        Scope = PermissionScope.ThisNodeAndDescendants,
                    })
                    .ToList();

                if (entriesToAdd.Count == 0)
                {
                    logger.LogDebug(
                        "Advanced Permissions: New group '{Group}' has no native permissions — starting with Deny all",
                        group.Alias);
                    continue;
                }

                await db.Permissions.AddRangeAsync(entriesToAdd, cancellationToken);
                await db.SaveChangesAsync(cancellationToken);

                logger.LogInformation(
                    "Advanced Permissions: Seeded {Count} root permission entries for new group '{Group}'",
                    entriesToAdd.Count,
                    group.Alias);
            }
            catch (Exception ex)
            {
                logger.LogWarning(
                    ex,
                    "Advanced Permissions: Failed to seed permissions for group '{Group}'. " +
                    "Configure permissions manually via the Security Editor.",
                    group.Alias);
            }
        }
    }
}
