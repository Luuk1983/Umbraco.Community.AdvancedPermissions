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
/// Tests <see cref="AdvancedElementPermissionService.GetPermissionsAsync"/> — the per-element effective
/// permission seam that resolves library element permissions through the Advanced Security model — plus
/// the batch filter and the fallback-permission filter that covers the Library root. The
/// path-walking <c>Authorize*</c> methods are start-node-coupled and follow the same
/// not-unit-tested precedent as <see cref="AdvancedContentPermissionService"/>.
/// </summary>
public sealed class AdvancedElementPermissionServiceTests
{
    private readonly IElementNodePermissionService _elementPermissionService = Substitute.For<IElementNodePermissionService>();
    private readonly IEntityService _entityService = Substitute.For<IEntityService>();
    private readonly ILanguageService _languageService = Substitute.For<ILanguageService>();

    /// <summary>
    /// The user service substitute that supplies Umbraco's own permissions, which decide the verbs the
    /// package does not manage.
    /// </summary>
    private readonly IUserService _userService = Substitute.For<IUserService>();
    private readonly AdvancedElementPermissionService _sut;

    /// <summary>
    /// Initializes a new instance of the <see cref="AdvancedElementPermissionServiceTests"/> class.
    /// </summary>
    public AdvancedElementPermissionServiceTests()
    {
        _sut = new AdvancedElementPermissionService(
            _elementPermissionService,
            _entityService,
            AppCaches.Disabled,
            _languageService,
            _userService);
    }

    /// <summary>
    /// An empty input set yields an empty result without touching any dependency.
    /// </summary>
    [Fact]
    public async Task GetPermissionsAsync_EmptyInput_ReturnsEmpty()
    {
        var user = StubUser(Guid.NewGuid());

        var result = await _sut.GetPermissionsAsync(user, []);

        Assert.Empty(result);
    }

    /// <summary>
    /// For a known element, only the verbs the resolver marks allowed are surfaced; denied verbs are omitted.
    /// </summary>
    [Fact]
    public async Task GetPermissionsAsync_KnownElement_ReturnsOnlyAllowedVerbs()
    {
        var userKey = Guid.NewGuid();
        var user = StubUser(userKey);
        var nodeKey = Guid.NewGuid();
        var entity = StubEntity(42, nodeKey);

        _entityService
            .GetAllPaths(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<Guid[]>())
            .Returns([new TreeEntityPath { Id = 42, Key = nodeKey, Path = "-1,42" }]);
        _entityService
            .GetAll(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<int[]>())
            .Returns([entity]);
        _entityService
            .GetAll(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<Guid[]>())
            .Returns([entity]);
        _elementPermissionService
            .ResolveAllAsync(userKey, nodeKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>
            {
                [AdvancedPermissionsConstants.VerbElementRead] = new(AdvancedPermissionsConstants.VerbElementRead, IsAllowed: true, IsExplicit: true, Reasoning: []),
                [AdvancedPermissionsConstants.VerbElementDelete] = new(AdvancedPermissionsConstants.VerbElementDelete, IsAllowed: false, IsExplicit: false, Reasoning: []),
            });

        var result = (await _sut.GetPermissionsAsync(user, [nodeKey])).ToArray();

        var node = Assert.Single(result);
        Assert.Equal(nodeKey, node.NodeKey);
        Assert.Contains(AdvancedPermissionsConstants.VerbElementRead, node.Permissions);
        Assert.DoesNotContain(AdvancedPermissionsConstants.VerbElementDelete, node.Permissions);
    }

    /// <summary>
    /// Exactly one entry is returned per requested key — including keys that do not resolve to an
    /// existing element (unknown elements return an empty verb set).
    /// </summary>
    [Fact]
    public async Task GetPermissionsAsync_ReturnsOneEntryPerRequestedKey_IncludingUnknownElements()
    {
        var userKey = Guid.NewGuid();
        var user = StubUser(userKey);
        var knownKey = Guid.NewGuid();
        var unknownKey = Guid.NewGuid();
        var entity = StubEntity(7, knownKey);

        _entityService
            .GetAllPaths(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<Guid[]>())
            .Returns([new TreeEntityPath { Id = 7, Key = knownKey, Path = "-1,7" }]);
        _entityService
            .GetAll(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<int[]>())
            .Returns([entity]);
        _entityService
            .GetAll(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<Guid[]>())
            .Returns([entity]);
        _elementPermissionService
            .ResolveAllAsync(userKey, knownKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>
            {
                [AdvancedPermissionsConstants.VerbElementRead] = new(AdvancedPermissionsConstants.VerbElementRead, IsAllowed: true, IsExplicit: true, Reasoning: []),
            });

        var result = (await _sut.GetPermissionsAsync(user, [knownKey, unknownKey])).ToArray();

        Assert.Equal(2, result.Length);
        Assert.Contains(AdvancedPermissionsConstants.VerbElementRead, result.Single(r => r.NodeKey == knownKey).Permissions);
        Assert.Empty(result.Single(r => r.NodeKey == unknownKey).Permissions);
    }

    /// <summary>
    /// A folder's answer carries both vocabularies. Regression for the "folders created but hidden from the
    /// Library tree" bug: the tree's permission filter checks a folder's browse verb
    /// <c>Umb.ElementContainer.Read</c>, so the container verbs must be present. The canonical
    /// <c>Umb.Element.*</c> verbs are present too, because the backoffice asks Umbraco's current-user element
    /// endpoint for the parent folder of a new, unsaved element and needs the element verbs (Publish included)
    /// it will inherit there.
    /// </summary>
    [Fact]
    public async Task GetPermissionsAsync_FolderKey_ReturnsContainerAndCanonicalVerbs()
    {
        var userKey = Guid.NewGuid();
        var user = StubUser(userKey);
        var folderKey = Guid.NewGuid();
        var folder = StubFolderEntity(55, folderKey);

        _entityService
            .GetAllPaths(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<Guid[]>())
            .Returns([new TreeEntityPath { Id = 55, Key = folderKey, Path = "-1,55" }]);
        _entityService
            .GetAll(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<Guid[]>())
            .Returns([folder]);
        _entityService
            .GetAll(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<int[]>())
            .Returns([folder]);
        _elementPermissionService
            .ResolveAllAsync(userKey, folderKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>
            {
                [AdvancedPermissionsConstants.VerbElementRead] = new(AdvancedPermissionsConstants.VerbElementRead, IsAllowed: true, IsExplicit: false, Reasoning: []),
                [AdvancedPermissionsConstants.VerbElementPublish] = new(AdvancedPermissionsConstants.VerbElementPublish, IsAllowed: true, IsExplicit: false, Reasoning: []),
            });

        var node = Assert.Single(await _sut.GetPermissionsAsync(user, [folderKey]));

        // Read maps to the container browse verb the tree filter checks…
        Assert.Contains(AdvancedPermissionsConstants.VerbElementContainerRead, node.Permissions);
        // …and the canonical element verbs, element-only Publish included, are surfaced as well.
        Assert.Contains(AdvancedPermissionsConstants.VerbElementRead, node.Permissions);
        Assert.Contains(AdvancedPermissionsConstants.VerbElementPublish, node.Permissions);
        // Container verbs only appear for verbs that are allowed (Delete was not resolved).
        Assert.DoesNotContain(AdvancedPermissionsConstants.VerbElementContainerDelete, node.Permissions);
    }

    // ─── FilterAuthorizedAccessAsync (Umbraco 19 batch filter) ────────────────

    /// <summary>
    /// An empty input set yields an empty result without touching any dependency.
    /// </summary>
    [Fact]
    public async Task FilterAuthorizedAccessAsync_EmptyInput_ReturnsEmpty()
    {
        var user = StubUserWithElementStartNode(Guid.NewGuid(), Constants.System.Root);

        var result = await _sut.FilterAuthorizedAccessAsync(user, [], new HashSet<string> { AdvancedPermissionsConstants.VerbElementRead });

        Assert.Empty(result);
        _entityService.DidNotReceiveWithAnyArgs().GetAllPaths(UmbracoObjectTypes.Element, Array.Empty<Guid>());
    }

    /// <summary>
    /// Only the elements on which every requested verb resolves as allowed are kept. Denied and unknown
    /// elements are dropped, exactly as a per-key <c>AuthorizeAccessAsync</c> call would decide.
    /// </summary>
    [Fact]
    public async Task FilterAuthorizedAccessAsync_KeepsOnlyElementsWithEveryVerbAllowed()
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithElementStartNode(userKey, Constants.System.Root);
        var allowedKey = Guid.NewGuid();
        var deniedKey = Guid.NewGuid();
        var unknownKey = Guid.NewGuid();
        StubElementPaths(
            new TreeEntityPath { Id = 10, Key = allowedKey, Path = "-1,10" },
            new TreeEntityPath { Id = 11, Key = deniedKey, Path = "-1,11" });
        StubResolve(userKey, allowedKey, isAllowed: true);
        StubResolve(userKey, deniedKey, isAllowed: false);

        var result = await _sut.FilterAuthorizedAccessAsync(
            user,
            [allowedKey, deniedKey, unknownKey],
            new HashSet<string> { AdvancedPermissionsConstants.VerbElementRead });

        Assert.Equal([allowedKey], result);
    }

    /// <summary>
    /// An element outside the user's element start nodes is dropped even when the advanced permissions
    /// would allow it: start-node access is enforced before permissions are resolved.
    /// </summary>
    [Fact]
    public async Task FilterAuthorizedAccessAsync_DropsElementsOutsideStartNodes()
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithElementStartNode(userKey, 20);
        var insideKey = Guid.NewGuid();
        var outsideKey = Guid.NewGuid();
        _entityService
            .GetAllPaths(UmbracoObjectTypes.ElementContainer, Arg.Any<int[]>())
            .Returns([new TreeEntityPath { Id = 20, Key = Guid.NewGuid(), Path = "-1,20" }]);
        StubElementPaths(
            new TreeEntityPath { Id = 21, Key = insideKey, Path = "-1,20,21" },
            new TreeEntityPath { Id = 31, Key = outsideKey, Path = "-1,30,31" });
        StubResolve(userKey, insideKey, isAllowed: true);
        StubResolve(userKey, outsideKey, isAllowed: true);

        var result = await _sut.FilterAuthorizedAccessAsync(
            user,
            [insideKey, outsideKey],
            new HashSet<string> { AdvancedPermissionsConstants.VerbElementRead });

        Assert.Equal([insideKey], result);
    }

    /// <summary>
    /// The batch reads every element path in one call instead of once per element (Umbraco's default
    /// implementation calls <c>AuthorizeAccessAsync</c> per key), which is the point of overriding it.
    /// </summary>
    [Fact]
    public async Task FilterAuthorizedAccessAsync_ReadsAllPathsInOneCall()
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithElementStartNode(userKey, Constants.System.Root);
        var keys = Enumerable.Range(0, 5).Select(_ => Guid.NewGuid()).ToArray();
        StubElementPaths(keys.Select((key, i) => new TreeEntityPath { Id = 100 + i, Key = key, Path = $"-1,{100 + i}" }).ToArray());
        foreach (var key in keys)
        {
            StubResolve(userKey, key, isAllowed: true);
        }

        var result = await _sut.FilterAuthorizedAccessAsync(user, keys, new HashSet<string> { AdvancedPermissionsConstants.VerbElementRead });

        Assert.Equal(keys.ToHashSet(), result);
        _entityService.Received(1).GetAllPaths(UmbracoObjectTypes.Element, Arg.Any<Guid[]>());
    }

    // ─── AuthorizeRootAccessAsync ─────────────────────────────────────────────

    /// <summary>
    /// Umbraco asks the root check whenever an element is created, moved, copied or published at the
    /// Library root. Beyond start-node access, every requested verb must be allowed at the package's virtual
    /// root, the same layer the Library Access Viewer shows for the root.
    /// </summary>
    /// <param name="isAllowed">Whether the resolver allows the verb at the virtual root.</param>
    /// <param name="expected">The status the root check must return.</param>
    [Theory]
    [InlineData(true, ElementAuthorizationStatus.Success)]
    [InlineData(false, ElementAuthorizationStatus.UnauthorizedMissingPermissionAccess)]
    public async Task AuthorizeRootAccessAsync_ResolvesTheVerbsAtTheVirtualRoot(bool isAllowed, ElementAuthorizationStatus expected)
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

        var result = await _sut.AuthorizeRootAccessAsync(user, new HashSet<string> { AdvancedPermissionsConstants.VerbElementCreate });

        Assert.Equal(expected, result);
    }

    /// <summary>
    /// Start nodes are checked first: without access to the Library root the verbs are not resolved at all.
    /// </summary>
    [Fact]
    public async Task AuthorizeRootAccessAsync_WithoutRootStartNodeAccess_IsDeniedBeforeResolving()
    {
        var user = StubUserWithElementStartNode(Guid.NewGuid(), 1234);

        var result = await _sut.AuthorizeRootAccessAsync(user, new HashSet<string> { AdvancedPermissionsConstants.VerbElementCreate });

        Assert.Equal(ElementAuthorizationStatus.UnauthorizedMissingRootAccess, result);
        await _elementPermissionService.DidNotReceiveWithAnyArgs().ResolveAllAsync(default, default, default!, default, default);
    }

    // ─── AuthorizeBinAccessAsync ──────────────────────────────────────────────

    /// <summary>
    /// Umbraco asks the recycle bin check to delete an element permanently or empty the bin (Delete), to
    /// restore (Move) and to look up an element's original parent (Read). The bin is not in the tree, so, like
    /// Umbraco's own service, the verbs are decided by the group defaults: the package's virtual root.
    /// </summary>
    /// <param name="isAllowed">Whether the resolver allows the verb at the virtual root.</param>
    /// <param name="expected">The status the recycle bin check must return.</param>
    [Theory]
    [InlineData(true, ElementAuthorizationStatus.Success)]
    [InlineData(false, ElementAuthorizationStatus.UnauthorizedMissingPermissionAccess)]
    public async Task AuthorizeBinAccessAsync_ResolvesTheVerbsAtTheVirtualRoot(bool isAllowed, ElementAuthorizationStatus expected)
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

        var result = await _sut.AuthorizeBinAccessAsync(user, new HashSet<string> { AdvancedPermissionsConstants.VerbElementDelete });

        Assert.Equal(expected, result);
    }

    /// <summary>
    /// Start nodes are checked first: without access to the Library recycle bin the verbs are not resolved.
    /// </summary>
    [Fact]
    public async Task AuthorizeBinAccessAsync_WithoutBinStartNodeAccess_IsDeniedBeforeResolving()
    {
        var user = StubUserWithElementStartNode(Guid.NewGuid(), 1234);

        var result = await _sut.AuthorizeBinAccessAsync(user, new HashSet<string> { AdvancedPermissionsConstants.VerbElementDelete });

        Assert.Equal(ElementAuthorizationStatus.UnauthorizedMissingBinAccess, result);
        await _elementPermissionService.DidNotReceiveWithAnyArgs().ResolveAllAsync(default, default, default!, default, default);
    }

    // ─── FilterFallbackPermissionsAsync ───────────────────────────────────────

    /// <summary>
    /// At the Library root, Umbraco's backoffice decides from the current user's fallback permissions
    /// (the Transfer to Library dialog does, for one). An element verb the package does not allow at the
    /// Library root is removed, so the backoffice gives the same answer as the package.
    /// </summary>
    [Fact]
    public async Task FilterFallbackPermissionsAsync_RemovesElementVerbsNotAllowedAtTheLibraryRoot()
    {
        var userKey = Guid.NewGuid();
        var user = StubUser(userKey);
        StubRootResolve(userKey, allowed: [AdvancedPermissionsConstants.VerbElementRead, AdvancedPermissionsConstants.VerbElementPublish],
            denied: [AdvancedPermissionsConstants.VerbElementCreate]);
        var fallback = new HashSet<string>
        {
            AdvancedPermissionsConstants.VerbElementRead,
            AdvancedPermissionsConstants.VerbElementCreate,
            AdvancedPermissionsConstants.VerbElementPublish,
        };

        var result = await _sut.FilterFallbackPermissionsAsync(user, fallback);

        Assert.Equal(
            new HashSet<string> { AdvancedPermissionsConstants.VerbElementRead, AdvancedPermissionsConstants.VerbElementPublish },
            result);
    }

    /// <summary>
    /// The set holds every fallback verb of the user, not only element ones, and Umbraco's contract says an
    /// implementation may only remove verbs it owns. Document, folder and unknown verbs pass through untouched.
    /// </summary>
    [Fact]
    public async Task FilterFallbackPermissionsAsync_PassesThroughVerbsItDoesNotOwn()
    {
        var userKey = Guid.NewGuid();
        var user = StubUser(userKey);
        StubRootResolve(userKey, allowed: [], denied: [AdvancedPermissionsConstants.VerbElementRead]);
        var fallback = new HashSet<string>
        {
            "Umb.Document.Read",
            "Umb.Document.PropertyValue.Write",
            AdvancedPermissionsConstants.VerbElementContainerCreate,
            "Some.Custom.Verb",
            AdvancedPermissionsConstants.VerbElementRead,
        };

        var result = await _sut.FilterFallbackPermissionsAsync(user, fallback);

        Assert.Equal(
            new HashSet<string>
            {
                "Umb.Document.Read",
                "Umb.Document.PropertyValue.Write",
                AdvancedPermissionsConstants.VerbElementContainerCreate,
                "Some.Custom.Verb",
            },
            result);
    }

    /// <summary>
    /// The Library root is resolved as the package's virtual root, the same way the Library Access Viewer
    /// resolves it, so the answer reflects the user's group defaults for the Library.
    /// </summary>
    [Fact]
    public async Task FilterFallbackPermissionsAsync_ResolvesAtTheVirtualRoot()
    {
        var userKey = Guid.NewGuid();
        var user = StubUser(userKey);
        StubRootResolve(userKey, allowed: [AdvancedPermissionsConstants.VerbElementRead], denied: []);

        await _sut.FilterFallbackPermissionsAsync(user, new HashSet<string> { AdvancedPermissionsConstants.VerbElementRead });

        await _elementPermissionService.Received(1).ResolveAllAsync(
            userKey,
            AdvancedPermissionsConstants.VirtualRootNodeKey,
            Arg.Is<IReadOnlyList<Guid>>(path => path.SequenceEqual(new[] { AdvancedPermissionsConstants.VirtualRootNodeKey })),
            Arg.Any<IEnumerable<string>?>(),
            Arg.Any<CancellationToken>());
    }

    /// <summary>
    /// A fallback set without element verbs needs no resolution at all.
    /// </summary>
    [Fact]
    public async Task FilterFallbackPermissionsAsync_WithoutElementVerbs_DoesNotResolve()
    {
        var user = StubUser(Guid.NewGuid());
        var fallback = new HashSet<string> { "Umb.Document.Read" };

        var result = await _sut.FilterFallbackPermissionsAsync(user, fallback);

        Assert.Equal(fallback, result);
        await _elementPermissionService.DidNotReceiveWithAnyArgs().ResolveAllAsync(
            default, default, default!, default, default);
    }

    /// <summary>
    /// Makes the element resolver answer at the Library (virtual) root for one user.
    /// </summary>
    /// <param name="userKey">The user the answer is for.</param>
    /// <param name="allowed">The element verbs allowed at the root.</param>
    /// <param name="denied">The element verbs denied at the root.</param>
    private void StubRootResolve(Guid userKey, string[] allowed, string[] denied)
    {
        var answer = allowed
            .Select(verb => new EffectivePermission(verb, IsAllowed: true, IsExplicit: false, Reasoning: []))
            .Concat(denied.Select(verb => new EffectivePermission(verb, IsAllowed: false, IsExplicit: false, Reasoning: [])))
            .ToDictionary(p => p.Verb, StringComparer.Ordinal);

        _elementPermissionService
            .ResolveAllAsync(userKey, AdvancedPermissionsConstants.VirtualRootNodeKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(answer);
    }

    /// <summary>
    /// Makes the entity service return the given element paths, and the ids on them resolve to keys.
    /// </summary>
    /// <param name="paths">The element paths to return.</param>
    private void StubElementPaths(params TreeEntityPath[] paths)
    {
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Element, Arg.Any<Guid[]>())
            .Returns(paths);
        var entities = paths.Select(p => StubEntity(p.Id, p.Key)).ToArray();
        _entityService
            .GetAll(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<int[]>())
            .Returns(entities);
    }

    /// <summary>
    /// Makes the element resolver answer Read for one element.
    /// </summary>
    /// <param name="userKey">The user the answer is for.</param>
    /// <param name="nodeKey">The element the answer is for.</param>
    /// <param name="isAllowed">Whether Read is allowed.</param>
    private void StubResolve(Guid userKey, Guid nodeKey, bool isAllowed) =>
        _elementPermissionService
            .ResolveAllAsync(userKey, nodeKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>
            {
                [AdvancedPermissionsConstants.VerbElementRead] = new(AdvancedPermissionsConstants.VerbElementRead, isAllowed, IsExplicit: true, Reasoning: []),
            });

    // ─── Verbs the package does not manage ────────────────────────────────────

    /// <summary>A verb outside <see cref="AdvancedPermissionsConstants.ElementVerbs"/>, as another package might ask for.</summary>
    private const string UnmanagedVerb = "Custom.Element.Approve";

    /// <summary>
    /// A verb the package does not manage used to come back as allowed: the resolver only answers for the
    /// package's own verbs, and an empty answer counted as "nothing denied". It must instead be decided the
    /// way Umbraco decides it, by the user's own group permissions on the element's path.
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
        var elementKey = Guid.NewGuid();
        StubSingleElement(42, elementKey, "-1,42");
        StubResolverReturnsNothing(userKey);
        StubNativePermissions(user, "-1,42", grantedNatively ? [UnmanagedVerb] : []);

        var result = await _sut.AuthorizeAccessAsync(user, [elementKey], new HashSet<string> { UnmanagedVerb });

        Assert.Equal(expected, result);
    }

    /// <summary>
    /// A request that mixes a managed and an unmanaged verb needs both: the package's verdict for the managed
    /// verb and Umbraco's own permissions for the other.
    /// </summary>
    [Fact]
    public async Task AuthorizeAccessAsync_MixedVerbs_ManagedAllowedButUnmanagedMissing_IsDenied()
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithElementStartNode(userKey, Constants.System.Root);
        var elementKey = Guid.NewGuid();
        StubSingleElement(42, elementKey, "-1,42");
        _elementPermissionService
            .ResolveAllAsync(userKey, elementKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>
            {
                [AdvancedPermissionsConstants.VerbElementRead] = new(AdvancedPermissionsConstants.VerbElementRead, IsAllowed: true, IsExplicit: true, Reasoning: []),
            });
        StubNativePermissions(user, "-1,42", []);

        var result = await _sut.AuthorizeAccessAsync(
            user,
            [elementKey],
            new HashSet<string> { AdvancedPermissionsConstants.VerbElementRead, UnmanagedVerb });

        Assert.Equal(ElementAuthorizationStatus.UnauthorizedMissingPermissionAccess, result);
    }

    /// <summary>
    /// A managed verb the resolver gives no answer for is denied, never waved through.
    /// </summary>
    [Fact]
    public async Task AuthorizeAccessAsync_ManagedVerbWithoutAnAnswer_IsDenied()
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithElementStartNode(userKey, Constants.System.Root);
        var elementKey = Guid.NewGuid();
        StubSingleElement(42, elementKey, "-1,42");
        StubResolverReturnsNothing(userKey);

        var result = await _sut.AuthorizeAccessAsync(user, [elementKey], new HashSet<string> { AdvancedPermissionsConstants.VerbElementUpdate });

        Assert.Equal(ElementAuthorizationStatus.UnauthorizedMissingPermissionAccess, result);
    }

    /// <summary>
    /// The batch filter Umbraco 19 added must not wave an unmanaged verb through either: an element whose
    /// unmanaged verb Umbraco's own permissions do not grant is left out.
    /// </summary>
    /// <param name="grantedNatively">Whether Umbraco's own permissions grant the verb on the path.</param>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task FilterAuthorizedAccessAsync_UnmanagedVerb_IsDecidedByUmbracosOwnPermissions(bool grantedNatively)
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithElementStartNode(userKey, Constants.System.Root);
        var elementKey = Guid.NewGuid();
        StubSingleElement(42, elementKey, "-1,42");
        StubResolverReturnsNothing(userKey);
        StubNativePermissions(user, "-1,42", grantedNatively ? [UnmanagedVerb] : []);

        var result = await _sut.FilterAuthorizedAccessAsync(user, [elementKey], new HashSet<string> { UnmanagedVerb });

        Assert.Equal(grantedNatively, result.Contains(elementKey));
    }

    /// <summary>
    /// The Library root is decided like Umbraco does it, on the path <c>-1</c>, for unmanaged verbs.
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
    /// The Library root grants an unmanaged verb when Umbraco's own permissions do.
    /// </summary>
    [Fact]
    public async Task AuthorizeRootAccessAsync_UnmanagedVerbGrantedNatively_IsAllowed()
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithElementStartNode(userKey, Constants.System.Root);
        StubResolverReturnsNothing(userKey);
        StubNativePermissions(user, Constants.System.RootString, [UnmanagedVerb]);

        var result = await _sut.AuthorizeRootAccessAsync(user, new HashSet<string> { UnmanagedVerb });

        Assert.Equal(ElementAuthorizationStatus.Success, result);
    }

    /// <summary>
    /// The Library recycle bin is decided like Umbraco does it, on the path <c>-22</c>, for unmanaged verbs.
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
    /// Makes the entity service resolve one element with the given id, key and path.
    /// </summary>
    /// <param name="id">The element id.</param>
    /// <param name="key">The element key.</param>
    /// <param name="path">The element's materialised path.</param>
    private void StubSingleElement(int id, Guid key, string path)
    {
        var entity = StubEntity(id, key);
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Element, Arg.Any<Guid[]>())
            .Returns([new TreeEntityPath { Id = id, Key = key, Path = path }]);
        _entityService
            .GetAll(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<int[]>())
            .Returns([entity]);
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

    private static IUser StubUser(Guid key)
    {
        var user = Substitute.For<IUser>();
        user.Key.Returns(key);
        return user;
    }

    private static IEntitySlim StubFolderEntity(int id, Guid key)
    {
        var entity = Substitute.For<IEntitySlim>();
        entity.Id.Returns(id);
        entity.Key.Returns(key);
        entity.NodeObjectType.Returns(Constants.ObjectTypes.ElementContainer);
        return entity;
    }

    private static IEntitySlim StubEntity(int id, Guid key)
    {
        var entity = Substitute.For<IEntitySlim>();
        entity.Id.Returns(id);
        entity.Key.Returns(key);
        return entity;
    }
}
