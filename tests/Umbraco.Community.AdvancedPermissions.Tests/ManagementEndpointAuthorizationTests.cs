using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Infrastructure;
using NSubstitute;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Persistence.Querying;
using Umbraco.Cms.Core.Security;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Controllers;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Core.Interfaces;
using Umbraco.Community.AdvancedPermissions.Core.Models;
using Umbraco.Community.AdvancedPermissions.Security;
using Umbraco.Community.AdvancedPermissions.Services.StartNodes;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests that every management endpoint asks <see cref="IPermissionManagementAuthorizer"/> before it
/// changes or reveals anything, and refuses with <c>403 Forbidden</c> — without touching the store —
/// when the answer is no.
/// </summary>
/// <remarks>
/// Users-section access used to be the only gate, so any Users-section user could change any group's
/// permissions, on any node, including the administrators' group and <c>$everyone</c>. Umbraco itself only
/// lets a non-admin change groups they belong to, within their own start nodes. These tests pin that the
/// endpoints apply the authorizer; <see cref="PermissionManagementAuthorizerTests"/> pins the rules.
/// </remarks>
public sealed class ManagementEndpointAuthorizationTests
{
    private static readonly Guid NodeKey = Guid.Parse("11111111-1111-1111-1111-111111111111");
    private static readonly Guid ContentTypeKey = Guid.Parse("22222222-2222-2222-2222-222222222222");
    private static readonly SavePermissionEntryItem ReadAllow = new("Umb.Document.Read", "Allow", "ThisNodeOnly");
    private static readonly SavePermissionEntryItem CreateOfTypeAllow = new("Umb.Document.CreateOfType", "Allow", "ThisNodeOnly");
    private static readonly SavePermissionEntryItem ElementReadAllow = new("Umb.Element.Read", "Allow", "ThisNodeOnly");

    private readonly IAdvancedPermissionService _permissionService = Substitute.For<IAdvancedPermissionService>();
    private readonly IElementNodePermissionService _elementService = Substitute.For<IElementNodePermissionService>();
    private readonly IDocTypePermissionService _docTypeService = Substitute.For<IDocTypePermissionService>();
    private readonly IEntityService _entityService = Substitute.For<IEntityService>();
    private readonly IStartNodeAccessService _startNodes = Substitute.For<IStartNodeAccessService>();
    private readonly IUserService _userService = Substitute.For<IUserService>();
    private readonly IPermissionManagementAuthorizer _authorizer = TestAuthorizers.AllowAll();

    // ─── Content permission writes ────────────────────────────────────────────

    /// <summary>Saving entries for a group the caller may not change is refused and nothing is written.</summary>
    [Fact]
    public async Task SavePermissions_RoleNotManageable_Is403AndWritesNothing()
    {
        _authorizer.CanManageRole("editor").Returns(false);

        var result = await PermissionController().SavePermissions(
            new SavePermissionsRequestModel(NodeKey, "editor", [ReadAllow]),
            CancellationToken.None);

        AssertForbidden(result);
        Assert.Empty(_permissionService.ReceivedCalls());
    }

    /// <summary>Saving entries on a node outside the caller's start nodes is refused and nothing is written.</summary>
    [Fact]
    public async Task SavePermissions_NodeNotManageable_Is403AndWritesNothing()
    {
        _authorizer.CanManageNode(NodeKey).Returns(false);

        var result = await PermissionController().SavePermissions(
            new SavePermissionsRequestModel(NodeKey, "editor", [ReadAllow]),
            CancellationToken.None);

        AssertForbidden(result);
        Assert.Empty(_permissionService.ReceivedCalls());
    }

    /// <summary>
    /// A batch is all or nothing: one pair the caller may not change refuses the whole batch, so a forbidden
    /// pair cannot be smuggled in next to an allowed one.
    /// </summary>
    [Fact]
    public async Task BatchSavePermissions_OnePairNotManageable_Is403AndWritesNothing()
    {
        _authorizer.CanManageRole(Umbraco.Cms.Core.Constants.Security.AdminGroupAlias).Returns(false);

        var result = await PermissionController().BatchSavePermissions(
            new BatchSavePermissionsRequestModel(
            [
                new BatchSavePermissionsNode(NodeKey, "editor", [ReadAllow]),
                new BatchSavePermissionsNode(NodeKey, Umbraco.Cms.Core.Constants.Security.AdminGroupAlias, []),
            ]),
            CancellationToken.None);

        AssertForbidden(result);
        Assert.Empty(_permissionService.ReceivedCalls());
    }

    /// <summary>A batch pair on a node the caller may not change refuses the whole batch.</summary>
    [Fact]
    public async Task BatchSavePermissions_OneNodeNotManageable_Is403AndWritesNothing()
    {
        var outside = Guid.NewGuid();
        _authorizer.CanManageNode(outside).Returns(false);

        var result = await PermissionController().BatchSavePermissions(
            new BatchSavePermissionsRequestModel(
            [
                new BatchSavePermissionsNode(NodeKey, "editor", [ReadAllow]),
                new BatchSavePermissionsNode(outside, "editor", [ReadAllow]),
            ]),
            CancellationToken.None);

        AssertForbidden(result);
        Assert.Empty(_permissionService.ReceivedCalls());
    }

    /// <summary>Deleting an entry of a group the caller may not change is refused.</summary>
    [Fact]
    public async Task DeletePermission_RoleNotManageable_Is403AndDeletesNothing()
    {
        _authorizer.CanManageRole("editor").Returns(false);

        var result = await PermissionController().DeletePermission(CancellationToken.None, NodeKey, "editor", "Umb.Document.Read");

        AssertForbidden(result);
        Assert.Empty(_permissionService.ReceivedCalls());
    }

    /// <summary>Deleting an entry on a node the caller may not change is refused.</summary>
    [Fact]
    public async Task DeletePermission_NodeNotManageable_Is403AndDeletesNothing()
    {
        _authorizer.CanManageNode(NodeKey).Returns(false);

        var result = await PermissionController().DeletePermission(CancellationToken.None, NodeKey, "editor", "Umb.Document.Read");

        AssertForbidden(result);
        Assert.Empty(_permissionService.ReceivedCalls());
    }

    /// <summary>A permitted save still goes through, so the gate does not break the editor for those allowed.</summary>
    [Fact]
    public async Task SavePermissions_Manageable_Writes()
    {
        var result = await PermissionController().SavePermissions(
            new SavePermissionsRequestModel(NodeKey, "editor", [ReadAllow]),
            CancellationToken.None);

        Assert.IsType<OkResult>(result);
        await _permissionService.ReceivedWithAnyArgs(1).SaveEntriesAsync(default, default!, default!, default(string), default);
    }

    // ─── Doc-type permission writes ───────────────────────────────────────────

    /// <summary>Saving doc-type entries for a group the caller may not change is refused.</summary>
    [Fact]
    public async Task DocTypeSave_RoleNotManageable_Is403AndWritesNothing()
    {
        _authorizer.CanManageRole("editor").Returns(false);

        var result = await DocTypeController().Save(
            new SaveDocTypePermissionsRequestModel(NodeKey, "editor", ContentTypeKey, [CreateOfTypeAllow]),
            CancellationToken.None);

        AssertForbidden(result);
        Assert.Empty(_docTypeService.ReceivedCalls());
    }

    /// <summary>Saving doc-type entries on a node the caller may not change is refused.</summary>
    [Fact]
    public async Task DocTypeSave_NodeNotManageable_Is403AndWritesNothing()
    {
        _authorizer.CanManageNode(NodeKey).Returns(false);

        var result = await DocTypeController().Save(
            new SaveDocTypePermissionsRequestModel(NodeKey, "editor", ContentTypeKey, [CreateOfTypeAllow]),
            CancellationToken.None);

        AssertForbidden(result);
        Assert.Empty(_docTypeService.ReceivedCalls());
    }

    /// <summary>One doc-type batch triple the caller may not change refuses the whole batch.</summary>
    [Fact]
    public async Task DocTypeBatchSave_OneTripleNotManageable_Is403AndWritesNothing()
    {
        _authorizer.CanManageRole(Core.Constants.AdvancedPermissionsConstants.EveryoneRoleAlias).Returns(false);

        var result = await DocTypeController().BatchSaveDocTypePermissions(
            new BatchSaveDocTypePermissionsRequestModel(
            [
                new BatchSaveDocTypePermissionsNode(NodeKey, "editor", ContentTypeKey, [CreateOfTypeAllow]),
                new BatchSaveDocTypePermissionsNode(NodeKey, Core.Constants.AdvancedPermissionsConstants.EveryoneRoleAlias, ContentTypeKey, [CreateOfTypeAllow]),
            ]),
            CancellationToken.None);

        AssertForbidden(result);
        Assert.Empty(_docTypeService.ReceivedCalls());
    }

    // ─── Reads that reveal users ──────────────────────────────────────────────

    /// <summary>The Access Viewer may not show an admin user's access to a non-admin.</summary>
    [Fact]
    public async Task GetEffectiveForUser_UserNotViewable_Is403()
    {
        var userKey = Guid.NewGuid();
        _authorizer.CanViewUserAsync(userKey).Returns(false);

        var result = await EffectiveController().GetEffectiveForUser(CancellationToken.None, userKey, NodeKey);

        AssertForbidden(result);
        Assert.Empty(_permissionService.ReceivedCalls());
    }

    /// <summary>A user's start nodes may not be shown to a caller who may not look at that user.</summary>
    [Fact]
    public async Task GetStartNodesForUser_UserNotViewable_Is403()
    {
        var userKey = Guid.NewGuid();
        _authorizer.CanViewUserAsync(userKey).Returns(false);

        var result = await new AdvancedPermissionsStartNodesController(_startNodes, _authorizer).GetStartNodesForUser(userKey);

        AssertForbidden(result);
        await _startNodes.DidNotReceiveWithAnyArgs().GetForUserAsync(default, default);
    }

    /// <summary>The Insert Options Viewer may not audit a user the caller may not look at.</summary>
    [Fact]
    public async Task AuditForNode_UserNotViewable_Is403()
    {
        var userKey = Guid.NewGuid();
        _authorizer.CanViewUserAsync(userKey).Returns(false);

        var result = await DocTypeController().AuditForNode(CancellationToken.None, NodeKey, userKey);

        AssertForbidden(result);
        await _userService.DidNotReceiveWithAnyArgs().GetAsync(default(Guid));
    }

    // ─── Reads that reveal node names ─────────────────────────────────────────

    /// <summary>
    /// The management tree only lists nodes in the caller's start-node branch, as Umbraco's own content tree
    /// does, so node names elsewhere in the site stay hidden.
    /// </summary>
    [Fact]
    public async Task TreeGetRoot_HidesNodesOutsideTheCallersBranch()
    {
        var visible = StubEntity(Guid.NewGuid(), "-1,1000");
        var hidden = StubEntity(Guid.NewGuid(), "-1,2000");
        _entityService.GetRootEntities(UmbracoObjectTypes.Document).Returns([visible, hidden]);
        _authorizer.CanSeeNode("-1,2000").Returns(false);
        _permissionService
            .GetEntriesByNodesAndRoleAsync(Arg.Any<IEnumerable<Guid>>(), "editor", Arg.Any<CancellationToken>())
            .Returns([]);

        var result = await new AdvancedPermissionsTreeController(_permissionService, _entityService, _authorizer)
            .GetRoot(CancellationToken.None, "editor");

        var nodes = Assert.IsAssignableFrom<IReadOnlyList<TreeNodeResponseModel>>(Assert.IsType<OkObjectResult>(result).Value);
        var node = Assert.Single(nodes);
        Assert.Equal(visible.Key, node.Key);
    }

    /// <summary>Children outside the caller's branch are hidden as well.</summary>
    [Fact]
    public async Task TreeGetChildren_HidesNodesOutsideTheCallersBranch()
    {
        var parentKey = Guid.NewGuid();
        var visible = StubEntity(Guid.NewGuid(), "-1,1000,1001");
        var hidden = StubEntity(Guid.NewGuid(), "-1,1000,1002");
        _entityService.GetChildren(parentKey, UmbracoObjectTypes.Document).Returns([visible, hidden]);
        _authorizer.CanSeeNode("-1,1000,1002").Returns(false);
        _permissionService
            .GetEntriesByNodesAndRoleAsync(Arg.Any<IEnumerable<Guid>>(), "editor", Arg.Any<CancellationToken>())
            .Returns([]);

        var result = await new AdvancedPermissionsTreeController(_permissionService, _entityService, _authorizer)
            .GetChildren(CancellationToken.None, parentKey, "editor");

        var nodes = Assert.IsAssignableFrom<IReadOnlyList<TreeNodeResponseModel>>(Assert.IsType<OkObjectResult>(result).Value);
        var node = Assert.Single(nodes);
        Assert.Equal(visible.Key, node.Key);
    }

    /// <summary>The reasoning path of a node outside the caller's branch would list its ancestors' names: refuse it.</summary>
    [Fact]
    public async Task GetPermissionsForPath_NodeNotVisible_Is403()
    {
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns([new TreeEntityPath { Id = 2000, Key = NodeKey, Path = "-1,2000" }]);
        _authorizer.CanSeeNode("-1,2000").Returns(false);

        var result = await PermissionController().GetPermissionsForPath(CancellationToken.None, NodeKey, "Umb.Document.Read");

        AssertForbidden(result);
    }

    /// <summary>The doc-type reasoning path of a node outside the caller's branch is refused too.</summary>
    [Fact]
    public async Task DocTypePathEntries_NodeNotVisible_Is403()
    {
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns([new TreeEntityPath { Id = 2000, Key = NodeKey, Path = "-1,2000" }]);
        _authorizer.CanSeeNode("-1,2000").Returns(false);

        var result = await DocTypeController().PathEntries(CancellationToken.None, NodeKey, ContentTypeKey);

        AssertForbidden(result);
    }

    // ─── Library (element) permission writes ──────────────────────────────────

    /// <summary>Saving Library entries for a group the caller may not change is refused and nothing is written.</summary>
    [Fact]
    public async Task ElementSavePermissions_RoleNotManageable_Is403AndWritesNothing()
    {
        _authorizer.CanManageRole("editor").Returns(false);

        var result = await ElementPermissionController().SavePermissions(
            new SavePermissionsRequestModel(NodeKey, "editor", [ElementReadAllow]),
            CancellationToken.None);

        AssertForbidden(result);
        Assert.Empty(_elementService.ReceivedCalls());
    }

    /// <summary>
    /// Saving Library entries on a node outside the caller's Library start nodes is refused. The Library check
    /// is asked, not the content one: Library nodes are not documents.
    /// </summary>
    [Fact]
    public async Task ElementSavePermissions_LibraryNodeNotManageable_Is403AndWritesNothing()
    {
        _authorizer.CanManageLibraryNode(NodeKey).Returns(false);

        var result = await ElementPermissionController().SavePermissions(
            new SavePermissionsRequestModel(NodeKey, "editor", [ElementReadAllow]),
            CancellationToken.None);

        AssertForbidden(result);
        Assert.Empty(_elementService.ReceivedCalls());
    }

    /// <summary>One Library batch pair the caller may not change refuses the whole batch.</summary>
    [Fact]
    public async Task ElementBatchSavePermissions_OnePairNotManageable_Is403AndWritesNothing()
    {
        var outside = Guid.NewGuid();
        _authorizer.CanManageLibraryNode(outside).Returns(false);

        var result = await ElementPermissionController().BatchSavePermissions(
            new BatchSavePermissionsRequestModel(
            [
                new BatchSavePermissionsNode(NodeKey, "editor", [ElementReadAllow]),
                new BatchSavePermissionsNode(outside, "editor", [ElementReadAllow]),
            ]),
            CancellationToken.None);

        AssertForbidden(result);
        Assert.Empty(_elementService.ReceivedCalls());
    }

    /// <summary>A Library batch naming <c>$everyone</c> is refused when the caller may not change it.</summary>
    [Fact]
    public async Task ElementBatchSavePermissions_OneRoleNotManageable_Is403AndWritesNothing()
    {
        _authorizer.CanManageRole(Core.Constants.AdvancedPermissionsConstants.EveryoneRoleAlias).Returns(false);

        var result = await ElementPermissionController().BatchSavePermissions(
            new BatchSavePermissionsRequestModel(
            [
                new BatchSavePermissionsNode(NodeKey, "editor", [ElementReadAllow]),
                new BatchSavePermissionsNode(NodeKey, Core.Constants.AdvancedPermissionsConstants.EveryoneRoleAlias, [ElementReadAllow]),
            ]),
            CancellationToken.None);

        AssertForbidden(result);
        Assert.Empty(_elementService.ReceivedCalls());
    }

    /// <summary>Deleting a Library entry of a group the caller may not change is refused.</summary>
    [Fact]
    public async Task ElementDeletePermission_RoleNotManageable_Is403AndDeletesNothing()
    {
        _authorizer.CanManageRole("editor").Returns(false);

        var result = await ElementPermissionController().DeletePermission(CancellationToken.None, NodeKey, "editor", "Umb.Element.Read");

        AssertForbidden(result);
        Assert.Empty(_elementService.ReceivedCalls());
    }

    /// <summary>Deleting a Library entry on a node the caller may not change is refused.</summary>
    [Fact]
    public async Task ElementDeletePermission_LibraryNodeNotManageable_Is403AndDeletesNothing()
    {
        _authorizer.CanManageLibraryNode(NodeKey).Returns(false);

        var result = await ElementPermissionController().DeletePermission(CancellationToken.None, NodeKey, "editor", "Umb.Element.Read");

        AssertForbidden(result);
        Assert.Empty(_elementService.ReceivedCalls());
    }

    /// <summary>A permitted Library save still goes through.</summary>
    [Fact]
    public async Task ElementSavePermissions_Manageable_Writes()
    {
        var result = await ElementPermissionController().SavePermissions(
            new SavePermissionsRequestModel(NodeKey, "editor", [ElementReadAllow]),
            CancellationToken.None);

        Assert.IsType<OkResult>(result);
        await _elementService.ReceivedWithAnyArgs(1).SaveEntriesAsync(default, default!, default!, default(string), default);
    }

    // ─── Library reads ────────────────────────────────────────────────────────

    /// <summary>The Library Access Viewer may not show an admin user's access to a non-admin.</summary>
    [Fact]
    public async Task ElementGetEffectiveForUser_UserNotViewable_Is403()
    {
        var userKey = Guid.NewGuid();
        _authorizer.CanViewUserAsync(userKey).Returns(false);

        var result = await ElementEffectiveController().GetEffectiveForUser(CancellationToken.None, userKey, NodeKey);

        AssertForbidden(result);
        Assert.Empty(_elementService.ReceivedCalls());
    }

    /// <summary>A user's Library start nodes may not be shown to a caller who may not look at that user.</summary>
    [Fact]
    public async Task GetElementStartNodesForUser_UserNotViewable_Is403()
    {
        var userKey = Guid.NewGuid();
        _authorizer.CanViewUserAsync(userKey).Returns(false);

        var result = await new AdvancedPermissionsStartNodesController(_startNodes, _authorizer).GetElementStartNodesForUser(userKey);

        AssertForbidden(result);
        await _startNodes.DidNotReceiveWithAnyArgs().GetForUserAsync(default, default);
    }

    /// <summary>The Library Insert Options Viewer may not audit a user the caller may not look at.</summary>
    [Fact]
    public async Task ElementTypeAudit_UserNotViewable_Is403()
    {
        var userKey = Guid.NewGuid();
        _authorizer.CanViewUserAsync(userKey).Returns(false);

        var result = await DocTypeController().ElementTypeAudit(CancellationToken.None, userKey);

        AssertForbidden(result);
        await _userService.DidNotReceiveWithAnyArgs().GetAsync(default(Guid));
    }

    /// <summary>
    /// The Library management tree only lists nodes in the caller's Library start-node branch, so the names of
    /// folders and elements elsewhere stay hidden.
    /// </summary>
    [Fact]
    public async Task ElementTreeGetRoot_HidesNodesOutsideTheCallersBranch()
    {
        var visible = StubEntity(Guid.NewGuid(), "-1,3000");
        var hidden = StubEntity(Guid.NewGuid(), "-1,4000");
        StubLibraryChildren(visible, hidden);
        _authorizer.CanSeeLibraryNode("-1,4000").Returns(false);
        _elementService
            .GetEntriesByNodesAndRoleAsync(Arg.Any<IEnumerable<Guid>>(), "editor", Arg.Any<CancellationToken>())
            .Returns([]);

        var result = await new ElementPermissionsTreeController(_elementService, _entityService, _authorizer)
            .GetRoot(CancellationToken.None, "editor");

        var nodes = Assert.IsAssignableFrom<IReadOnlyList<ElementTreeNodeResponseModel>>(Assert.IsType<OkObjectResult>(result).Value);
        var node = Assert.Single(nodes);
        Assert.Equal(visible.Key, node.Key);
    }

    /// <summary>Library children outside the caller's branch are hidden as well.</summary>
    [Fact]
    public async Task ElementTreeGetChildren_HidesNodesOutsideTheCallersBranch()
    {
        var visible = StubEntity(Guid.NewGuid(), "-1,3000,3001");
        var hidden = StubEntity(Guid.NewGuid(), "-1,3000,3002");
        StubLibraryChildren(visible, hidden);
        _authorizer.CanSeeLibraryNode("-1,3000,3002").Returns(false);
        _elementService
            .GetEntriesByNodesAndRoleAsync(Arg.Any<IEnumerable<Guid>>(), "editor", Arg.Any<CancellationToken>())
            .Returns([]);

        var result = await new ElementPermissionsTreeController(_elementService, _entityService, _authorizer)
            .GetChildren(CancellationToken.None, Guid.NewGuid(), "editor");

        var nodes = Assert.IsAssignableFrom<IReadOnlyList<ElementTreeNodeResponseModel>>(Assert.IsType<OkObjectResult>(result).Value);
        var node = Assert.Single(nodes);
        Assert.Equal(visible.Key, node.Key);
    }

    /// <summary>The Library reasoning path of a node outside the caller's branch is refused.</summary>
    [Fact]
    public async Task ElementGetPermissionsForPath_NodeNotVisible_Is403()
    {
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Element, Arg.Any<Guid[]>())
            .Returns([new TreeEntityPath { Id = 4001, Key = NodeKey, Path = "-1,4000,4001" }]);
        _authorizer.CanSeeLibraryNode("-1,4000,4001").Returns(false);

        var result = await ElementPermissionController().GetPermissionsForPath(CancellationToken.None, NodeKey, "Umb.Element.Read");

        AssertForbidden(result);
    }

    // ─── Helpers ──────────────────────────────────────────────────────────────

    /// <summary>Asserts a <c>403 Forbidden</c> response.</summary>
    /// <param name="result">The action result.</param>
    private static void AssertForbidden(IActionResult result)
    {
        var status = Assert.IsAssignableFrom<IStatusCodeActionResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, status.StatusCode);
    }

    /// <summary>Creates the content permission controller under test.</summary>
    /// <returns>The controller.</returns>
    private AdvancedPermissionsPermissionController PermissionController() =>
        new(_permissionService, Substitute.For<IAdvancedPermissionRepository>(), _entityService, _authorizer);

    /// <summary>Creates the Library permission controller under test.</summary>
    /// <returns>The controller.</returns>
    private ElementPermissionsPermissionController ElementPermissionController() =>
        new(_elementService, Substitute.For<IElementPermissionRepository>(), _entityService, _authorizer);

    /// <summary>Creates the Library effective-permission controller under test.</summary>
    /// <returns>The controller.</returns>
    private ElementPermissionsEffectiveController ElementEffectiveController() =>
        new(_elementService, _entityService, Substitute.For<IBackOfficeSecurityAccessor>(), _startNodes, _authorizer);

    /// <summary>
    /// Makes the multi-object-type paged-children overload, which the Library tree uses, return the entities.
    /// </summary>
    /// <param name="entities">The entities to return for any parent.</param>
    private void StubLibraryChildren(params IEntitySlim[] entities)
    {
        long total;
        _entityService
            .GetPagedChildren(
                Arg.Any<Guid?>(),
                Arg.Any<IEnumerable<UmbracoObjectTypes>>(),
                Arg.Any<IEnumerable<UmbracoObjectTypes>>(),
                Arg.Any<int>(),
                Arg.Any<int>(),
                Arg.Any<bool>(),
                out total,
                Arg.Any<IQuery<IUmbracoEntity>?>(),
                Arg.Any<Ordering?>())
            .Returns(call =>
            {
                call[6] = (long)entities.Length;
                return entities;
            });
    }

    /// <summary>Creates the effective-permission controller under test.</summary>
    /// <returns>The controller.</returns>
    private AdvancedPermissionsEffectiveController EffectiveController() =>
        new(_permissionService, _entityService, _startNodes, _authorizer);

    /// <summary>Creates the doc-type permission controller under test.</summary>
    /// <returns>The controller.</returns>
    private DocTypePermissionsController DocTypeController()
    {
        var contentTypeService = Substitute.For<IContentTypeService>();
        contentTypeService.GetAll().Returns(Array.Empty<IContentType>());
        return new DocTypePermissionsController(
            _docTypeService,
            Substitute.For<IDocTypePermissionRepository>(),
            contentTypeService,
            _entityService,
            _userService,
            _startNodes,
            _authorizer);
    }

    /// <summary>Creates a document entity with the given key and path.</summary>
    /// <param name="key">The key.</param>
    /// <param name="path">The materialised path.</param>
    /// <returns>The entity.</returns>
    private static IEntitySlim StubEntity(Guid key, string path)
    {
        var entity = Substitute.For<IEntitySlim>();
        entity.Key.Returns(key);
        entity.Path.Returns(path);
        entity.Name.Returns(path);
        return entity;
    }
}
