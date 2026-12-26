using Microsoft.AspNetCore.Mvc;
using NSubstitute;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Controllers;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Security;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests <see cref="AdvancedPermissionsRuleTreeController"/>, which lists the content nodes a user group has
/// permission entries on together with the nodes above them.
/// </summary>
public sealed class AdvancedPermissionsRuleTreeControllerTests
{
    private const string Role = "editor";

    private readonly IAdvancedPermissionRepository _repository = Substitute.For<IAdvancedPermissionRepository>();
    private readonly IAdvancedPermissionService _service = Substitute.For<IAdvancedPermissionService>();
    private readonly IEntityService _entityService = Substitute.For<IEntityService>();
    private readonly IPermissionManagementAuthorizer _authorizer = TestAuthorizers.AllowAll();
    private readonly List<IEntitySlim> _entities = [];

    /// <summary>Initializes the stubs: an entity service that finds the added entities by key and by id.</summary>
    public AdvancedPermissionsRuleTreeControllerTests()
    {
        _entityService
            .GetAll(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns(call => _entities.Where(e => call.ArgAt<Guid[]>(1).Contains(e.Key)).ToList());
        _entityService
            .GetAll(UmbracoObjectTypes.Document, Arg.Any<int[]>())
            .Returns(call => _entities.Where(e => call.ArgAt<int[]>(1).Contains(e.Id)).ToList());
        _repository.GetByRoleAsync(Role, Arg.Any<CancellationToken>()).Returns([]);
    }

    /// <summary>The node with entries carries them; the node above it is there without any.</summary>
    [Fact]
    public async Task GetNodesWithRules_ReturnsRuleNodesWithEntries_AndAncestorsWithout()
    {
        var home = Add(1, "-1,1", "Home", hasChildren: true);
        var blog = Add(2, "-1,1,2", "Blog");
        StoreEntries(Entry(blog.Key, "Umb.Document.Update"), Entry(blog.Key, "Umb.Document.Read"));

        var nodes = await GetNodes();

        Assert.Equal([home.Key, blog.Key], nodes.Select(n => n.Key));
        Assert.Empty(nodes[0].Entries);
        Assert.Null(nodes[0].ParentKey);
        Assert.True(nodes[0].HasChildren);
        Assert.Equal("Blog", nodes[1].Name);
        Assert.Equal(home.Key, nodes[1].ParentKey);
        Assert.Equal(["Umb.Document.Update", "Umb.Document.Read"], nodes[1].Entries.Select(e => e.Verb));
    }

    /// <summary>
    /// A client may load a node here and save it after a tree read, or the other way round, so both have to
    /// give the same stamp for the same entries. Also for a node without any.
    /// </summary>
    [Fact]
    public async Task GetNodesWithRules_StampMatchesTheTreeEndpoint()
    {
        var home = Add(1, "-1,1", "Home");
        var blog = Add(2, "-1,1,2", "Blog");
        var entry = Entry(blog.Key, "Umb.Document.Update");
        var other = Entry(blog.Key, "Umb.Document.Read");
        // The store promises no order, and the two reads need not get the same one.
        StoreEntries(entry, other);
        _entityService.GetRootEntities(UmbracoObjectTypes.Document).Returns([home, blog]);
        _service
            .GetEntriesByNodesAndRoleAsync(Arg.Any<IEnumerable<Guid>>(), Role, Arg.Any<CancellationToken>())
            .Returns([other, entry]);

        var nodes = await GetNodes();
        var treeResult = await new AdvancedPermissionsTreeController(_service, _entityService, _authorizer)
            .GetRoot(CancellationToken.None, Role);

        var tree = Assert.IsAssignableFrom<IReadOnlyList<TreeNodeResponseModel>>(
            Assert.IsType<OkObjectResult>(treeResult).Value);
        Assert.Equal(tree.Select(n => n.Stamp), nodes.Select(n => n.Stamp));
        Assert.NotEqual(nodes[0].Stamp, nodes[1].Stamp);
    }

    /// <summary>A node the editor holds an unsaved change for is asked for by key, and needs no entries.</summary>
    [Fact]
    public async Task GetNodesWithRules_IncludesAskedNodes_WithoutRules()
    {
        var home = Add(1, "-1,1", "Home");

        var node = Assert.Single(await GetNodes(home.Key));

        Assert.Equal(home.Key, node.Key);
        Assert.Empty(node.Entries);
    }

    /// <summary>The list of extra nodes is optional.</summary>
    [Fact]
    public async Task GetNodesWithRules_NullIncludeNodeKeys_IsAccepted()
    {
        var result = await Sut().GetNodesWithRules(new RuleTreeRequestModel(Role, null), CancellationToken.None);

        Assert.Empty(AssertNodes(result));
    }

    /// <summary>
    /// Node names outside the caller's start-node branch stay hidden, whether the node has a rule or is asked
    /// for by key.
    /// </summary>
    [Fact]
    public async Task GetNodesWithRules_HidesNodesOutsideTheCallersBranch()
    {
        var visible = Add(1, "-1,1", "Visible");
        var hiddenWithRule = Add(2, "-1,2", "Hidden");
        var hiddenAskedFor = Add(3, "-1,3", "Hidden too");
        StoreEntries(Entry(visible.Key, "Umb.Document.Read"), Entry(hiddenWithRule.Key, "Umb.Document.Read"));
        _authorizer.CanSeeNode("-1,2").Returns(false);
        _authorizer.CanSeeNode("-1,3").Returns(false);

        var node = Assert.Single(await GetNodes(hiddenAskedFor.Key));

        Assert.Equal(visible.Key, node.Key);
    }

    /// <summary>Siblings come in the order of the content tree.</summary>
    [Fact]
    public async Task GetNodesWithRules_OrdersSiblingsAsTheContentTree()
    {
        var second = Add(1, "-1,1", "A", sortOrder: 1);
        var first = Add(2, "-1,2", "B", sortOrder: 0);

        var nodes = await GetNodes(second.Key, first.Key);

        Assert.Equal([first.Key, second.Key], nodes.Select(n => n.Key));
    }

    private AdvancedPermissionsRuleTreeController Sut() => new(_repository, _entityService, _authorizer);

    private async Task<IReadOnlyList<RuleTreeNodeResponseModel>> GetNodes(params Guid[] include) =>
        AssertNodes(await Sut().GetNodesWithRules(new RuleTreeRequestModel(Role, include), CancellationToken.None));

    private static IReadOnlyList<RuleTreeNodeResponseModel> AssertNodes(IActionResult result) =>
        Assert.IsAssignableFrom<IReadOnlyList<RuleTreeNodeResponseModel>>(Assert.IsType<OkObjectResult>(result).Value);

    private void StoreEntries(params AdvancedPermissionEntry[] entries) =>
        _repository.GetByRoleAsync(Role, Arg.Any<CancellationToken>()).Returns(entries);

    private static AdvancedPermissionEntry Entry(Guid nodeKey, string verb) =>
        new(Guid.NewGuid(), nodeKey, Role, verb, PermissionState.Allow, PermissionScope.ThisNodeAndDescendants);

    private IEntitySlim Add(int id, string path, string name, int sortOrder = 0, bool hasChildren = false)
    {
        var entity = Substitute.For<IEntitySlim>();
        entity.Id.Returns(id);
        entity.Key.Returns(Guid.NewGuid());
        entity.Path.Returns(path);
        entity.Name.Returns(name);
        entity.SortOrder.Returns(sortOrder);
        entity.HasChildren.Returns(hasChildren);
        _entities.Add(entity);
        return entity;
    }
}
