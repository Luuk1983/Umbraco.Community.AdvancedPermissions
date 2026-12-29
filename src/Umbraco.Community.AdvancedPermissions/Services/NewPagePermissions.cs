using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Controllers;

namespace Umbraco.Community.AdvancedPermissions.Services;

/// <summary>
/// Knows whether a rule for a document type forbids publishing a page that is still being created.
/// </summary>
/// <remarks>
/// For "Save and publish" on a new page Umbraco asks for Publish on the page above, because the new one doesn't
/// exist yet. That is answered correctly, but the question doesn't mention the type of the new page. So it is asked
/// here as well.
/// </remarks>
/// <param name="permissionService">The permission service.</param>
/// <param name="entityService">Umbraco's entity service.</param>
internal sealed class NewPagePermissions(IAdvancedPermissionService permissionService, IEntityService entityService)
{
    /// <summary>Whether a rule for the document type forbids the user to publish a new page here.</summary>
    /// <param name="userKey">The user.</param>
    /// <param name="parentKey">The page above it, or <see langword="null"/> at the top of the tree.</param>
    /// <param name="contentTypeKey">The document type of the new page.</param>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <returns>
    /// <see langword="false"/> also when there is no such rule: what Umbraco decides is then enough.
    /// </returns>
    public async Task<bool> IsPublishDeniedAsync(
        Guid userKey,
        Guid? parentKey,
        Guid contentTypeKey,
        CancellationToken cancellationToken = default)
    {
        // A replaced service resolves without rules for a document type, everywhere.
        if (permissionService is not AdvancedPermissionService service)
        {
            return false;
        }

        var parentPath = parentKey is { } key ? AdvancedPermissionsControllerBase.BuildPathFromRoot(key, entityService) : [];

        return await service.ResolveForNewPageAsync(
            userKey, parentPath, contentTypeKey, AdvancedPermissionsConstants.VerbPublish, cancellationToken) is { IsAllowed: false };
    }
}
