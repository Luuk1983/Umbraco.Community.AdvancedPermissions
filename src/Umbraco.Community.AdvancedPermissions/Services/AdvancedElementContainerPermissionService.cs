using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Security;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Core.Services.AuthorizationStatus;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;

namespace Umbraco.Community.AdvancedPermissions.Services;

/// <summary>
/// Replaces Umbraco's built-in <see cref="IElementContainerPermissionService"/> with the Advanced
/// Security model for library folders (element containers).
/// </summary>
/// <remarks>
/// <para>
/// Folder permissions are stored against the canonical <c>Umb.Element.*</c> verbs alongside element
/// permissions in one table. This adapter translates incoming container verbs
/// (<c>Umb.ElementContainer.*</c>) to their canonical equivalents
/// (<see cref="AdvancedPermissionsConstants.ElementContainerVerbToCanonical"/>) before resolving, so a
/// single stored entry on a folder governs both the folder itself and the elements beneath it.
/// </para>
/// <para>
/// Element-tree start-node access is preserved exactly as for elements. Resolution is delegated to the
/// shared <see cref="IElementNodePermissionService"/>.
/// </para>
/// </remarks>
/// <param name="elementPermissionService">The element advanced permission service that resolves effective permissions.</param>
/// <param name="entityService">The Umbraco entity service used to get folder paths and start nodes.</param>
/// <param name="appCaches">The Umbraco application caches, used for start node calculations.</param>
/// <param name="userService">
/// The user service, whose path permissions decide the verbs this package does not manage, exactly as
/// Umbraco's own <see cref="IElementContainerPermissionService"/> would.
/// </param>
public sealed class AdvancedElementContainerPermissionService(
    IElementNodePermissionService elementPermissionService,
    IEntityService entityService,
    AppCaches appCaches,
    IUserService userService)
    : IElementContainerPermissionService
{
    /// <inheritdoc />
    public async Task<ElementAuthorizationStatus> AuthorizeAccessAsync(
        IUser user,
        IEnumerable<Guid> containerKeys,
        ISet<string> permissionsToCheck)
    {
        Guid[] keysArray = containerKeys.ToArray();

        if (keysArray.Length == 0)
        {
            return ElementAuthorizationStatus.NotFound;
        }

        TreeEntityPath[] entityPaths = entityService
            .GetAllPaths(UmbracoObjectTypes.ElementContainer, keysArray)
            .ToArray();

        if (entityPaths.Length == 0)
        {
            return ElementAuthorizationStatus.NotFound;
        }

        var startNodeIds = user.CalculateElementStartNodeIds(entityService, appCaches);
        foreach (TreeEntityPath entityPath in entityPaths)
        {
            if (!ContentPermissions.HasPathAccess(
                    entityPath.Path, startNodeIds, Constants.System.RecycleBinElement))
            {
                return ElementAuthorizationStatus.UnauthorizedMissingPathAccess;
            }
        }

        var idToKeyCache = new Dictionary<int, Guid>();
        foreach (TreeEntityPath entityPath in entityPaths)
        {
            IReadOnlyList<Guid> pathFromRoot =
                ElementTreePathResolver.BuildPathFromRoot(entityService, entityPath.Path, idToKeyCache);

            if (!await AreAllowedAsync(user, entityPath.Key, pathFromRoot, entityPath.Path, permissionsToCheck))
            {
                return ElementAuthorizationStatus.UnauthorizedMissingPermissionAccess;
            }
        }

        return ElementAuthorizationStatus.Success;
    }

    /// <inheritdoc />
    /// <remarks>
    /// Umbraco asks this whenever a folder is created or moved at the Library root. The root is not a real
    /// node: the user needs start-node access to it, and every requested verb, mapped to its canonical
    /// element verb, must be allowed at the package's virtual root, which holds the group defaults.
    /// </remarks>
    public async Task<ElementAuthorizationStatus> AuthorizeRootAccessAsync(IUser user, ISet<string> permissionsToCheck)
    {
        var startNodeIds = user.CalculateElementStartNodeIds(entityService, appCaches);
        if (!ContentPermissions.HasPathAccess(
                Constants.System.RootString, startNodeIds, Constants.System.RecycleBinElement))
        {
            return ElementAuthorizationStatus.UnauthorizedMissingRootAccess;
        }

        return await AreAllowedByGroupDefaultsAsync(user, Constants.System.RootString, permissionsToCheck)
            ? ElementAuthorizationStatus.Success
            : ElementAuthorizationStatus.UnauthorizedMissingPermissionAccess;
    }

    /// <summary>
    /// Recycle bin check. Umbraco asks this to delete a folder permanently (Delete), to restore one (Move) and
    /// to look up its original parent (Read).
    /// </summary>
    /// <remarks>
    /// The Library recycle bin is not a real node: the user needs start-node access to it, and, as in
    /// Umbraco's own service, every requested verb, mapped to its canonical element verb, must be allowed by
    /// the group defaults, which the package keeps at its virtual root.
    /// </remarks>
    /// <param name="user">The user to authorize.</param>
    /// <param name="permissionsToCheck">The verbs that must all be allowed.</param>
    /// <returns>The authorization status.</returns>
    public async Task<ElementAuthorizationStatus> AuthorizeBinAccessAsync(IUser user, ISet<string> permissionsToCheck)
    {
        var startNodeIds = user.CalculateElementStartNodeIds(entityService, appCaches);
        if (!ContentPermissions.HasPathAccess(
                Constants.System.RecycleBinElementString, startNodeIds, Constants.System.RecycleBinElement))
        {
            return ElementAuthorizationStatus.UnauthorizedMissingBinAccess;
        }

        return await AreAllowedByGroupDefaultsAsync(user, Constants.System.RecycleBinElementString, permissionsToCheck)
            ? ElementAuthorizationStatus.Success
            : ElementAuthorizationStatus.UnauthorizedMissingPermissionAccess;
    }

    /// <summary>
    /// Whether every verb is allowed by the user's group defaults, which the package keeps at its virtual
    /// root. The root and the recycle bin are not nodes in the tree, so their checks are decided here.
    /// </summary>
    /// <param name="user">The user to resolve for.</param>
    /// <param name="umbracoPath">
    /// The path Umbraco itself checks for this location (<c>-1</c> or <c>-22</c>), used for the verbs this
    /// package does not manage.
    /// </param>
    /// <param name="permissionsToCheck">The verbs that must all be allowed; none means allowed.</param>
    /// <returns><see langword="true"/> when every verb is allowed.</returns>
    private Task<bool> AreAllowedByGroupDefaultsAsync(IUser user, string umbracoPath, ISet<string> permissionsToCheck) =>
        permissionsToCheck.Count == 0
            ? Task.FromResult(true)
            : AreAllowedAsync(
                user,
                AdvancedPermissionsConstants.VirtualRootNodeKey,
                [AdvancedPermissionsConstants.VirtualRootNodeKey],
                umbracoPath,
                permissionsToCheck);

    /// <summary>
    /// Whether every requested folder verb is allowed for the user at one location.
    /// </summary>
    /// <remarks>
    /// <para>
    /// The verbs this package manages are the folder verbs with a canonical element verb
    /// (<see cref="AdvancedPermissionsConstants.ElementContainerVerbToCanonical"/>) and the canonical element
    /// verbs themselves (<see cref="AdvancedPermissionsConstants.ElementVerbs"/>). They are decided by the
    /// Advanced Permissions resolution, and each one must be present in its answer and allowed, so a verb the
    /// resolution did not answer for counts as denied, never as allowed.
    /// </para>
    /// <para>
    /// Any other verb is decided exactly as Umbraco's own <see cref="IElementContainerPermissionService"/>
    /// would: by the user's group permissions on the path. Those verbs used to be allowed unconditionally,
    /// because the resolution returns nothing for them and an empty answer read as "nothing denied".
    /// </para>
    /// </remarks>
    /// <param name="user">The user to authorize.</param>
    /// <param name="nodeKey">The folder key, or the virtual root for the Library root and recycle bin.</param>
    /// <param name="pathFromRoot">The node keys from the root to the folder.</param>
    /// <param name="umbracoPath">The materialised path Umbraco checks the unmanaged verbs on.</param>
    /// <param name="permissionsToCheck">The folder verbs that must all be allowed.</param>
    /// <returns><see langword="true"/> when every verb is allowed.</returns>
    private async Task<bool> AreAllowedAsync(
        IUser user,
        Guid nodeKey,
        IReadOnlyList<Guid> pathFromRoot,
        string umbracoPath,
        ISet<string> permissionsToCheck)
    {
        var managed = new HashSet<string>(StringComparer.Ordinal);
        var unmanaged = new List<string>();
        foreach (var verb in permissionsToCheck)
        {
            if (AdvancedPermissionsConstants.ElementContainerVerbToCanonical.TryGetValue(verb, out var canonical))
            {
                managed.Add(canonical);
            }
            else if (AdvancedPermissionsConstants.ElementVerbs.Contains(verb, StringComparer.Ordinal))
            {
                managed.Add(verb);
            }
            else
            {
                unmanaged.Add(verb);
            }
        }

        if (managed.Count > 0)
        {
            var resolved = await elementPermissionService.ResolveAllAsync(user.Key, nodeKey, pathFromRoot, managed);
            if (!managed.All(verb => resolved.TryGetValue(verb, out var permission) && permission.IsAllowed))
            {
                return false;
            }
        }

        if (unmanaged.Count > 0)
        {
            var granted = userService.GetPermissionsForPath(user, umbracoPath).GetAllPermissions();
            if (!unmanaged.All(granted.Contains))
            {
                return false;
            }
        }

        return true;
    }
}
