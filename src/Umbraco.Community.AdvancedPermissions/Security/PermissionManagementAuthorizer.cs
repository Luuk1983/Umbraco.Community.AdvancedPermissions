using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Security;
using Umbraco.Cms.Core.Services;
using Umbraco.Extensions;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Services;

namespace Umbraco.Community.AdvancedPermissions.Security;

/// <summary>
/// The default <see cref="IPermissionManagementAuthorizer"/>, applying Umbraco's own delegation rules for
/// user groups to the package's management endpoints.
/// </summary>
/// <param name="backOfficeSecurityAccessor">Supplies the current backoffice user.</param>
/// <param name="entityService">Resolves node paths and start-node paths.</param>
/// <param name="appCaches">Used by Umbraco's start-node calculation.</param>
/// <param name="userService">Looks up the user being viewed.</param>
public sealed class PermissionManagementAuthorizer(
    IBackOfficeSecurityAccessor backOfficeSecurityAccessor,
    IEntityService entityService,
    AppCaches appCaches,
    IUserService userService)
    : IPermissionManagementAuthorizer
{
    /// <inheritdoc />
    public bool CanManageRole(string roleAlias)
    {
        var user = CurrentUser;
        if (user is null)
        {
            return false;
        }

        if (user.IsAdmin())
        {
            return true;
        }

        // $everyone applies to every user, administrators included: only an administrator may change it.
        // Any other group: only its members, matched exactly, as the permission store matches aliases.
        return !string.Equals(roleAlias, AdvancedPermissionsConstants.EveryoneRoleAlias, StringComparison.Ordinal)
               && user.Groups.Any(group => string.Equals(group.Alias, roleAlias, StringComparison.Ordinal));
    }

    /// <inheritdoc />
    public bool CanManageNode(Guid nodeKey)
    {
        var user = CurrentUser;
        if (user is null)
        {
            return false;
        }

        if (nodeKey == AdvancedPermissionsConstants.VirtualRootNodeKey)
        {
            return true;
        }

        var path = entityService.GetAllPaths(UmbracoObjectTypes.Document, nodeKey).FirstOrDefault()?.Path;
        return path is not null
               && ContentPermissions.HasPathAccess(
                   path,
                   user.CalculateContentStartNodeIds(entityService, appCaches),
                   Constants.System.RecycleBinContent);
    }

    /// <inheritdoc />
    public bool CanManageLibraryNode(Guid nodeKey)
    {
        var user = CurrentUser;
        if (user is null)
        {
            return false;
        }

        if (nodeKey == AdvancedPermissionsConstants.VirtualRootNodeKey)
        {
            return true;
        }

        var path = ElementTreePathResolver.GetPath(entityService, nodeKey);
        return path is not null
               && ContentPermissions.HasPathAccess(
                   path,
                   user.CalculateElementStartNodeIds(entityService, appCaches),
                   Constants.System.RecycleBinElement);
    }

    /// <inheritdoc />
    public bool CanSeeNode(string path)
    {
        var user = CurrentUser;
        return user is not null
               && ContentPermissions.IsInBranchOfStartNode(
                   path,
                   user.CalculateContentStartNodeIds(entityService, appCaches),
                   user.GetContentStartNodePaths(entityService, appCaches),
                   out _);
    }

    /// <inheritdoc />
    public bool CanSeeLibraryNode(string path)
    {
        var user = CurrentUser;
        return user is not null
               && ContentPermissions.IsInBranchOfStartNode(
                   path,
                   user.CalculateElementStartNodeIds(entityService, appCaches),
                   user.GetElementStartNodePaths(entityService, appCaches),
                   out _);
    }

    /// <inheritdoc />
    public async Task<bool> CanViewUserAsync(Guid userKey)
    {
        var user = CurrentUser;
        if (user is null)
        {
            return false;
        }

        if (user.IsAdmin())
        {
            return true;
        }

        // Umbraco's UserPermissionService: a non-admin may not access an admin user. An unknown user reveals
        // nothing, so the endpoint may answer it as it always has.
        var target = await userService.GetAsync(userKey);
        return target is null || !target.IsAdmin();
    }

    /// <summary>Gets the backoffice user of the current request, if any.</summary>
    private IUser? CurrentUser => backOfficeSecurityAccessor.BackOfficeSecurity?.CurrentUser;
}
