using NSubstitute;
using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Security;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Security;
using UmbracoConstants = Umbraco.Cms.Core.Constants;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests <see cref="PermissionManagementAuthorizer"/>: who may change which permissions, and who may see
/// which nodes and users in the package's management screens.
/// </summary>
/// <remarks>
/// The rules mirror Umbraco's own delegation rules for user groups
/// (<c>UserGroupPermissionService</c> and <c>UserPermissionService</c>): Users-section access alone is not
/// enough to change a group. A non-admin may only change groups they belong to, only within their own start
/// nodes, and may not look at admin users. Without these rules any Users-section user could grant their own
/// group everything or lock the administrators out.
/// </remarks>
public sealed class PermissionManagementAuthorizerTests
{
    private const int StartNodeId = 1000;
    private const int InsideNodeId = 1001;
    private const int OutsideNodeId = 2000;

    private static readonly Guid InsideNodeKey = Guid.Parse("10010000-0000-0000-0000-000000000000");
    private static readonly Guid OutsideNodeKey = Guid.Parse("20000000-0000-0000-0000-000000000000");
    private static readonly Guid StartNodeKey = Guid.Parse("10000000-0000-0000-0000-000000000000");

    private const int LibraryStartFolderId = 3000;
    private const int InsideLibraryElementId = 3001;
    private const int OutsideLibraryFolderId = 4000;

    private static readonly Guid LibraryStartFolderKey = Guid.Parse("30000000-0000-0000-0000-000000000000");
    private static readonly Guid InsideLibraryElementKey = Guid.Parse("30010000-0000-0000-0000-000000000000");
    private static readonly Guid OutsideLibraryFolderKey = Guid.Parse("40000000-0000-0000-0000-000000000000");

    private readonly IEntityService _entityService = Substitute.For<IEntityService>();
    private readonly IUserService _userService = Substitute.For<IUserService>();
    private readonly IBackOfficeSecurity _security = Substitute.For<IBackOfficeSecurity>();
    private readonly PermissionManagementAuthorizer _sut;

    /// <summary>
    /// Initializes a new instance of the <see cref="PermissionManagementAuthorizerTests"/> class with a
    /// content tree of <c>-1 → 1000 → 1001</c> and a separate branch <c>-1 → 2000</c>.
    /// </summary>
    public PermissionManagementAuthorizerTests()
    {
        var accessor = Substitute.For<IBackOfficeSecurityAccessor>();
        accessor.BackOfficeSecurity.Returns(_security);

        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns(call =>
            {
                var keys = (Guid[])call[1];
                var paths = new List<TreeEntityPath>();
                if (keys.Contains(InsideNodeKey))
                {
                    paths.Add(new TreeEntityPath { Id = InsideNodeId, Key = InsideNodeKey, Path = "-1,1000,1001" });
                }

                if (keys.Contains(OutsideNodeKey))
                {
                    paths.Add(new TreeEntityPath { Id = OutsideNodeId, Key = OutsideNodeKey, Path = "-1,2000" });
                }

                if (keys.Contains(StartNodeKey))
                {
                    paths.Add(new TreeEntityPath { Id = StartNodeId, Key = StartNodeKey, Path = "-1,1000" });
                }

                return paths;
            });
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<int[]>())
            .Returns(call => ((int[])call[1]).Contains(StartNodeId)
                ? [new TreeEntityPath { Id = StartNodeId, Key = StartNodeKey, Path = "-1,1000" }]
                : []);

        // Library tree: folder -1 → 3000 holding element 3001, and a separate folder -1 → 4000.
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Element, Arg.Any<Guid[]>())
            .Returns(call => ((Guid[])call[1]).Contains(InsideLibraryElementKey)
                ? [new TreeEntityPath { Id = InsideLibraryElementId, Key = InsideLibraryElementKey, Path = "-1,3000,3001" }]
                : []);
        _entityService
            .GetAllPaths(UmbracoObjectTypes.ElementContainer, Arg.Any<Guid[]>())
            .Returns(call =>
            {
                var keys = (Guid[])call[1];
                var paths = new List<TreeEntityPath>();
                if (keys.Contains(OutsideLibraryFolderKey))
                {
                    paths.Add(new TreeEntityPath { Id = OutsideLibraryFolderId, Key = OutsideLibraryFolderKey, Path = "-1,4000" });
                }

                if (keys.Contains(LibraryStartFolderKey))
                {
                    paths.Add(new TreeEntityPath { Id = LibraryStartFolderId, Key = LibraryStartFolderKey, Path = "-1,3000" });
                }

                return paths;
            });
        _entityService
            .GetAllPaths(UmbracoObjectTypes.ElementContainer, Arg.Any<int[]>())
            .Returns(call => ((int[])call[1]).Contains(LibraryStartFolderId)
                ? [new TreeEntityPath { Id = LibraryStartFolderId, Key = LibraryStartFolderKey, Path = "-1,3000" }]
                : []);

        _sut = new PermissionManagementAuthorizer(accessor, _entityService, AppCaches.Disabled, _userService);
    }

    // ─── CanManageRole ────────────────────────────────────────────────────────

    /// <summary>Without a backoffice user nothing may be changed.</summary>
    [Fact]
    public void CanManageRole_WithoutCurrentUser_IsFalse()
    {
        _security.CurrentUser.Returns((IUser?)null);

        Assert.False(_sut.CanManageRole("editor"));
    }

    /// <summary>An administrator may change every group, including <c>$everyone</c>.</summary>
    /// <param name="roleAlias">The group alias.</param>
    [Theory]
    [InlineData("editor")]
    [InlineData("writer")]
    [InlineData(UmbracoConstants.Security.AdminGroupAlias)]
    [InlineData(AdvancedPermissionsConstants.EveryoneRoleAlias)]
    public void CanManageRole_Admin_IsTrueForEveryGroup(string roleAlias)
    {
        SignIn(UmbracoConstants.Security.AdminGroupAlias);

        Assert.True(_sut.CanManageRole(roleAlias));
    }

    /// <summary>A non-admin may change a group they belong to, as Umbraco allows.</summary>
    [Fact]
    public void CanManageRole_NonAdmin_OwnGroup_IsTrue()
    {
        SignIn("userManagers");

        Assert.True(_sut.CanManageRole("userManagers"));
    }

    /// <summary>
    /// A non-admin may not change a group they do not belong to — above all the administrators' group.
    /// </summary>
    /// <param name="roleAlias">The group alias.</param>
    [Theory]
    [InlineData("editor")]
    [InlineData(UmbracoConstants.Security.AdminGroupAlias)]
    public void CanManageRole_NonAdmin_OtherGroup_IsFalse(string roleAlias)
    {
        SignIn("userManagers");

        Assert.False(_sut.CanManageRole(roleAlias));
    }

    /// <summary>
    /// <c>$everyone</c> applies to every user, administrators included, so only an administrator may change it.
    /// </summary>
    [Fact]
    public void CanManageRole_NonAdmin_Everyone_IsFalse()
    {
        SignIn("userManagers");

        Assert.False(_sut.CanManageRole(AdvancedPermissionsConstants.EveryoneRoleAlias));
    }

    /// <summary>
    /// Membership is matched exactly. A differently cased alias is a different group in the permission store,
    /// so it must not ride on the user's membership.
    /// </summary>
    [Fact]
    public void CanManageRole_NonAdmin_DifferentlyCasedAlias_IsFalse()
    {
        SignIn("userManagers");

        Assert.False(_sut.CanManageRole("USERMANAGERS"));
    }

    // ─── CanManageNode ────────────────────────────────────────────────────────

    /// <summary>
    /// The virtual root holds a group's defaults. Umbraco lets a member change their group's defaults whatever
    /// their start node, so the virtual root is open to anyone who may change the group.
    /// </summary>
    [Fact]
    public void CanManageNode_VirtualRoot_IsTrue()
    {
        SignIn("userManagers", StartNodeId);

        Assert.True(_sut.CanManageNode(AdvancedPermissionsConstants.VirtualRootNodeKey));
    }

    /// <summary>A node inside the user's start node may be changed.</summary>
    [Fact]
    public void CanManageNode_InsideStartNode_IsTrue()
    {
        SignIn("userManagers", StartNodeId);

        Assert.True(_sut.CanManageNode(InsideNodeKey));
    }

    /// <summary>A node outside the user's start nodes may not be changed.</summary>
    [Fact]
    public void CanManageNode_OutsideStartNode_IsFalse()
    {
        SignIn("userManagers", StartNodeId);

        Assert.False(_sut.CanManageNode(OutsideNodeKey));
    }

    /// <summary>A node that does not exist has nothing to protect and nothing to grant: refuse it.</summary>
    [Fact]
    public void CanManageNode_UnknownNode_IsFalse()
    {
        SignIn("userManagers", UmbracoConstants.System.Root);

        Assert.False(_sut.CanManageNode(Guid.NewGuid()));
    }

    /// <summary>Without a backoffice user no node may be changed.</summary>
    [Fact]
    public void CanManageNode_WithoutCurrentUser_IsFalse()
    {
        _security.CurrentUser.Returns((IUser?)null);

        Assert.False(_sut.CanManageNode(AdvancedPermissionsConstants.VirtualRootNodeKey));
    }

    // ─── CanSeeNode ───────────────────────────────────────────────────────────

    /// <summary>
    /// The management tree shows a node when it lies in the user's start-node branch: the start node, what is
    /// below it, and the ancestors that lead to it — the same nodes Umbraco's own content tree shows.
    /// </summary>
    /// <param name="path">The node's path.</param>
    /// <param name="expected">Whether the node may be shown.</param>
    [Theory]
    [InlineData("-1,1000", true)]
    [InlineData("-1,1000,1001", true)]
    [InlineData("-1,2000", false)]
    public void CanSeeNode_FollowsTheStartNodeBranch(string path, bool expected)
    {
        SignIn("userManagers", StartNodeId);

        Assert.Equal(expected, _sut.CanSeeNode(path));
    }

    /// <summary>An ancestor of the start node is shown so the user can navigate down to it.</summary>
    [Fact]
    public void CanSeeNode_AncestorOfStartNode_IsTrue()
    {
        SignIn("userManagers", InsideNodeId);
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<int[]>())
            .Returns([new TreeEntityPath { Id = InsideNodeId, Key = InsideNodeKey, Path = "-1,1000,1001" }]);

        Assert.True(_sut.CanSeeNode("-1,1000"));
    }

    // ─── CanManageLibraryNode ─────────────────────────────────────────────────

    /// <summary>
    /// The virtual root holds a group's Library defaults; like the content defaults, they are open to anyone
    /// who may change the group, whatever their Library start node.
    /// </summary>
    [Fact]
    public void CanManageLibraryNode_VirtualRoot_IsTrue()
    {
        SignIn("userManagers", startElementId: LibraryStartFolderId);

        Assert.True(_sut.CanManageLibraryNode(AdvancedPermissionsConstants.VirtualRootNodeKey));
    }

    /// <summary>An element inside the user's Library start folder may be changed.</summary>
    [Fact]
    public void CanManageLibraryNode_InsideStartFolder_IsTrue()
    {
        SignIn("userManagers", startElementId: LibraryStartFolderId);

        Assert.True(_sut.CanManageLibraryNode(InsideLibraryElementKey));
    }

    /// <summary>A folder outside the user's Library start nodes may not be changed.</summary>
    [Fact]
    public void CanManageLibraryNode_OutsideStartFolder_IsFalse()
    {
        SignIn("userManagers", startElementId: LibraryStartFolderId);

        Assert.False(_sut.CanManageLibraryNode(OutsideLibraryFolderKey));
    }

    /// <summary>
    /// Library start nodes decide Library nodes, not content start nodes: a user whose content start node is
    /// the root but whose Library start node is a folder may not change a Library folder elsewhere.
    /// </summary>
    [Fact]
    public void CanManageLibraryNode_UsesLibraryStartNodes_NotContentStartNodes()
    {
        SignIn("userManagers", UmbracoConstants.System.Root, startElementId: LibraryStartFolderId);

        Assert.False(_sut.CanManageLibraryNode(OutsideLibraryFolderKey));
    }

    /// <summary>A Library node that does not exist is refused.</summary>
    [Fact]
    public void CanManageLibraryNode_UnknownNode_IsFalse()
    {
        SignIn("userManagers");

        Assert.False(_sut.CanManageLibraryNode(Guid.NewGuid()));
    }

    /// <summary>Without a backoffice user no Library node may be changed.</summary>
    [Fact]
    public void CanManageLibraryNode_WithoutCurrentUser_IsFalse()
    {
        _security.CurrentUser.Returns((IUser?)null);

        Assert.False(_sut.CanManageLibraryNode(AdvancedPermissionsConstants.VirtualRootNodeKey));
    }

    // ─── CanSeeLibraryNode ────────────────────────────────────────────────────

    /// <summary>
    /// The Library management tree shows a node when it lies in the user's Library start-node branch, as
    /// Umbraco's own Library tree does.
    /// </summary>
    /// <param name="path">The node's path.</param>
    /// <param name="expected">Whether the node may be shown.</param>
    [Theory]
    [InlineData("-1,3000", true)]
    [InlineData("-1,3000,3001", true)]
    [InlineData("-1,4000", false)]
    public void CanSeeLibraryNode_FollowsTheLibraryStartNodeBranch(string path, bool expected)
    {
        SignIn("userManagers", startElementId: LibraryStartFolderId);

        Assert.Equal(expected, _sut.CanSeeLibraryNode(path));
    }

    /// <summary>Without a backoffice user no Library node is shown.</summary>
    [Fact]
    public void CanSeeLibraryNode_WithoutCurrentUser_IsFalse()
    {
        _security.CurrentUser.Returns((IUser?)null);

        Assert.False(_sut.CanSeeLibraryNode("-1,3000"));
    }

    // ─── CanViewUserAsync ─────────────────────────────────────────────────────

    /// <summary>
    /// Umbraco does not let a non-admin look at an admin user, so neither may the Access Viewer.
    /// </summary>
    [Fact]
    public async Task CanViewUserAsync_NonAdmin_AdminTarget_IsFalse()
    {
        SignIn("userManagers");
        var target = StubUser(UmbracoConstants.Security.AdminGroupAlias);
        _userService.GetAsync(target.Key).Returns(target);

        Assert.False(await _sut.CanViewUserAsync(target.Key));
    }

    /// <summary>A non-admin may look at a user who is not an admin.</summary>
    [Fact]
    public async Task CanViewUserAsync_NonAdmin_NonAdminTarget_IsTrue()
    {
        SignIn("userManagers");
        var target = StubUser("editor");
        _userService.GetAsync(target.Key).Returns(target);

        Assert.True(await _sut.CanViewUserAsync(target.Key));
    }

    /// <summary>An administrator may look at any user.</summary>
    [Fact]
    public async Task CanViewUserAsync_Admin_AdminTarget_IsTrue()
    {
        SignIn(UmbracoConstants.Security.AdminGroupAlias);
        var target = StubUser(UmbracoConstants.Security.AdminGroupAlias);
        _userService.GetAsync(target.Key).Returns(target);

        Assert.True(await _sut.CanViewUserAsync(target.Key));
    }

    /// <summary>Without a backoffice user no user may be looked at.</summary>
    [Fact]
    public async Task CanViewUserAsync_WithoutCurrentUser_IsFalse()
    {
        _security.CurrentUser.Returns((IUser?)null);

        Assert.False(await _sut.CanViewUserAsync(Guid.NewGuid()));
    }

    // ─── Helpers ──────────────────────────────────────────────────────────────

    /// <summary>
    /// Signs in a user who belongs to one group with the given content and Library start nodes.
    /// </summary>
    /// <param name="groupAlias">The alias of the user's only group.</param>
    /// <param name="startContentId">The group's content start node; <c>-1</c> is the content root.</param>
    /// <param name="startElementId">The group's Library start node; <c>-1</c> is the Library root.</param>
    private void SignIn(
        string groupAlias,
        int startContentId = UmbracoConstants.System.Root,
        int startElementId = UmbracoConstants.System.Root)
    {
        var user = StubUser(groupAlias, startContentId, startElementId);
        _security.CurrentUser.Returns(user);
    }

    /// <summary>
    /// Creates a user who belongs to one group with the given content and Library start nodes.
    /// </summary>
    /// <param name="groupAlias">The alias of the user's only group.</param>
    /// <param name="startContentId">The group's content start node; <c>-1</c> is the content root.</param>
    /// <param name="startElementId">The group's Library start node; <c>-1</c> is the Library root.</param>
    /// <returns>The substitute user.</returns>
    private static IUser StubUser(
        string groupAlias,
        int startContentId = UmbracoConstants.System.Root,
        int startElementId = UmbracoConstants.System.Root)
    {
        var group = Substitute.For<IReadOnlyUserGroup>();
        group.Alias.Returns(groupAlias);
        group.StartContentId.Returns(startContentId);
        group.StartElementId.Returns(startElementId);
        var user = Substitute.For<IUser>();
        var key = Guid.NewGuid();
        user.Key.Returns(key);
        user.Id.Returns(Math.Abs(key.GetHashCode()));
        user.Groups.Returns([group]);
        user.StartContentIds.Returns([]);
        user.StartElementIds.Returns([]);
        return user;
    }
}
