using Microsoft.AspNetCore.Mvc;
using NSubstitute;
using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Controllers;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Services.StartNodes;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests the HTTP-level contract of <see cref="AdvancedPermissionsEffectiveController"/>.
/// These tests specifically cover the "unknown node key" contract: the backoffice may
/// query this endpoint with transient keys (e.g. drafts that have been pre-assigned a
/// Guid but not yet saved), and the endpoint must not 404 in that case — it should
/// return 200 with an empty permissions list so the client cache doesn't enter a
/// purge-and-retry loop.
/// </summary>
public sealed class AdvancedPermissionsEffectiveControllerTests
{
    private readonly IAdvancedPermissionService _permissionService = Substitute.For<IAdvancedPermissionService>();
    private readonly IEntityService _entityService = Substitute.For<IEntityService>();
    private readonly IStartNodeAccessService _startNodes = Substitute.For<IStartNodeAccessService>();
    private readonly AdvancedPermissionsEffectiveController _sut;

    /// <summary>
    /// Initializes a new instance of the <see cref="AdvancedPermissionsEffectiveControllerTests"/> class.
    /// </summary>
    public AdvancedPermissionsEffectiveControllerTests()
    {
        _sut = new AdvancedPermissionsEffectiveController(_permissionService, _entityService, _startNodes, TestAuthorizers.AllowAll());
    }

    // ─── GetEffectiveForUser ─────────────────────────────────────────────────

    /// <summary>
    /// When the node key does not resolve to an existing content node, the endpoint
    /// must return 200 OK with an empty permissions list rather than 404. This lets
    /// the backoffice query transient draft keys (pre-save Guids) without triggering
    /// error-handling code paths.
    /// </summary>
    [Fact]
    public async Task GetEffectiveForUser_UnknownNodeKey_Returns200OkWithEmptyPermissions()
    {
        // Arrange — entityService returns no paths, meaning the node does not exist
        var userKey = Guid.NewGuid();
        var unknownNodeKey = Guid.NewGuid();
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns([]);

        // Act
        var result = await _sut.GetEffectiveForUser(CancellationToken.None, userKey, unknownNodeKey);

        // Assert — must NOT be 404; must be 200 with empty permissions list
        var ok = Assert.IsType<OkObjectResult>(result);
        var body = Assert.IsType<EffectivePermissionsResponseModel>(ok.Value);
        Assert.Equal(unknownNodeKey, body.NodeKey);
        Assert.Empty(body.Permissions);
    }

    /// <summary>
    /// Contract: when the node path can't be resolved there is nothing meaningful to
    /// ask the resolver. Skipping the call avoids pointless work and keeps the
    /// response trivially cacheable by the client.
    /// </summary>
    [Fact]
    public async Task GetEffectiveForUser_UnknownNodeKey_DoesNotCallPermissionService()
    {
        // Contract: if we can't resolve the node's path, there's nothing meaningful to
        // ask the resolver. Skipping the call avoids pointless work and makes the
        // response trivially cacheable by the client.
        var userKey = Guid.NewGuid();
        var unknownNodeKey = Guid.NewGuid();
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns([]);

        await _sut.GetEffectiveForUser(CancellationToken.None, userKey, unknownNodeKey);

        await _permissionService
            .DidNotReceive()
            .ResolveAllAsync(
                Arg.Any<Guid>(),
                Arg.Any<Guid>(),
                Arg.Any<IReadOnlyList<Guid>>(),
                Arg.Any<IEnumerable<string>?>(),
                Arg.Any<CancellationToken>());
    }

    /// <summary>
    /// Happy path: when the node exists the endpoint returns the resolver's result
    /// mapped into the response model.
    /// </summary>
    [Fact]
    public async Task GetEffectiveForUser_KnownNodeKey_Returns200OkWithResolvedPermissions()
    {
        // Arrange — entityService returns a valid single-node path, resolver returns one verb
        var userKey = Guid.NewGuid();
        var nodeKey = Guid.NewGuid();
        var entity = StubEntity(42, nodeKey);
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns([new TreeEntityPath { Id = 42, Path = "42" }]);
        _entityService
            .GetAll(UmbracoObjectTypes.Document, Arg.Any<int[]>())
            .Returns([entity]);

        var resolved = new Dictionary<string, EffectivePermission>
        {
            ["Umb.Document.Read"] = new(
                Verb: "Umb.Document.Read",
                IsAllowed: true,
                IsExplicit: true,
                Reasoning: []),
        };
        _permissionService
            .ResolveAllAsync(userKey, nodeKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(resolved);

        // Act
        var result = await _sut.GetEffectiveForUser(CancellationToken.None, userKey, nodeKey);

        // Assert
        var ok = Assert.IsType<OkObjectResult>(result);
        var body = Assert.IsType<EffectivePermissionsResponseModel>(ok.Value);
        Assert.Equal(nodeKey, body.NodeKey);
        Assert.Single(body.Permissions);
        Assert.Equal("Umb.Document.Read", body.Permissions[0].Verb);
        Assert.True(body.Permissions[0].IsAllowed);
    }

    /// <summary>
    /// A general rule that gave way to the rule for a page type comes along, so that the viewer can show it.
    /// Without one the field is null.
    /// </summary>
    [Fact]
    public async Task GetEffectiveForUser_ReportsTheRuleThatGaveWay()
    {
        var userKey = Guid.NewGuid();
        var nodeKey = Guid.NewGuid();
        var homeKey = Guid.NewGuid();
        var typeKey = Guid.NewGuid();
        var entity = StubEntity(42, nodeKey);
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns([new TreeEntityPath { Id = 42, Path = "42" }]);
        _entityService
            .GetAll(UmbracoObjectTypes.Document, Arg.Any<int[]>())
            .Returns([entity]);
        var resolved = new Dictionary<string, EffectivePermission>
        {
            ["Umb.Document.Delete"] = new("Umb.Document.Delete", IsAllowed: true, IsExplicit: false, Reasoning: [])
            {
                GaveWayReasoning =
                [
                    new PermissionReasoning("editors", PermissionState.Deny, false, homeKey, PermissionScope.ThisNodeAndDescendants, false)
                    {
                        ContentTypeKey = typeKey,
                    },
                ],
            },
            ["Umb.Document.Read"] = new("Umb.Document.Read", IsAllowed: true, IsExplicit: false, Reasoning: []),
        };
        _permissionService
            .ResolveAllAsync(userKey, nodeKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(resolved);

        var result = await _sut.GetEffectiveForUser(CancellationToken.None, userKey, nodeKey);

        var body = Assert.IsType<EffectivePermissionsResponseModel>(Assert.IsType<OkObjectResult>(result).Value);
        var gaveWay = Assert.Single(body.Permissions.Single(p => p.Verb == "Umb.Document.Delete").GaveWayReasoning!);
        Assert.Equal(
            ("editors", "Deny", homeKey, (Guid?)typeKey),
            (gaveWay.ContributingRole, gaveWay.State, gaveWay.SourceNodeKey, gaveWay.ContentTypeKey));
        Assert.Null(body.Permissions.Single(p => p.Verb == "Umb.Document.Read").GaveWayReasoning);
    }

    // ─── GetEffectiveForRole ─────────────────────────────────────────────────

    /// <summary>
    /// By-role variant of the unknown-node contract — must also return 200 OK with an
    /// empty permissions list instead of 404.
    /// </summary>
    [Fact]
    public async Task GetEffectiveForRole_UnknownNodeKey_Returns200OkWithEmptyPermissions()
    {
        var unknownNodeKey = Guid.NewGuid();
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns([]);

        var result = await _sut.GetEffectiveForRole(CancellationToken.None, "admin", unknownNodeKey);

        var ok = Assert.IsType<OkObjectResult>(result);
        var body = Assert.IsType<EffectivePermissionsResponseModel>(ok.Value);
        Assert.Equal(unknownNodeKey, body.NodeKey);
        Assert.Empty(body.Permissions);
    }

    /// <summary>
    /// By-role variant: when the node can't be resolved, the resolver must not be
    /// invoked.
    /// </summary>
    [Fact]
    public async Task GetEffectiveForRole_UnknownNodeKey_DoesNotCallPermissionService()
    {
        var unknownNodeKey = Guid.NewGuid();
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns([]);

        await _sut.GetEffectiveForRole(CancellationToken.None, "admin", unknownNodeKey);

        await _permissionService
            .DidNotReceive()
            .ResolveForRoleAsync(
                Arg.Any<string>(),
                Arg.Any<Guid>(),
                Arg.Any<IReadOnlyList<Guid>>(),
                Arg.Any<IEnumerable<string>?>(),
                Arg.Any<CancellationToken>());
    }

    // ─── Start node access (issue #66) ───────────────────────────────────────

    /// <summary>An unknown node is reported as not visible.</summary>
    [Fact]
    public async Task GetEffectiveForUser_UnknownNode_StartNodeAccessIsNotVisible()
    {
        _entityService.GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>()).Returns([]);

        var ok = Assert.IsType<OkObjectResult>(await _sut.GetEffectiveForUser(CancellationToken.None, Guid.NewGuid(), Guid.NewGuid()));

        Assert.Equal("NotVisible", Assert.IsType<EffectivePermissionsResponseModel>(ok.Value).StartNodeAccess);
    }

    /// <summary>A known node carries the service's classification for the user.</summary>
    [Fact]
    public async Task GetEffectiveForUser_KnownNode_CarriesClassification()
    {
        var userKey = Guid.NewGuid();
        var nodeKey = SeedNode(42, "-1,42");
        var scope = StartNodeScope.NotApplicableFor(StartNodeTree.Content) with { State = StartNodeSubjectState.Restricted };
        _startNodes.GetScopeForUserAsync(userKey, StartNodeTree.Content).Returns(scope);
        _startNodes.Classify(scope, "-1,42").Returns(StartNodeAccess.PathOnly);

        var ok = Assert.IsType<OkObjectResult>(await _sut.GetEffectiveForUser(CancellationToken.None, userKey, nodeKey));

        Assert.Equal("PathOnly", Assert.IsType<EffectivePermissionsResponseModel>(ok.Value).StartNodeAccess);
    }

    /// <summary>Review focus 4: an unknown user is never shown as blocked.</summary>
    [Fact]
    public async Task GetEffectiveForUser_UnknownUser_IsAccessible()
    {
        var nodeKey = SeedNode(42, "-1,42");
        _startNodes.GetScopeForUserAsync(Arg.Any<Guid>(), StartNodeTree.Content).Returns((StartNodeScope?)null);

        var ok = Assert.IsType<OkObjectResult>(await _sut.GetEffectiveForUser(CancellationToken.None, Guid.NewGuid(), nodeKey));

        Assert.Equal("Accessible", Assert.IsType<EffectivePermissionsResponseModel>(ok.Value).StartNodeAccess);
    }

    /// <summary>Role mode uses the group's own snapshot.</summary>
    [Fact]
    public async Task GetEffectiveForRole_KnownNode_CarriesClassification()
    {
        var nodeKey = SeedNode(42, "-1,42");
        var scope = StartNodeScope.NotApplicableFor(StartNodeTree.Content) with { State = StartNodeSubjectState.Restricted };
        _startNodes.GetScopeForUserGroupAsync("editors", StartNodeTree.Content).Returns(scope);
        _startNodes.Classify(scope, "-1,42").Returns(StartNodeAccess.NotVisible);

        var ok = Assert.IsType<OkObjectResult>(await _sut.GetEffectiveForRole(CancellationToken.None, "editors", nodeKey));

        Assert.Equal("NotVisible", Assert.IsType<EffectivePermissionsResponseModel>(ok.Value).StartNodeAccess);
    }

    /// <summary>
    /// The node's path is read once per row: the path used to resolve the permissions is reused to
    /// classify the node against the subject's start nodes.
    /// </summary>
    [Fact]
    public async Task GetEffectiveForUser_KnownNode_ReadsNodePathOnce()
    {
        var userKey = Guid.NewGuid();
        var nodeKey = SeedNode(42, "-1,42");
        var scope = StartNodeScope.NotApplicableFor(StartNodeTree.Content) with { State = StartNodeSubjectState.Restricted };
        _startNodes.GetScopeForUserAsync(userKey, StartNodeTree.Content).Returns(scope);

        await _sut.GetEffectiveForUser(CancellationToken.None, userKey, nodeKey);

        _entityService.Received(1).GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>());
    }

    /// <summary>The by-role variant reads the node's path once as well.</summary>
    [Fact]
    public async Task GetEffectiveForRole_KnownNode_ReadsNodePathOnce()
    {
        var nodeKey = SeedNode(42, "-1,42");
        _startNodes.GetScopeForUserGroupAsync("editors", StartNodeTree.Content)
            .Returns(StartNodeScope.NotApplicableFor(StartNodeTree.Content));

        await _sut.GetEffectiveForRole(CancellationToken.None, "editors", nodeKey);

        _entityService.Received(1).GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>());
    }

    // ─── Document Blueprint access (issue #69) ───────────────────────────────

    /// <summary>
    /// Creating a blueprint also needs blueprint start-node access, so a user's response carries
    /// their Document Blueprint access state.
    /// </summary>
    [Fact]
    public async Task GetEffectiveForUser_KnownNode_CarriesDocumentBlueprintAccess()
    {
        var userKey = Guid.NewGuid();
        var nodeKey = SeedNode(42, "-1,42");
        _startNodes.GetScopeForUserAsync(userKey, StartNodeTree.DocumentBlueprint)
            .Returns(StartNodeScope.NotApplicableFor(StartNodeTree.DocumentBlueprint) with { State = StartNodeSubjectState.NoAccess });

        var ok = Assert.IsType<OkObjectResult>(await _sut.GetEffectiveForUser(CancellationToken.None, userKey, nodeKey));

        Assert.Equal("NoAccess", Assert.IsType<EffectivePermissionsResponseModel>(ok.Value).DocumentBlueprintAccess);
    }

    /// <summary>Role mode carries the group's own Document Blueprint access.</summary>
    [Fact]
    public async Task GetEffectiveForRole_KnownNode_CarriesDocumentBlueprintAccess()
    {
        var nodeKey = SeedNode(42, "-1,42");
        _startNodes.GetScopeForUserGroupAsync("editors", StartNodeTree.DocumentBlueprint)
            .Returns(StartNodeScope.NotApplicableFor(StartNodeTree.DocumentBlueprint) with { State = StartNodeSubjectState.RootAccess });

        var ok = Assert.IsType<OkObjectResult>(await _sut.GetEffectiveForRole(CancellationToken.None, "editors", nodeKey));

        Assert.Equal("RootAccess", Assert.IsType<EffectivePermissionsResponseModel>(ok.Value).DocumentBlueprintAccess);
    }

    /// <summary>An unknown subject reports no blueprint access state, so the viewer shows no warning it could not verify.</summary>
    [Fact]
    public async Task GetEffectiveForUser_UnknownUser_DocumentBlueprintAccessIsNull()
    {
        var nodeKey = SeedNode(42, "-1,42");
        _startNodes.GetScopeForUserAsync(Arg.Any<Guid>(), Arg.Any<StartNodeTree>()).Returns((StartNodeScope?)null);

        var ok = Assert.IsType<OkObjectResult>(await _sut.GetEffectiveForUser(CancellationToken.None, Guid.NewGuid(), nodeKey));

        Assert.Null(Assert.IsType<EffectivePermissionsResponseModel>(ok.Value).DocumentBlueprintAccess);
    }

    /// <summary>Seeds one known node into the entity service and an empty resolver answer.</summary>
    /// <param name="id">The node id.</param>
    /// <param name="path">The node path.</param>
    /// <returns>The node key.</returns>
    private Guid SeedNode(int id, string path)
    {
        var nodeKey = Guid.NewGuid();
        // Build the stub entity first: configuring a substitute inside a .Returns(...) argument
        // corrupts NSubstitute's last-call tracking.
        var entity = Substitute.For<IEntitySlim>();
        entity.Id.Returns(id);
        entity.Key.Returns(nodeKey);
        _entityService.GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns([new TreeEntityPath { Id = id, Key = nodeKey, Path = path }]);
        _entityService.GetAll(UmbracoObjectTypes.Document, Arg.Any<int[]>()).Returns([entity]);
        _permissionService
            .ResolveAllAsync(Arg.Any<Guid>(), nodeKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>());
        _permissionService
            .ResolveForRoleAsync(Arg.Any<string>(), nodeKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>());
        return nodeKey;
    }

    // ─── Helpers ─────────────────────────────────────────────────────────────

    private static IEntitySlim StubEntity(int id, Guid key)
    {
        var e = Substitute.For<IEntitySlim>();
        e.Id.Returns(id);
        e.Key.Returns(key);
        return e;
    }
}
