using Microsoft.Extensions.Logging;
using NSubstitute;
using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Events;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Models.ServerEvents;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Core.Services;
using Umbraco.Community.AdvancedPermissions.ServerEvents;
using Umbraco.Community.AdvancedPermissions.Services;
using static Umbraco.Community.AdvancedPermissions.Abstractions.Constants.AdvancedPermissionsConstants;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests the server-event access filters that keep Umbraco's document, Library element and Library folder
/// events away from users whose effective Read is denied on the node the event concerns (issue #70).
/// </summary>
/// <remarks>
/// The filters run on top of Umbraco's own start-node filters: Umbraco delivers an event only to users
/// every filter for its source lets through. The real resolution stack is used here - the real resolver
/// and the real node-permission services over substituted repositories - so deny, allow, inheritance and
/// group defaults are decided exactly as they are everywhere else in the package.
/// </remarks>
public sealed class ReadPermissionServerEventAccessFilterTests
{
    private const string Editors = "editors";

    private const int RootFolderId = 1001;
    private const int ChildFolderId = 1002;
    private const int TargetId = 1003;

    private static readonly Guid RootFolderKey = Guid.NewGuid();
    private static readonly Guid ChildFolderKey = Guid.NewGuid();
    private static readonly Guid TargetKey = Guid.NewGuid();

    private static readonly string TargetPath = $"-1,{RootFolderId},{ChildFolderId},{TargetId}";

    private readonly IAdvancedPermissionRepository _contentRepository = Substitute.For<IAdvancedPermissionRepository>();
    private readonly IElementPermissionRepository _elementRepository = Substitute.For<IElementPermissionRepository>();
    private readonly IUserService _userService = Substitute.For<IUserService>();
    private readonly IEntityService _entityService = Substitute.For<IEntityService>();

    private readonly List<AdvancedPermissionEntry> _contentEntries = [];
    private readonly List<AdvancedPermissionEntry> _elementEntries = [];

    private readonly DocumentReadServerEventAccessFilter _documentFilter;
    private readonly ElementReadServerEventAccessFilter _elementFilter;

    /// <summary>
    /// Builds both filters over the real resolution stack, with every node of the test tree existing.
    /// </summary>
    public ReadPermissionServerEventAccessFilterTests()
    {
        _contentRepository
            .GetByRoleAsync(Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(call => _contentEntries.Where(e => e.RoleAlias == call.Arg<string>()).ToList());
        _elementRepository
            .GetByRoleAsync(Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(call => _elementEntries.Where(e => e.RoleAlias == call.Arg<string>()).ToList());

        StubExistingNodes((RootFolderId, RootFolderKey), (ChildFolderId, ChildFolderKey), (TargetId, TargetKey));

        var resolver = new PermissionResolver();
        var contentService = new AdvancedPermissionService(
            _contentRepository,
            resolver,
            _userService,
            new AdvancedPermissionCache(AppCaches.NoCache),
            Substitute.For<IEventAggregator>(),
            Substitute.For<ILogger<AdvancedPermissionService>>());
        var elementService = new ElementNodePermissionService(
            _elementRepository,
            resolver,
            _userService,
            new ElementPermissionCache(AppCaches.NoCache),
            Substitute.For<IEventAggregator>(),
            Substitute.For<ILogger<ElementNodePermissionService>>());

        _documentFilter = new DocumentReadServerEventAccessFilter(contentService, _entityService);
        _elementFilter = new ElementReadServerEventAccessFilter(elementService, _entityService);
    }

    // ─── Which sources are filtered ──────────────────────────────────────────

    /// <summary>
    /// The document filter claims only Umbraco's document source. Umbraco applies a filter only to the
    /// sources it claims, so every other source - media, members, this package's own - passes through it
    /// untouched.
    /// </summary>
    [Fact]
    public void DocumentFilter_FiltersOnlyTheDocumentSource()
    {
        Assert.Equal([Constants.ServerEvents.EventSource.Document], _documentFilter.FilteredEventSources);
    }

    /// <summary>
    /// The Library filter claims Umbraco's element and element-folder sources and nothing else. Both share
    /// one tree and one permission store, so one filter serves both.
    /// </summary>
    [Fact]
    public void ElementFilter_FiltersOnlyTheElementAndElementFolderSources()
    {
        Assert.Equal(
            [Constants.ServerEvents.EventSource.Element, Constants.ServerEvents.EventSource.ElementContainer],
            _elementFilter.FilteredEventSources);
    }

    // ─── Documents ───────────────────────────────────────────────────────────

    /// <summary>An event for a document the user is denied Read on is not delivered.</summary>
    [Fact]
    public async Task Document_ReadDeniedOnTheNode_IsNotDelivered()
    {
        var user = StubUser(Editors);
        _contentEntries.Add(Entry(VirtualRootNodeKey, Editors, VerbRead, PermissionState.Allow));
        _contentEntries.Add(Entry(TargetKey, Editors, VerbRead, PermissionState.Deny));

        Assert.False(await _documentFilter.HasAccessAsync(user, Context(TargetPath)));
    }

    /// <summary>An event for a document the user is allowed Read on is delivered.</summary>
    [Fact]
    public async Task Document_ReadAllowedOnTheNode_IsDelivered()
    {
        var user = StubUser(Editors);
        _contentEntries.Add(Entry(TargetKey, Editors, VerbRead, PermissionState.Allow));

        Assert.True(await _documentFilter.HasAccessAsync(user, Context(TargetPath)));
    }

    /// <summary>A Read deny on an ancestor is inherited by the document beneath it.</summary>
    [Fact]
    public async Task Document_ReadDeniedOnAnAncestor_IsNotDelivered()
    {
        var user = StubUser(Editors);
        _contentEntries.Add(Entry(VirtualRootNodeKey, Editors, VerbRead, PermissionState.Allow));
        _contentEntries.Add(Entry(RootFolderKey, Editors, VerbRead, PermissionState.Deny));

        Assert.False(await _documentFilter.HasAccessAsync(user, Context(TargetPath)));
    }

    /// <summary>
    /// A user with no entries on any node is decided by the group defaults alone, which grant Read, so the
    /// event reaches them exactly as it did before the filter existed.
    /// </summary>
    [Fact]
    public async Task Document_NoNodeEntries_GroupDefaultsAllowRead_IsDelivered()
    {
        var user = StubUser(Editors);
        _contentEntries.Add(Entry(VirtualRootNodeKey, Editors, VerbRead, PermissionState.Allow));

        Assert.True(await _documentFilter.HasAccessAsync(user, Context(TargetPath)));
    }

    /// <summary>The decision is per user: a deny for one group does not hide the event from another.</summary>
    [Fact]
    public async Task Document_DenyForOneGroup_DoesNotAffectAUserInAnotherGroup()
    {
        var denied = StubUser(Editors);
        var other = StubUser("writers");
        _contentEntries.Add(Entry(VirtualRootNodeKey, Editors, VerbRead, PermissionState.Allow));
        _contentEntries.Add(Entry(VirtualRootNodeKey, "writers", VerbRead, PermissionState.Allow));
        _contentEntries.Add(Entry(TargetKey, Editors, VerbRead, PermissionState.Deny));

        var context = Context(TargetPath);

        Assert.False(await _documentFilter.HasAccessAsync(denied, context));
        Assert.True(await _documentFilter.HasAccessAsync(other, context));
    }

    /// <summary>
    /// A deny on another verb leaves Read alone: only Read decides who hears about a node.
    /// </summary>
    [Fact]
    public async Task Document_DenyOnAnotherVerb_IsDelivered()
    {
        var user = StubUser(Editors);
        _contentEntries.Add(Entry(VirtualRootNodeKey, Editors, VerbRead, PermissionState.Allow));
        _contentEntries.Add(Entry(TargetKey, Editors, VerbDelete, PermissionState.Deny));

        Assert.True(await _documentFilter.HasAccessAsync(user, Context(TargetPath)));
    }

    // ─── Library elements and folders ────────────────────────────────────────

    /// <summary>
    /// A Read deny on a Library folder - stored against the canonical <c>Umb.Element.Read</c> verb - hides
    /// events for the elements inside it.
    /// </summary>
    [Fact]
    public async Task Element_ReadDeniedOnTheFolderAbove_IsNotDelivered()
    {
        var user = StubUser(Editors);
        _elementEntries.Add(Entry(VirtualRootNodeKey, Editors, VerbElementRead, PermissionState.Allow));
        _elementEntries.Add(Entry(ChildFolderKey, Editors, VerbElementRead, PermissionState.Deny));

        Assert.False(await _elementFilter.HasAccessAsync(user, Context(TargetPath)));
    }

    /// <summary>A Read deny on the folder itself hides the folder's own events.</summary>
    [Fact]
    public async Task ElementFolder_ReadDeniedOnTheFolder_IsNotDelivered()
    {
        var user = StubUser(Editors);
        _elementEntries.Add(Entry(VirtualRootNodeKey, Editors, VerbElementRead, PermissionState.Allow));
        _elementEntries.Add(Entry(ChildFolderKey, Editors, VerbElementRead, PermissionState.Deny));

        Assert.False(await _elementFilter.HasAccessAsync(user, Context($"-1,{RootFolderId},{ChildFolderId}")));
    }

    /// <summary>An event for an element the user is allowed Read on is delivered.</summary>
    [Fact]
    public async Task Element_ReadAllowed_IsDelivered()
    {
        var user = StubUser(Editors);
        _elementEntries.Add(Entry(VirtualRootNodeKey, Editors, VerbElementRead, PermissionState.Allow));

        Assert.True(await _elementFilter.HasAccessAsync(user, Context(TargetPath)));
    }

    /// <summary>
    /// Library and content permissions are separate stores: a content Read deny on the same key does not
    /// hide a Library event, and the Library filter reads only the element store.
    /// </summary>
    [Fact]
    public async Task Element_ContentDenyOnTheSameKey_IsIgnored()
    {
        var user = StubUser(Editors);
        _elementEntries.Add(Entry(VirtualRootNodeKey, Editors, VerbElementRead, PermissionState.Allow));
        _contentEntries.Add(Entry(TargetKey, Editors, VerbRead, PermissionState.Deny));

        Assert.True(await _elementFilter.HasAccessAsync(user, Context(TargetPath)));
    }

    // ─── Paths that do not resolve fully ─────────────────────────────────────

    /// <summary>
    /// A permanently deleted node no longer exists, so it is judged by its nearest surviving ancestor: a
    /// Read deny there still hides the delete event.
    /// </summary>
    [Fact]
    public async Task DeletedNode_IsJudgedByItsNearestSurvivingAncestor()
    {
        var user = StubUser(Editors);
        StubExistingNodes((RootFolderId, RootFolderKey), (ChildFolderId, ChildFolderKey));
        _contentEntries.Add(Entry(VirtualRootNodeKey, Editors, VerbRead, PermissionState.Allow));
        _contentEntries.Add(Entry(ChildFolderKey, Editors, VerbRead, PermissionState.Deny));

        Assert.False(await _documentFilter.HasAccessAsync(user, Context(TargetPath)));
    }

    /// <summary>
    /// When nothing on the path exists any more (a node deleted from the recycle bin), the group defaults
    /// decide, as they do for every other recycle bin check in the package.
    /// </summary>
    /// <param name="defaultState">The group default for Read.</param>
    /// <param name="expected">Whether the event is delivered.</param>
    [Theory]
    [InlineData(PermissionState.Allow, true)]
    [InlineData(PermissionState.Deny, false)]
    public async Task NothingOnThePathExists_GroupDefaultsDecide(PermissionState defaultState, bool expected)
    {
        var user = StubUser(Editors);
        StubExistingNodes();
        _contentEntries.Add(Entry(VirtualRootNodeKey, Editors, VerbRead, defaultState));

        Assert.Equal(expected, await _documentFilter.HasAccessAsync(user, Context($"-1,{Constants.System.RecycleBinContent},{TargetId}")));
    }

    /// <summary>
    /// Without a path there is nothing to resolve. Umbraco's own start-node filter already refuses such an
    /// event, so this filter does not decide it a second time.
    /// </summary>
    /// <param name="path">The missing or empty path.</param>
    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("  ")]
    public async Task MissingPath_IsLeftToUmbracosOwnFilter(string? path)
    {
        var user = StubUser(Editors);

        Assert.True(await _documentFilter.HasAccessAsync(user, Context(path)));
        _entityService.DidNotReceiveWithAnyArgs().GetAll(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<int[]>());
    }

    // ─── Cost ────────────────────────────────────────────────────────────────

    /// <summary>
    /// Umbraco asks the filter once per connected user for the same event. The path is turned into node
    /// keys once per event, not once per user.
    /// </summary>
    [Fact]
    public async Task ThePathIsResolvedOncePerEvent_NotOncePerUser()
    {
        _contentEntries.Add(Entry(VirtualRootNodeKey, Editors, VerbRead, PermissionState.Allow));
        var context = Context(TargetPath);

        for (var i = 0; i < 5; i++)
        {
            await _documentFilter.HasAccessAsync(StubUser(Editors), context);
        }

        _entityService.ReceivedWithAnyArgs(1).GetAll(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<int[]>());
    }

    /// <summary>
    /// The document filter maps ids in the document tree, the Library filter in the element tree, which
    /// holds both elements and folders.
    /// </summary>
    [Fact]
    public async Task EachFilter_MapsIdsInItsOwnTree()
    {
        _contentEntries.Add(Entry(VirtualRootNodeKey, Editors, VerbRead, PermissionState.Allow));
        _elementEntries.Add(Entry(VirtualRootNodeKey, Editors, VerbElementRead, PermissionState.Allow));
        var user = StubUser(Editors);

        await _documentFilter.HasAccessAsync(user, Context(TargetPath));
        await _elementFilter.HasAccessAsync(user, Context(TargetPath));

        _entityService.Received(1).GetAll(
            Arg.Is<IEnumerable<UmbracoObjectTypes>>(types => types.SequenceEqual(new[] { UmbracoObjectTypes.Document })),
            Arg.Any<int[]>());
        _entityService.Received(1).GetAll(
            Arg.Is<IEnumerable<UmbracoObjectTypes>>(types =>
                types.SequenceEqual(new[] { UmbracoObjectTypes.Element, UmbracoObjectTypes.ElementContainer })),
            Arg.Any<int[]>());
    }

    // ─── Helpers ─────────────────────────────────────────────────────────────

    /// <summary>
    /// Makes the entity service report the given nodes as existing; any other id does not exist.
    /// </summary>
    /// <param name="nodes">The id and key of each existing node.</param>
    private void StubExistingNodes(params (int Id, Guid Key)[] nodes)
    {
        _entityService
            .GetAll(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<int[]>())
            .Returns(call =>
            {
                var ids = call.Arg<int[]>();
                return nodes
                    .Where(n => ids.Contains(n.Id))
                    .Select(n =>
                    {
                        var entity = Substitute.For<IEntitySlim>();
                        entity.Id.Returns(n.Id);
                        entity.Key.Returns(n.Key);
                        return entity;
                    })
                    .ToList();
            });
    }

    /// <summary>
    /// Creates a user in the given groups and makes the user service return them.
    /// </summary>
    /// <param name="groupAliases">The aliases of the user's groups.</param>
    /// <returns>The substitute user.</returns>
    private IUser StubUser(params string[] groupAliases)
    {
        var key = Guid.NewGuid();
        var user = Substitute.For<IUser>();
        user.Key.Returns(key);
        var groups = groupAliases.Select(alias =>
        {
            var group = Substitute.For<IReadOnlyUserGroup>();
            group.Alias.Returns(alias);
            return group;
        }).ToArray<IReadOnlyUserGroup>();
        user.Groups.Returns(groups);
        _userService.GetAsync(key).Returns(Task.FromResult<IUser?>(user));
        return user;
    }

    /// <summary>
    /// Creates a permission entry with descendant scope.
    /// </summary>
    /// <param name="nodeKey">The node the entry sits on.</param>
    /// <param name="role">The user group alias.</param>
    /// <param name="verb">The verb.</param>
    /// <param name="state">Allow or Deny.</param>
    /// <returns>The entry.</returns>
    private static AdvancedPermissionEntry Entry(Guid nodeKey, string role, string verb, PermissionState state) =>
        new(Guid.NewGuid(), nodeKey, role, verb, state, PermissionScope.ThisNodeAndDescendants);

    /// <summary>
    /// Creates the routing context Umbraco passes for an event.
    /// </summary>
    /// <param name="path">The entity's tree path.</param>
    /// <returns>The routing context.</returns>
    private static ServerEventRoutingContext Context(string? path) => new() { EntityPath = path };
}
