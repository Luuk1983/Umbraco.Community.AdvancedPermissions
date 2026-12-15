namespace Umbraco.Community.AdvancedPermissions.Security;

/// <summary>
/// Decides what the current backoffice user may change or see in the package's management screens.
/// </summary>
/// <remarks>
/// <para>
/// Users-section access lets someone into the management screens, but on its own it is not enough to change
/// a user group's permissions. These rules mirror the ones Umbraco applies to its own user groups
/// (<c>UserGroupPermissionService</c> and <c>UserPermissionService</c>):
/// </para>
/// <list type="bullet">
/// <item>An administrator may change every group, including <c>$everyone</c>.</item>
/// <item>A non-admin may only change groups they belong to, and never <c>$everyone</c>, which applies to
/// administrators too.</item>
/// <item>Entries on real nodes may only be changed within the user's own start nodes: content start nodes
/// for documents, Library start nodes for Library folders and elements.</item>
/// <item>A non-admin may not look at an admin user's access.</item>
/// <item>Node names are only shown within the user's start-node branch, as in Umbraco's own content and
/// Library trees.</item>
/// </list>
/// <para>
/// Every member answers for the user of the current request and returns <see langword="false"/> when there is
/// none.
/// </para>
/// </remarks>
public interface IPermissionManagementAuthorizer
{
    /// <summary>
    /// Whether the current user may change the permission entries of a user group.
    /// </summary>
    /// <param name="roleAlias">The user group alias, or <c>$everyone</c>.</param>
    /// <returns><see langword="true"/> when the user may change the group's entries.</returns>
    bool CanManageRole(string roleAlias);

    /// <summary>
    /// Whether the current user may change permission entries stored on a content node.
    /// </summary>
    /// <param name="nodeKey">
    /// The document key. The virtual root, which holds group defaults, is allowed: Umbraco lets a member change
    /// their group's defaults whatever their start node.
    /// </param>
    /// <returns><see langword="true"/> when the node lies within the user's content start nodes.</returns>
    bool CanManageNode(Guid nodeKey);

    /// <summary>
    /// Whether the current user may change permission entries stored on a Library folder or element.
    /// </summary>
    /// <param name="nodeKey">
    /// The Library folder or element key. The virtual root, which holds group defaults, is allowed.
    /// </param>
    /// <returns><see langword="true"/> when the node lies within the user's Library start nodes.</returns>
    bool CanManageLibraryNode(Guid nodeKey);

    /// <summary>
    /// Whether a content node may be shown to the current user: it lies within their content start nodes or
    /// is an ancestor of one.
    /// </summary>
    /// <param name="path">The node's materialised path, e.g. <c>-1,1050,1063</c>.</param>
    /// <returns><see langword="true"/> when the node is in the user's content start-node branch.</returns>
    bool CanSeeNode(string path);

    /// <summary>
    /// Whether a Library folder or element may be shown to the current user: it lies within their Library
    /// start nodes or is an ancestor of one.
    /// </summary>
    /// <param name="path">The node's materialised path in the Library tree, e.g. <c>-1,3000,3001</c>.</param>
    /// <returns><see langword="true"/> when the node is in the user's Library start-node branch.</returns>
    bool CanSeeLibraryNode(string path);

    /// <summary>
    /// Whether the current user may look at another user's access.
    /// </summary>
    /// <param name="userKey">The key of the user to look at.</param>
    /// <returns>
    /// <see langword="true"/> when the current user is an administrator or the other user is not one.
    /// </returns>
    Task<bool> CanViewUserAsync(Guid userKey);
}
