using Microsoft.AspNetCore.Mvc;
using NSubstitute;
using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Persistence.Querying;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Controllers;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Security;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests <see cref="ElementPermissionsRuleTreeController"/>, the Library counterpart of
/// <see cref="AdvancedPermissionsRuleTreeController"/>.
/// </summary>
public sealed class ElementPermissionsRuleTreeControllerTests
{
    private const string Role = "editor";

    private readonly IElementPermissionRepository _repository = Substitute.For<IElementPermissionRepository>();
    private readonly IElementNodePermissionService _service = Substitute.For<IElementNodePermissionService>();
    private readonly IEntityService _entityService = Substitute.For<IEntityService>();
    private readonly IPermissionManagementAuthorizer _authorizer = TestAuthorizers.AllowAll();
    private readonly List<IEntitySlim> _entities = [];

    /// <summary>
    /// Initializes the stubs. Only the overloads that take several object types answer: the single-type one
    /// throws for Library folders in Umbraco.
    /// </summary>
    public ElementPermissionsRuleTreeControllerTests()
    {
        _entityService
            .GetAll(Arg.Is<IEnumerable<UmbracoObjectTypes>>(t => IsLibrary(t)), Arg.Any<Guid[]>())
            .Returns(call => _entities.Where(e => call.ArgAt<Guid[]>(1).Contains(e.Key)).ToList());
        _entityService
            .GetAll(Arg.Is<IEnumerable<UmbracoObjectTypes>>(t => IsLibrary(t)), Arg.Any<int[]>())
            .Returns(call => _entities.Where(e => call.ArgAt<int[]>(1).Contains(e.Id)).ToList());
        _repository.GetByRoleAsync(Role, Arg.Any<CancellationToken>()).Returns([]);
    }

    /// <summary>A rule on a folder and one on an element inside it both come back, each marked for what it is.</summary>
    [Fact]
    public async Task GetElementNodesWithRules_LoadsFoldersAndElements()
    {
        var folder = Add(1, "-1,1", "Banners", isFolder: true);
        var element = Add(2, "-1,1,2", "Summer", isFolder: false);
        StoreEntries(Entry(folder.Key), Entry(element.Key));

        var nodes = await GetNodes();

        Assert.Equal([folder.Key, element.Key], nodes.Select(n => n.Key));
        Assert.Equal([true, false], nodes.Select(n => n.IsFolder));
        Assert.Equal("icon-folder", nodes[0].Icon);
        Assert.Equal(folder.Key, nodes[1].ParentKey);
        Assert.All(nodes, n => Assert.Single(n.Entries));
    }

    /// <summary>The folder above an element with a rule is there without entries.</summary>
    [Fact]
    public async Task GetElementNodesWithRules_ReturnsAncestorsWithoutEntries()
    {
        var folder = Add(1, "-1,1", "Banners", isFolder: true);
        var element = Add(2, "-1,1,2", "Summer", isFolder: false);
        StoreEntries(Entry(element.Key));

        var nodes = await GetNodes();

        Assert.Equal([folder.Key, element.Key], nodes.Select(n => n.Key));
        Assert.Empty(nodes[0].Entries);
        Assert.Null(nodes[0].ParentKey);
    }

    /// <summary>Siblings come in the order of the Library tree.</summary>
    [Fact]
    public async Task GetElementNodesWithRules_FoldersFirst_ThenByName()
    {
        var element = Add(1, "-1,1", "A element", isFolder: false);
        var folderB = Add(2, "-1,2", "b folder", isFolder: true);
        var folderA = Add(3, "-1,3", "A folder", isFolder: true);

        var nodes = await GetNodes(element.Key, folderB.Key, folderA.Key);

        Assert.Equal([folderA.Key, folderB.Key, element.Key], nodes.Select(n => n.Key));
    }

    /// <summary>Both Library reads give the same stamp for the same entries, also for a node without any.</summary>
    [Fact]
    public async Task GetElementNodesWithRules_StampMatchesTheTreeEndpoint()
    {
        var folder = Add(1, "-1,1", "Banners", isFolder: true);
        var element = Add(2, "-1,1,2", "Summer", isFolder: false);
        var entry = Entry(element.Key);
        StoreEntries(entry);
        StubLibraryChildren(folder, element);
        _service
            .GetEntriesByNodesAndRoleAsync(Arg.Any<IEnumerable<Guid>>(), Role, Arg.Any<CancellationToken>())
            .Returns([entry]);

        var nodes = await GetNodes();
        var treeResult = await new ElementPermissionsTreeController(_service, _entityService, _authorizer)
            .GetRoot(CancellationToken.None, Role);

        var tree = Assert.IsAssignableFrom<IReadOnlyList<ElementTreeNodeResponseModel>>(
            Assert.IsType<OkObjectResult>(treeResult).Value);
        Assert.Equal(tree.Select(n => n.Stamp), nodes.Select(n => n.Stamp));
        Assert.NotEqual(nodes[0].Stamp, nodes[1].Stamp);
    }

    /// <summary>A node asked for by key needs no entries, and the list itself is optional.</summary>
    [Fact]
    public async Task GetElementNodesWithRules_IncludeNodeKeys_AreAddedAndOptional()
    {
        var folder = Add(1, "-1,1", "Banners", isFolder: true);

        Assert.Equal(folder.Key, Assert.Single(await GetNodes(folder.Key)).Key);
        Assert.Empty(AssertNodes(
            await Sut().GetElementNodesWithRules(new RuleTreeRequestModel(Role, null), CancellationToken.None)));
    }

    /// <summary>Library names outside the caller's Library start-node branch stay hidden.</summary>
    [Fact]
    public async Task GetElementNodesWithRules_HidesNodesOutsideTheCallersBranch()
    {
        var visible = Add(1, "-1,1", "Visible", isFolder: true);
        var hidden = Add(2, "-1,2", "Hidden", isFolder: true);
        StoreEntries(Entry(visible.Key), Entry(hidden.Key));
        _authorizer.CanSeeLibraryNode("-1,2").Returns(false);

        Assert.Equal(visible.Key, Assert.Single(await GetNodes()).Key);
    }

    private static bool IsLibrary(IEnumerable<UmbracoObjectTypes>? types) =>
        types is not null
        && types.ToHashSet().SetEquals([UmbracoObjectTypes.Element, UmbracoObjectTypes.ElementContainer]);

    private ElementPermissionsRuleTreeController Sut() => new(_repository, _entityService, _authorizer);

    private async Task<IReadOnlyList<ElementRuleTreeNodeResponseModel>> GetNodes(params Guid[] include) =>
        AssertNodes(await Sut().GetElementNodesWithRules(new RuleTreeRequestModel(Role, include), CancellationToken.None));

    private static IReadOnlyList<ElementRuleTreeNodeResponseModel> AssertNodes(IActionResult result) =>
        Assert.IsAssignableFrom<IReadOnlyList<ElementRuleTreeNodeResponseModel>>(
            Assert.IsType<OkObjectResult>(result).Value);

    private void StoreEntries(params AdvancedPermissionEntry[] entries) =>
        _repository.GetByRoleAsync(Role, Arg.Any<CancellationToken>()).Returns(entries);

    private static AdvancedPermissionEntry Entry(Guid nodeKey) =>
        new(Guid.NewGuid(), nodeKey, Role, "Umb.Element.Read", PermissionState.Allow, PermissionScope.ThisNodeOnly);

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

    private IEntitySlim Add(int id, string path, string name, bool isFolder)
    {
        var entity = Substitute.For<IEntitySlim>();
        entity.Id.Returns(id);
        entity.Key.Returns(Guid.NewGuid());
        entity.Path.Returns(path);
        entity.Name.Returns(name);
        entity.NodeObjectType.Returns(isFolder ? Constants.ObjectTypes.ElementContainer : Constants.ObjectTypes.Element);
        _entities.Add(entity);
        return entity;
    }
}
