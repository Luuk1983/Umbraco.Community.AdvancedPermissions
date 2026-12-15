using NSubstitute;
using Umbraco.Cms.Api.Management.Services.PermissionFilter;
using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Persistence.Querying;
using Umbraco.Cms.Core.Security;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Core.Services.AuthorizationStatus;
using Umbraco.Community.AdvancedPermissions.Core.Constants;
using Umbraco.Community.AdvancedPermissions.Core.Interfaces;
using Umbraco.Community.AdvancedPermissions.Core.Models;
using Umbraco.Community.AdvancedPermissions.Services;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests the Umbraco 17.4 (<see href="https://github.com/umbraco/Umbraco-CMS/pull/22400">PR #22400</see>)
/// extension points on <see cref="AdvancedContentPermissionService"/>: <c>GetPermissionsAsync</c> (per-node
/// effective permissions, consumed by the server-side document tree filter and the backoffice UI) and
/// <c>FilterFallbackPermissionsAsync</c> (group default fallback).
/// </summary>
/// <remarks>
/// Both members have default implementations on <see cref="IContentPermissionService"/> that read Umbraco's
/// native group permissions. If the package does not override them, the document tree drops every node a
/// user group was granted Read on only through Advanced Permissions (issue #64). The tests therefore call
/// through the interface — exactly as Umbraco does — so a missing override fails here instead of silently
/// falling back to the default.
/// </remarks>
public sealed class AdvancedContentPermissionServiceTests
{
    /// <summary>The advanced permission resolver substitute that decides which verbs are allowed.</summary>
    private readonly IAdvancedPermissionService _permissionService = Substitute.For<IAdvancedPermissionService>();

    /// <summary>The entity service substitute that supplies content paths and ids.</summary>
    private readonly IEntityService _entityService = Substitute.For<IEntityService>();

    /// <summary>The language service substitute; unused by the members under test but required by the constructor.</summary>
    private readonly ILanguageService _languageService = Substitute.For<ILanguageService>();

    /// <summary>
    /// The user service substitute that supplies Umbraco's own permissions, which decide the verbs the
    /// package does not manage.
    /// </summary>
    private readonly IUserService _userService = Substitute.For<IUserService>();

    /// <summary>The system under test, typed as the interface Umbraco resolves it as.</summary>
    private readonly IContentPermissionService _sut;

    /// <summary>
    /// Initializes a new instance of the <see cref="AdvancedContentPermissionServiceTests"/> class.
    /// </summary>
    public AdvancedContentPermissionServiceTests()
    {
        _sut = new AdvancedContentPermissionService(
            _permissionService,
            _entityService,
            AppCaches.Disabled,
            _languageService,
            _userService);
    }

    // ─── GetPermissionsAsync ──────────────────────────────────────────────────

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
    /// For a known node, only the verbs the resolver marks allowed are surfaced; denied verbs are omitted.
    /// </summary>
    [Fact]
    public async Task GetPermissionsAsync_KnownNode_ReturnsOnlyAllowedVerbs()
    {
        var userKey = Guid.NewGuid();
        var user = StubUser(userKey);
        var nodeKey = Guid.NewGuid();
        // Build the stub entity first: configuring a substitute inside a .Returns(...) argument
        // corrupts NSubstitute's last-call tracking.
        var entity = StubEntity(42, nodeKey);

        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns([new TreeEntityPath { Id = 42, Key = nodeKey, Path = "-1,42" }]);
        _entityService
            .GetAll(UmbracoObjectTypes.Document, Arg.Any<int[]>())
            .Returns([entity]);
        _permissionService
            .ResolveAllAsync(userKey, nodeKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>
            {
                [AdvancedPermissionsConstants.VerbRead] = new(AdvancedPermissionsConstants.VerbRead, IsAllowed: true, IsExplicit: true, Reasoning: []),
                [AdvancedPermissionsConstants.VerbDelete] = new(AdvancedPermissionsConstants.VerbDelete, IsAllowed: false, IsExplicit: false, Reasoning: []),
            });

        var result = (await _sut.GetPermissionsAsync(user, [nodeKey])).ToArray();

        var node = Assert.Single(result);
        Assert.Equal(nodeKey, node.NodeKey);
        Assert.Contains(AdvancedPermissionsConstants.VerbRead, node.Permissions);
        Assert.DoesNotContain(AdvancedPermissionsConstants.VerbDelete, node.Permissions);
    }

    /// <summary>
    /// The result must contain exactly one entry per requested key — including keys that do not resolve to
    /// an existing node (e.g. an unsaved draft's pre-assigned Guid). Unknown nodes return an empty verb set.
    /// This invariant prevents the native per-document current-user endpoint from returning a spurious 404
    /// (it 404s when fewer permission entries come back than ids requested).
    /// </summary>
    [Fact]
    public async Task GetPermissionsAsync_ReturnsOneEntryPerRequestedKey_IncludingUnknownNodes()
    {
        var userKey = Guid.NewGuid();
        var user = StubUser(userKey);
        var knownKey = Guid.NewGuid();
        var unknownKey = Guid.NewGuid();
        // Build the stub entity first: configuring a substitute inside a .Returns(...) argument
        // corrupts NSubstitute's last-call tracking.
        var entity = StubEntity(7, knownKey);

        // Only the known key resolves to a path.
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns([new TreeEntityPath { Id = 7, Key = knownKey, Path = "-1,7" }]);
        _entityService
            .GetAll(UmbracoObjectTypes.Document, Arg.Any<int[]>())
            .Returns([entity]);
        _permissionService
            .ResolveAllAsync(userKey, knownKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>
            {
                [AdvancedPermissionsConstants.VerbRead] = new(AdvancedPermissionsConstants.VerbRead, IsAllowed: true, IsExplicit: true, Reasoning: []),
            });

        var result = (await _sut.GetPermissionsAsync(user, [knownKey, unknownKey])).ToArray();

        Assert.Equal(2, result.Length);
        var known = result.Single(r => r.NodeKey == knownKey);
        Assert.Contains(AdvancedPermissionsConstants.VerbRead, known.Permissions);
        var unknown = result.Single(r => r.NodeKey == unknownKey);
        Assert.Empty(unknown.Permissions);
    }

    /// <summary>
    /// When a key has no resolvable path the resolver is not invoked for it (no pointless work).
    /// </summary>
    [Fact]
    public async Task GetPermissionsAsync_UnknownNode_DoesNotInvokeResolver()
    {
        var user = StubUser(Guid.NewGuid());
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns([]);

        await _sut.GetPermissionsAsync(user, [Guid.NewGuid()]);

        await _permissionService
            .DidNotReceive()
            .ResolveAllAsync(
                Arg.Any<Guid>(),
                Arg.Any<Guid>(),
                Arg.Any<IReadOnlyList<Guid>>(),
                Arg.Any<IEnumerable<string>?>(),
                Arg.Any<CancellationToken>());
    }

    // ─── Umbraco's document tree filter (issue #64) ───────────────────────────

    /// <summary>
    /// Umbraco's own server-side document tree filter keeps a node a user group was granted Read on only
    /// through Advanced Permissions. Before the fix the filter fell back to native group permissions — which
    /// a group created after installing the package does not have — and returned an empty tree.
    /// </summary>
    [Fact]
    public async Task DocumentTreeFilter_KeepsNodeWithReadGrantedOnlyByAdvancedPermissions()
    {
        var userKey = Guid.NewGuid();
        var user = StubUser(userKey);
        var nodeKey = Guid.NewGuid();
        // Build the stub entity first: configuring a substitute inside a .Returns(...) argument
        // corrupts NSubstitute's last-call tracking.
        var entity = StubEntity(42, nodeKey);

        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns([new TreeEntityPath { Id = 42, Key = nodeKey, Path = "-1,42" }]);
        _entityService
            .GetAll(UmbracoObjectTypes.Document, Arg.Any<int[]>())
            .Returns([entity]);
        _permissionService
            .ResolveAllAsync(userKey, nodeKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>
            {
                [AdvancedPermissionsConstants.VerbRead] = new(AdvancedPermissionsConstants.VerbRead, IsAllowed: true, IsExplicit: true, Reasoning: []),
            });

        var filter = CreateUmbracoDocumentTreeFilter(user);

        var (entities, totalItems) = await filter.FilterAsync([entity], 1);

        Assert.Equal(nodeKey, Assert.Single(entities).Key);
        Assert.Equal(1, totalItems);
    }

    /// <summary>
    /// Umbraco's own server-side document tree filter removes a node Advanced Permissions denies Read on,
    /// so a denied node's name no longer leaks into the tree through a native group default.
    /// </summary>
    [Fact]
    public async Task DocumentTreeFilter_RemovesNodeWithReadDeniedByAdvancedPermissions()
    {
        var userKey = Guid.NewGuid();
        var user = StubUser(userKey);
        var nodeKey = Guid.NewGuid();
        // Build the stub entity first: configuring a substitute inside a .Returns(...) argument
        // corrupts NSubstitute's last-call tracking.
        var entity = StubEntity(42, nodeKey);

        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns([new TreeEntityPath { Id = 42, Key = nodeKey, Path = "-1,42" }]);
        _entityService
            .GetAll(UmbracoObjectTypes.Document, Arg.Any<int[]>())
            .Returns([entity]);
        _permissionService
            .ResolveAllAsync(userKey, nodeKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>
            {
                [AdvancedPermissionsConstants.VerbRead] = new(AdvancedPermissionsConstants.VerbRead, IsAllowed: false, IsExplicit: true, Reasoning: []),
            });

        var filter = CreateUmbracoDocumentTreeFilter(user);

        var (entities, totalItems) = await filter.FilterAsync([entity], 1);

        Assert.Empty(entities);
        Assert.Equal(0, totalItems);
    }

    // ─── FilterFallbackPermissionsAsync ───────────────────────────────────────

    /// <summary>
    /// Verbs the package manages (the node-level document verbs in <see cref="AdvancedPermissionsConstants.AllVerbs"/>)
    /// are stripped from the fallback set so per-node resolution stays the sole authority for them. Every other
    /// verb — notably the property-value (<c>Umb.Document.PropertyValue.Read/Write</c>) permissions, plus any
    /// future verb — is passed through unchanged so Umbraco's native, client-side gating for permissions we do
    /// not manage keeps working.
    /// </summary>
    [Fact]
    public async Task FilterFallbackPermissionsAsync_StripsManagedVerbs_PassesThroughTheRest()
    {
        var user = StubUser(Guid.NewGuid());
        ISet<string> fallback = new HashSet<string>(StringComparer.Ordinal)
        {
            AdvancedPermissionsConstants.VerbRead,    // managed → stripped
            AdvancedPermissionsConstants.VerbUpdate,  // managed → stripped
            "Umb.Document.PropertyValue.Read",        // not managed → kept
            "Umb.Document.PropertyValue.Write",       // not managed → kept
            "Some.Future.Umbraco.Verb",               // not managed → kept
        };

        var result = await _sut.FilterFallbackPermissionsAsync(user, fallback);

        Assert.DoesNotContain(AdvancedPermissionsConstants.VerbRead, result);
        Assert.DoesNotContain(AdvancedPermissionsConstants.VerbUpdate, result);
        Assert.Contains("Umb.Document.PropertyValue.Read", result);
        Assert.Contains("Umb.Document.PropertyValue.Write", result);
        Assert.Contains("Some.Future.Umbraco.Verb", result);
        Assert.Equal(3, result.Count);
    }

    /// <summary>
    /// A fallback set consisting only of verbs the package manages collapses to empty — there is nothing
    /// to pass through to the native UI.
    /// </summary>
    [Fact]
    public async Task FilterFallbackPermissionsAsync_AllManaged_ReturnsEmpty()
    {
        var user = StubUser(Guid.NewGuid());
        ISet<string> fallback = new HashSet<string>(AdvancedPermissionsConstants.AllVerbs, StringComparer.Ordinal);

        var result = await _sut.FilterFallbackPermissionsAsync(user, fallback);

        Assert.Empty(result);
    }

    // ─── AuthorizeRootAccessAsync ─────────────────────────────────────────────

    /// <summary>
    /// Umbraco asks the root check whenever something is created, moved, copied, published or sorted at the
    /// content root. Beyond start-node access, every requested verb must be allowed at the package's virtual
    /// root, the same layer the Access Viewer shows for the root.
    /// </summary>
    /// <param name="isAllowed">Whether the resolver allows the verb at the virtual root.</param>
    /// <param name="expected">The status the root check must return.</param>
    [Theory]
    [InlineData(true, ContentAuthorizationStatus.Success)]
    [InlineData(false, ContentAuthorizationStatus.UnauthorizedMissingPermissionAccess)]
    public async Task AuthorizeRootAccessAsync_ResolvesTheVerbsAtTheVirtualRoot(bool isAllowed, ContentAuthorizationStatus expected)
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithContentStartNode(userKey, Umbraco.Cms.Core.Constants.System.Root);
        _permissionService
            .ResolveAllAsync(
                userKey,
                AdvancedPermissionsConstants.VirtualRootNodeKey,
                Arg.Is<IReadOnlyList<Guid>>(path => path.SequenceEqual(new[] { AdvancedPermissionsConstants.VirtualRootNodeKey })),
                Arg.Is<IEnumerable<string>?>(verbs => verbs != null && verbs.SequenceEqual(new[] { AdvancedPermissionsConstants.VerbCreate })),
                Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>
            {
                [AdvancedPermissionsConstants.VerbCreate] = new(AdvancedPermissionsConstants.VerbCreate, isAllowed, IsExplicit: false, Reasoning: []),
            });

        var result = await _sut.AuthorizeRootAccessAsync(user, new HashSet<string> { AdvancedPermissionsConstants.VerbCreate });

        Assert.Equal(expected, result);
    }

    /// <summary>
    /// Start nodes are checked first: without access to the content root the verbs are not resolved at all.
    /// </summary>
    [Fact]
    public async Task AuthorizeRootAccessAsync_WithoutRootStartNodeAccess_IsDeniedBeforeResolving()
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithContentStartNode(userKey, 1234);

        var result = await _sut.AuthorizeRootAccessAsync(user, new HashSet<string> { AdvancedPermissionsConstants.VerbCreate });

        Assert.Equal(ContentAuthorizationStatus.UnauthorizedMissingRootAccess, result);
        await _permissionService.DidNotReceiveWithAnyArgs().ResolveAllAsync(default, default, default!, default, default);
    }

    /// <summary>
    /// A root check without verbs only needs start-node access, as before.
    /// </summary>
    [Fact]
    public async Task AuthorizeRootAccessAsync_WithoutVerbs_OnlyChecksStartNodes()
    {
        var user = StubUserWithContentStartNode(Guid.NewGuid(), Umbraco.Cms.Core.Constants.System.Root);

        var result = await _sut.AuthorizeRootAccessAsync(user, new HashSet<string>());

        Assert.Equal(ContentAuthorizationStatus.Success, result);
        await _permissionService.DidNotReceiveWithAnyArgs().ResolveAllAsync(default, default, default!, default, default);
    }

    // ─── AuthorizeBinAccessAsync ──────────────────────────────────────────────

    /// <summary>
    /// Umbraco asks the recycle bin check to delete an item permanently or empty the bin (Delete), to restore
    /// (Move) and to look up an item's original parent (Read). The bin is not in the tree, so, like Umbraco's
    /// own service, the verbs are decided by the group defaults: the package's virtual root.
    /// </summary>
    /// <param name="isAllowed">Whether the resolver allows the verb at the virtual root.</param>
    /// <param name="expected">The status the recycle bin check must return.</param>
    [Theory]
    [InlineData(true, ContentAuthorizationStatus.Success)]
    [InlineData(false, ContentAuthorizationStatus.UnauthorizedMissingPermissionAccess)]
    public async Task AuthorizeBinAccessAsync_ResolvesTheVerbsAtTheVirtualRoot(bool isAllowed, ContentAuthorizationStatus expected)
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithContentStartNode(userKey, Umbraco.Cms.Core.Constants.System.Root);
        _permissionService
            .ResolveAllAsync(
                userKey,
                AdvancedPermissionsConstants.VirtualRootNodeKey,
                Arg.Is<IReadOnlyList<Guid>>(path => path.SequenceEqual(new[] { AdvancedPermissionsConstants.VirtualRootNodeKey })),
                Arg.Is<IEnumerable<string>?>(verbs => verbs != null && verbs.SequenceEqual(new[] { AdvancedPermissionsConstants.VerbDelete })),
                Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>
            {
                [AdvancedPermissionsConstants.VerbDelete] = new(AdvancedPermissionsConstants.VerbDelete, isAllowed, IsExplicit: false, Reasoning: []),
            });

        var result = await _sut.AuthorizeBinAccessAsync(user, new HashSet<string> { AdvancedPermissionsConstants.VerbDelete });

        Assert.Equal(expected, result);
    }

    /// <summary>
    /// Start nodes are checked first: without access to the recycle bin the verbs are not resolved at all.
    /// </summary>
    [Fact]
    public async Task AuthorizeBinAccessAsync_WithoutBinStartNodeAccess_IsDeniedBeforeResolving()
    {
        var user = StubUserWithContentStartNode(Guid.NewGuid(), 1234);

        var result = await _sut.AuthorizeBinAccessAsync(user, new HashSet<string> { AdvancedPermissionsConstants.VerbDelete });

        Assert.Equal(ContentAuthorizationStatus.UnauthorizedMissingBinAccess, result);
        await _permissionService.DidNotReceiveWithAnyArgs().ResolveAllAsync(default, default, default!, default, default);
    }

    // ─── Verbs the package does not manage ────────────────────────────────────

    /// <summary>A verb outside <see cref="AdvancedPermissionsConstants.AllVerbs"/>, as another package might ask for.</summary>
    private const string UnmanagedVerb = "Umb.DocumentRecycleBin.Restore";

    /// <summary>
    /// A verb the package does not manage used to come back as allowed: the resolver only answers for the
    /// package's own verbs, and an empty answer counted as "nothing denied". It must instead be decided the
    /// way Umbraco decides it, by the user's own group permissions on the node's path.
    /// </summary>
    /// <param name="grantedNatively">Whether Umbraco's own permissions grant the verb on the path.</param>
    /// <param name="expected">The status the check must return.</param>
    [Theory]
    [InlineData(false, ContentAuthorizationStatus.UnauthorizedMissingPermissionAccess)]
    [InlineData(true, ContentAuthorizationStatus.Success)]
    public async Task AuthorizeAccessAsync_UnmanagedVerb_IsDecidedByUmbracosOwnPermissions(bool grantedNatively, ContentAuthorizationStatus expected)
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithContentStartNode(userKey, Umbraco.Cms.Core.Constants.System.Root);
        var nodeKey = Guid.NewGuid();
        StubSingleNode(42, nodeKey, "-1,42");
        StubResolverReturnsNothing(userKey);
        StubNativePermissions(user, "-1,42", grantedNatively ? [UnmanagedVerb] : []);

        var result = await _sut.AuthorizeAccessAsync(user, [nodeKey], new HashSet<string> { UnmanagedVerb });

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
        var user = StubUserWithContentStartNode(userKey, Umbraco.Cms.Core.Constants.System.Root);
        var nodeKey = Guid.NewGuid();
        StubSingleNode(42, nodeKey, "-1,42");
        StubResolverAllows(userKey, nodeKey, AdvancedPermissionsConstants.VerbRead);
        StubNativePermissions(user, "-1,42", []);

        var result = await _sut.AuthorizeAccessAsync(
            user,
            [nodeKey],
            new HashSet<string> { AdvancedPermissionsConstants.VerbRead, UnmanagedVerb });

        Assert.Equal(ContentAuthorizationStatus.UnauthorizedMissingPermissionAccess, result);
    }

    /// <summary>
    /// The descendants check must not wave an unmanaged verb through either.
    /// </summary>
    [Fact]
    public async Task AuthorizeDescendantsAccessAsync_UnmanagedVerbNotGrantedNatively_IsDenied()
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithContentStartNode(userKey, Umbraco.Cms.Core.Constants.System.Root);
        var parentKey = Guid.NewGuid();
        var parent = StubEntity(10, parentKey);
        parent.Path.Returns("-1,10");
        var child = StubEntity(11, Guid.NewGuid());
        child.Path.Returns("-1,10,11");
        _entityService.Get(parentKey, UmbracoObjectTypes.Document).Returns(parent);
        _entityService
            .GetPagedDescendants(10, UmbracoObjectTypes.Document, Arg.Any<long>(), Arg.Any<int>(), out Arg.Any<long>(), Arg.Any<IQuery<IUmbracoEntity>?>(), Arg.Any<Ordering?>())
            .Returns(x =>
            {
                x[4] = 1L;
                return (long)x[2] == 0 ? new[] { child } : [];
            });
        _entityService.GetAll(UmbracoObjectTypes.Document, Arg.Any<int[]>()).Returns([parent, child]);
        StubResolverReturnsNothing(userKey);
        StubNativePermissions(user, "-1,10,11", []);

        var result = await _sut.AuthorizeDescendantsAccessAsync(user, parentKey, new HashSet<string> { UnmanagedVerb });

        Assert.Equal(ContentAuthorizationStatus.UnauthorizedMissingDescendantAccess, result);
    }

    /// <summary>
    /// Filtering must drop a node whose unmanaged verb Umbraco's own permissions do not grant.
    /// </summary>
    [Fact]
    public async Task FilterAuthorizedAccessAsync_UnmanagedVerbNotGrantedNatively_ExcludesTheNode()
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithContentStartNode(userKey, Umbraco.Cms.Core.Constants.System.Root);
        var nodeKey = Guid.NewGuid();
        StubSingleNode(42, nodeKey, "-1,42");
        StubResolverReturnsNothing(userKey);
        StubNativePermissions(user, "-1,42", []);

        var result = await _sut.FilterAuthorizedAccessAsync(user, [nodeKey], new HashSet<string> { UnmanagedVerb });

        Assert.Empty(result);
    }

    /// <summary>
    /// The content root is decided like Umbraco does it, on the path <c>-1</c>, for unmanaged verbs.
    /// </summary>
    [Fact]
    public async Task AuthorizeRootAccessAsync_UnmanagedVerbNotGrantedNatively_IsDenied()
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithContentStartNode(userKey, Umbraco.Cms.Core.Constants.System.Root);
        StubResolverReturnsNothing(userKey);
        StubNativePermissions(user, Umbraco.Cms.Core.Constants.System.RootString, []);

        var result = await _sut.AuthorizeRootAccessAsync(user, new HashSet<string> { UnmanagedVerb });

        Assert.Equal(ContentAuthorizationStatus.UnauthorizedMissingPermissionAccess, result);
    }

    /// <summary>
    /// The recycle bin is decided like Umbraco does it, on the path <c>-20</c>, for unmanaged verbs.
    /// </summary>
    [Fact]
    public async Task AuthorizeBinAccessAsync_UnmanagedVerbNotGrantedNatively_IsDenied()
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithContentStartNode(userKey, Umbraco.Cms.Core.Constants.System.Root);
        StubResolverReturnsNothing(userKey);
        StubNativePermissions(user, Umbraco.Cms.Core.Constants.System.RecycleBinContentString, []);

        var result = await _sut.AuthorizeBinAccessAsync(user, new HashSet<string> { UnmanagedVerb });

        Assert.Equal(ContentAuthorizationStatus.UnauthorizedMissingPermissionAccess, result);
    }

    /// <summary>
    /// The content root grants an unmanaged verb when Umbraco's own permissions do.
    /// </summary>
    [Fact]
    public async Task AuthorizeRootAccessAsync_UnmanagedVerbGrantedNatively_IsAllowed()
    {
        var userKey = Guid.NewGuid();
        var user = StubUserWithContentStartNode(userKey, Umbraco.Cms.Core.Constants.System.Root);
        StubResolverReturnsNothing(userKey);
        StubNativePermissions(user, Umbraco.Cms.Core.Constants.System.RootString, [UnmanagedVerb]);

        var result = await _sut.AuthorizeRootAccessAsync(user, new HashSet<string> { UnmanagedVerb });

        Assert.Equal(ContentAuthorizationStatus.Success, result);
    }

    // ─── Helpers ──────────────────────────────────────────────────────────────

    /// <summary>
    /// Makes the entity service resolve one document with the given id, key and path.
    /// </summary>
    /// <param name="id">The document id.</param>
    /// <param name="key">The document key.</param>
    /// <param name="path">The document's materialised path.</param>
    private void StubSingleNode(int id, Guid key, string path)
    {
        var entity = StubEntity(id, key);
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns([new TreeEntityPath { Id = id, Key = key, Path = path }]);
        _entityService
            .GetAll(UmbracoObjectTypes.Document, Arg.Any<int[]>())
            .Returns([entity]);
    }

    /// <summary>
    /// Makes the resolver behave like the real one for unmanaged verbs: it answers for none of them.
    /// </summary>
    /// <param name="userKey">The user key.</param>
    private void StubResolverReturnsNothing(Guid userKey) =>
        _permissionService
            .ResolveAllAsync(userKey, Arg.Any<Guid>(), Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>());

    /// <summary>
    /// Makes the resolver allow the given managed verb at the node.
    /// </summary>
    /// <param name="userKey">The user key.</param>
    /// <param name="nodeKey">The node key.</param>
    /// <param name="verb">The managed verb to allow.</param>
    private void StubResolverAllows(Guid userKey, Guid nodeKey, string verb) =>
        _permissionService
            .ResolveAllAsync(userKey, nodeKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>
            {
                [verb] = new(verb, IsAllowed: true, IsExplicit: true, Reasoning: []),
            });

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
    /// Creates Umbraco's own (internal) document tree permission filter, wired to the system under test and
    /// to a backoffice security accessor whose current user is <paramref name="user"/>.
    /// </summary>
    /// <remarks>
    /// The filter is internal to <c>Umbraco.Cms.Api.Management</c>, so it is created by reflection. Using the
    /// real filter — rather than re-stating its logic — is what makes the issue #64 tests meaningful.
    /// </remarks>
    /// <param name="user">The user the filter treats as the current backoffice user.</param>
    /// <returns>The Umbraco document tree permission filter.</returns>
    private IDocumentPermissionFilterService CreateUmbracoDocumentTreeFilter(IUser user)
    {
        var security = Substitute.For<IBackOfficeSecurity>();
        security.CurrentUser.Returns(user);
        var securityAccessor = Substitute.For<IBackOfficeSecurityAccessor>();
        securityAccessor.BackOfficeSecurity.Returns(security);

        var filterType = typeof(IDocumentPermissionFilterService).Assembly.GetType(
            "Umbraco.Cms.Api.Management.Services.PermissionFilter.DocumentPermissionFilterService",
            throwOnError: true)!;

        return (IDocumentPermissionFilterService)Activator.CreateInstance(filterType, securityAccessor, _sut)!;
    }

    /// <summary>
    /// Creates a user substitute with the given key.
    /// </summary>
    /// <param name="key">The user's key.</param>
    /// <returns>The user substitute.</returns>
    private static IUser StubUser(Guid key)
    {
        var user = Substitute.For<IUser>();
        user.Key.Returns(key);
        return user;
    }

    /// <summary>
    /// Creates a user whose single group has the given content start node.
    /// </summary>
    /// <param name="key">The user key.</param>
    /// <param name="startContentId">The group's content start node id; <c>-1</c> is the content root.</param>
    /// <returns>The substitute user.</returns>
    private static IUser StubUserWithContentStartNode(Guid key, int startContentId)
    {
        var group = Substitute.For<IReadOnlyUserGroup>();
        group.StartContentId.Returns(startContentId);
        var user = StubUser(key);
        user.Groups.Returns([group]);
        user.StartContentIds.Returns([]);
        return user;
    }

    /// <summary>
    /// Creates a document entity substitute with the given id and key.
    /// </summary>
    /// <param name="id">The entity's integer id.</param>
    /// <param name="key">The entity's key.</param>
    /// <returns>The entity substitute.</returns>
    private static IEntitySlim StubEntity(int id, Guid key)
    {
        var entity = Substitute.For<IEntitySlim>();
        entity.Id.Returns(id);
        entity.Key.Returns(key);
        return entity;
    }
}
