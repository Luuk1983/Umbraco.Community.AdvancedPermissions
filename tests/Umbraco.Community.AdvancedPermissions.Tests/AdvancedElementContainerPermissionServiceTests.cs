using NSubstitute;
using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Core.Services.AuthorizationStatus;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Services;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests the root and recycle bin checks of <see cref="AdvancedElementContainerPermissionService"/>, which Umbraco asks when a
/// Library folder is created or moved at the Library root, or deleted from or restored out of the recycle bin.
/// </summary>
public sealed class AdvancedElementContainerPermissionServiceTests
{
    private readonly IElementNodePermissionService _elementPermissionService = Substitute.For<IElementNodePermissionService>();
    private readonly IEntityService _entityService = Substitute.For<IEntityService>();

    /// <summary>
    /// The user service substitute that supplies Umbraco's own permissions, which decide the verbs the
    /// package does not manage.
    /// </summary>
    private readonly IUserService _userService = Substitute.For<IUserService>();
    private readonly AdvancedElementContainerPermissionService _sut;

    /// <summary>
    /// Initializes a new instance of the <see cref="AdvancedElementContainerPermissionServiceTests"/> class.
    /// </summary>
    public AdvancedElementContainerPermissionServiceTests()
    {
        _sut = new AdvancedElementContainerPermissionService(
            _elementPermissionService,
            _entityService,
            AppCaches.Disabled,
            _userService);
    }

    /// <summary>
    /// Folder verbs are stored as their canonical element verbs, so the root check maps
    /// <c>Umb.ElementContainer.Create</c> to <c>Umb.Element.Create</c> and resolves it at the package's
    /// virtual root.
    /// </summary>
    /// <param name="isAllowed">Whether the resolver allows the canonical verb at the virtual root.</param>
    /// <param name="expected">The status the root check must return.</param>
    [Theory]
    [InlineData(true, ElementAuthorizationStatus.Success)]
    [InlineData(false, ElementAuthorizationStatus.UnauthorizedMissingPermissionAccess)]
    public async Task AuthorizeRootAccessAsync_ResolvesTheCanonicalVerbsAtTheVirtualRoot(bool isAllowed, ElementAuthorizationStatus expected)
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithElementStartNode(userKey, Constants.System.Root);
        _elementPermissionService
            .ResolveAllAsync(
                userKey,
                AdvancedPermissionsConstants.VirtualRootNodeKey,
                Arg.Is<IReadOnlyList<Guid>>(path => path.SequenceEqual(new[] { AdvancedPermissionsConstants.VirtualRootNodeKey })),
                Arg.Is<IEnumerable<string>?>(verbs => verbs != null && verbs.SequenceEqual(new[] { AdvancedPermissionsConstants.VerbElementCreate })),
                Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>
            {
                [AdvancedPermissionsConstants.VerbElementCreate] = new(AdvancedPermissionsConstants.VerbElementCreate, isAllowed, IsExplicit: false, Reasoning: []),
            });

        var result = await _sut.AuthorizeRootAccessAsync(user, new HashSet<string> { AdvancedPermissionsConstants.VerbElementContainerCreate });

        Assert.Equal(expected, result);
    }

    /// <summary>
    /// Start nodes are checked first: without access to the Library root the verbs are not resolved at all.
    /// </summary>
    [Fact]
    public async Task AuthorizeRootAccessAsync_WithoutRootStartNodeAccess_IsDeniedBeforeResolving()
    {
        var user = StubUserWithElementStartNode(Guid.NewGuid(), 1234);

        var result = await _sut.AuthorizeRootAccessAsync(user, new HashSet<string> { AdvancedPermissionsConstants.VerbElementContainerCreate });

        Assert.Equal(ElementAuthorizationStatus.UnauthorizedMissingRootAccess, result);
        await _elementPermissionService.DidNotReceiveWithAnyArgs().ResolveAllAsync(default, default, default!, default, default);
    }

    /// <summary>
    /// Umbraco asks the recycle bin check to delete a folder permanently (Delete), to restore it (Move) and to
    /// look up its original parent (Read). The container verb is mapped to its canonical element verb and
    /// decided by the group defaults: the package's virtual root.
    /// </summary>
    /// <param name="isAllowed">Whether the resolver allows the canonical verb at the virtual root.</param>
    /// <param name="expected">The status the recycle bin check must return.</param>
    [Theory]
    [InlineData(true, ElementAuthorizationStatus.Success)]
    [InlineData(false, ElementAuthorizationStatus.UnauthorizedMissingPermissionAccess)]
    public async Task AuthorizeBinAccessAsync_ResolvesTheCanonicalVerbsAtTheVirtualRoot(bool isAllowed, ElementAuthorizationStatus expected)
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithElementStartNode(userKey, Constants.System.Root);
        _elementPermissionService
            .ResolveAllAsync(
                userKey,
                AdvancedPermissionsConstants.VirtualRootNodeKey,
                Arg.Is<IReadOnlyList<Guid>>(path => path.SequenceEqual(new[] { AdvancedPermissionsConstants.VirtualRootNodeKey })),
                Arg.Is<IEnumerable<string>?>(verbs => verbs != null && verbs.SequenceEqual(new[] { AdvancedPermissionsConstants.VerbElementDelete })),
                Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>
            {
                [AdvancedPermissionsConstants.VerbElementDelete] = new(AdvancedPermissionsConstants.VerbElementDelete, isAllowed, IsExplicit: false, Reasoning: []),
            });

        var result = await _sut.AuthorizeBinAccessAsync(user, new HashSet<string> { AdvancedPermissionsConstants.VerbElementContainerDelete });

        Assert.Equal(expected, result);
    }

    /// <summary>
    /// Start nodes are checked first: without access to the Library recycle bin the verbs are not resolved.
    /// </summary>
    [Fact]
    public async Task AuthorizeBinAccessAsync_WithoutBinStartNodeAccess_IsDeniedBeforeResolving()
    {
        var user = StubUserWithElementStartNode(Guid.NewGuid(), 1234);

        var result = await _sut.AuthorizeBinAccessAsync(user, new HashSet<string> { AdvancedPermissionsConstants.VerbElementContainerDelete });

        Assert.Equal(ElementAuthorizationStatus.UnauthorizedMissingBinAccess, result);
        await _elementPermissionService.DidNotReceiveWithAnyArgs().ResolveAllAsync(default, default, default!, default, default);
    }

    // ─── Verbs the package does not manage ────────────────────────────────────

    /// <summary>A folder verb with no canonical element verb, as another package might ask for.</summary>
    private const string UnmanagedVerb = "Custom.ElementContainer.Approve";

    /// <summary>
    /// A folder verb the package does not manage used to come back as allowed, because the resolver gives no
    /// answer for it. It must be decided the way Umbraco decides it, by the user's own group permissions on
    /// the folder's path.
    /// </summary>
    /// <param name="grantedNatively">Whether Umbraco's own permissions grant the verb on the path.</param>
    /// <param name="expected">The status the check must return.</param>
    [Theory]
    [InlineData(false, ElementAuthorizationStatus.UnauthorizedMissingPermissionAccess)]
    [InlineData(true, ElementAuthorizationStatus.Success)]
    public async Task AuthorizeAccessAsync_UnmanagedVerb_IsDecidedByUmbracosOwnPermissions(bool grantedNatively, ElementAuthorizationStatus expected)
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithElementStartNode(userKey, Constants.System.Root);
        var folderKey = Guid.NewGuid();
        var folder = Substitute.For<IEntitySlim>();
        folder.Id.Returns(42);
        folder.Key.Returns(folderKey);
        _entityService
            .GetAllPaths(UmbracoObjectTypes.ElementContainer, Arg.Any<Guid[]>())
            .Returns([new TreeEntityPath { Id = 42, Key = folderKey, Path = "-1,42" }]);
        _entityService
            .GetAll(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<int[]>())
            .Returns([folder]);
        StubResolverReturnsNothing(userKey);
        StubNativePermissions(user, "-1,42", grantedNatively ? [UnmanagedVerb] : []);

        var result = await _sut.AuthorizeAccessAsync(user, [folderKey], new HashSet<string> { UnmanagedVerb });

        Assert.Equal(expected, result);
    }

    /// <summary>
    /// The Library root is decided like Umbraco does it, on the path <c>-1</c>, for unmanaged folder verbs.
    /// </summary>
    [Fact]
    public async Task AuthorizeRootAccessAsync_UnmanagedVerbNotGrantedNatively_IsDenied()
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithElementStartNode(userKey, Constants.System.Root);
        StubResolverReturnsNothing(userKey);
        StubNativePermissions(user, Constants.System.RootString, []);

        var result = await _sut.AuthorizeRootAccessAsync(user, new HashSet<string> { UnmanagedVerb });

        Assert.Equal(ElementAuthorizationStatus.UnauthorizedMissingPermissionAccess, result);
    }

    /// <summary>
    /// The Library recycle bin is decided like Umbraco does it, on the path <c>-22</c>, for unmanaged folder verbs.
    /// </summary>
    [Fact]
    public async Task AuthorizeBinAccessAsync_UnmanagedVerbNotGrantedNatively_IsDenied()
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithElementStartNode(userKey, Constants.System.Root);
        StubResolverReturnsNothing(userKey);
        StubNativePermissions(user, Constants.System.RecycleBinElementString, []);

        var result = await _sut.AuthorizeBinAccessAsync(user, new HashSet<string> { UnmanagedVerb });

        Assert.Equal(ElementAuthorizationStatus.UnauthorizedMissingPermissionAccess, result);
    }

    /// <summary>
    /// Makes the resolver behave like the real one for unmanaged verbs: it answers for none of them.
    /// </summary>
    /// <param name="userKey">The user key.</param>
    private void StubResolverReturnsNothing(Guid userKey) =>
        _elementPermissionService
            .ResolveAllAsync(userKey, Arg.Any<Guid>(), Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>());

    /// <summary>
    /// Makes Umbraco's own permission lookup return the given verbs for the user on the path.
    /// </summary>
    /// <param name="user">The user.</param>
    /// <param name="path">The path Umbraco is asked about.</param>
    /// <param name="verbs">The verbs Umbraco's own permissions grant there.</param>
    private void StubNativePermissions(IUser user, string path, string[] verbs) =>
        _userService
            .GetPermissionsForPath(user, path)
            .Returns(new EntityPermissionSet(
                0,
                new EntityPermissionCollection([new EntityPermission(1, 0, verbs.ToHashSet())])));

    /// <summary>
    /// Creates a user whose single group has the given element start node.
    /// </summary>
    /// <param name="key">The user key.</param>
    /// <param name="startElementId">The group's element start node id; <c>-1</c> is the Library root.</param>
    /// <returns>The substitute user.</returns>
    private static IUser StubUserWithElementStartNode(Guid key, int startElementId)
    {
        var group = Substitute.For<IReadOnlyUserGroup>();
        group.StartElementId.Returns(startElementId);
        var user = Substitute.For<IUser>();
        user.Key.Returns(key);
        user.Id.Returns(Math.Abs(key.GetHashCode()));
        user.Groups.Returns([group]);
        user.StartElementIds.Returns([]);
        return user;
    }
}
