using Microsoft.AspNetCore.Http;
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
using Umbraco.Community.AdvancedPermissions.Services;
using Umbraco.Community.AdvancedPermissions.Services.StartNodes;
using static Umbraco.Community.AdvancedPermissions.Abstractions.Constants.AdvancedPermissionsConstants;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests what the Create Menu Filter Editor and Viewer read: the create rules of a user group, the pages they are
/// on, the document types to choose from, and the rules along a path.
/// </summary>
public sealed class CreateMenuControllerTests
{
    private const string Role = "editors";

    private static readonly Guid Home = Guid.NewGuid();
    private static readonly Guid Newsroom = Guid.NewGuid();
    private static readonly Guid Shop = Guid.NewGuid();
    private static readonly Guid NewsItem = Guid.NewGuid();
    private static readonly Guid Blogpost = Guid.NewGuid();
    private static readonly Guid ElementType = Guid.NewGuid();

    private readonly IDocTypePermissionRepository _repository = Substitute.For<IDocTypePermissionRepository>();
    private readonly IEntityService _entityService = Substitute.For<IEntityService>();
    private readonly IContentTypeService _contentTypeService = Substitute.For<IContentTypeService>();
    private readonly IPermissionManagementAuthorizer _authorizer = TestAuthorizers.AllowAll();
    private readonly List<DocTypePermissionEntry> _rows = [];
    private readonly List<IContentType> _types =
    [
        ContentType(NewsItem, "News item", "icon-newspaper"),
        ContentType(Blogpost, "blogpost", null),
        ContentType(ElementType, "Quote", null, isElement: true),
    ];

    private readonly List<IEntitySlim> _pages =
    [
        new DocumentEntitySlim { Id = 1, Key = Home, Path = "-1,1", Name = "Home", HasChildren = true, ContentTypeIcon = "icon-home" },
        new DocumentEntitySlim { Id = 2, Key = Newsroom, Path = "-1,1,2", Name = "Newsroom", SortOrder = 1 },
        new DocumentEntitySlim { Id = 3, Key = Shop, Path = "-1,1,3", Name = "Shop", SortOrder = 0 },
    ];

    private readonly CreateMenuController _sut;

    /// <summary>Makes the controller over three pages, two document types and an element type.</summary>
    public CreateMenuControllerTests()
    {
        _repository.GetByRoleAsync(Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(call => _rows.Where(row => row.RoleAlias == call.Arg<string>()).ToList());
        _repository.GetByRoleAndContentTypeAsync(Arg.Any<string>(), Arg.Any<Guid>(), Arg.Any<CancellationToken>())
            .Returns(call => _rows.Where(row => row.RoleAlias == call.Arg<string>() && row.ContentTypeKey == call.Arg<Guid>()).ToList());
        _repository.GetByContentTypeAndNodesAsync(Arg.Any<Guid>(), Arg.Any<IEnumerable<Guid>>(), Arg.Any<CancellationToken>())
            .Returns(call =>
            {
                var nodes = call.Arg<IEnumerable<Guid>>().ToHashSet();
                return _rows.Where(row => row.ContentTypeKey == call.Arg<Guid>() && nodes.Contains(row.NodeKey)).ToList();
            });
        _entityService.GetAll(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns(call => _pages.Where(page => call.Arg<Guid[]>().Contains(page.Key)).ToList());
        _entityService.GetAll(UmbracoObjectTypes.Document, Arg.Any<int[]>())
            .Returns(call => _pages.Where(page => call.Arg<int[]>().Contains(page.Id)).ToList());
        _entityService.GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>())
            .Returns(call => _pages
                .Where(page => call.Arg<Guid[]>().Contains(page.Key))
                .Select(page => new TreeEntityPath { Id = page.Id, Key = page.Key, Path = page.Path })
                .ToList());
        _contentTypeService.GetAll().Returns(_ => _types);
        _sut = new CreateMenuController(_repository, _contentTypeService, _entityService, _authorizer);
    }

    // ─── The rules ────────────────────────────────────────────────────────────

    /// <summary>One item per page and type, with what the screen shows of the type.</summary>
    [Fact]
    public async Task GetCreateRules_ReturnsEachRuleWithItsType()
    {
        Store(Newsroom, NewsItem, VerbCreateOfType, PermissionScope.ThisNodeOnly);
        Store(Newsroom, NewsItem, VerbCreateOfType, PermissionScope.DescendantsOnly);
        Store(Newsroom, NewsItem, VerbCreateOfType, role: "writers");

        var rule = Assert.Single(await GetRules());

        Assert.Equal((Newsroom, NewsItem, "News item", "icon-newspaper"), (rule.NodeKey, rule.ContentTypeKey, rule.Name, rule.Icon));
        Assert.Equal(["ThisNodeOnly", "DescendantsOnly"], rule.Entries.Select(entry => entry.Scope));
    }

    /// <summary>The default behaviour belongs to no document type, and goes first on its page.</summary>
    [Fact]
    public async Task GetCreateRules_SortsByPage_TheDefaultBehaviourFirst_ThenByName()
    {
        foreach (var page in new[] { Newsroom, VirtualRootNodeKey })
        {
            Store(page, NewsItem, VerbCreateOfType);
            Store(page, Blogpost, VerbCreateOfType);
            Store(page, DefaultBehaviourContentTypeKey, VerbCreateOfType);
        }

        var rules = await GetRules();

        Assert.Equal([null, "blogpost", "News item", null, "blogpost", "News item"], rules.Select(rule => rule.Name));
        Assert.Equal(rules.Select(rule => rule.NodeKey).Order(), rules.Select(rule => rule.NodeKey));
        Assert.All(
            rules.Where(rule => rule.Name is null),
            rule => Assert.Equal((DefaultBehaviourContentTypeKey, (string?)null), (rule.ContentTypeKey, rule.Icon)));
    }

    /// <summary>
    /// Rules of the content editor under the same key are left out. What another package stored is kept, because
    /// the save replaces it together with the create rule.
    /// </summary>
    [Fact]
    public async Task GetCreateRules_EntriesAndStampAreWhatTheSaveComparesWith()
    {
        Store(Newsroom, NewsItem, VerbCreateOfType);
        Store(Newsroom, NewsItem, "Umb.Document.UpdateOfType");
        Store(Newsroom, NewsItem, "Another.Package.Verb");

        var rule = Assert.Single(await GetRules());

        Assert.Equal([VerbCreateOfType, "Another.Package.Verb"], rule.Entries.Select(entry => entry.Verb));
        Assert.Equal(await StampOfExistingEndpoint(NewsItem), rule.Stamp);
    }

    /// <summary>Something else stored for a page and a type is no create rule.</summary>
    [Fact]
    public async Task GetCreateRules_LeavesOutWhatIsNoCreateRule()
    {
        Store(Newsroom, NewsItem, "Umb.Document.UpdateOfType");
        Store(Newsroom, Blogpost, "Another.Package.Verb");
        Store(Shop, ElementType, VerbElementCreateOfType);

        Assert.Empty(await GetRules());
    }

    /// <summary>
    /// Left out: a page outside the admin's start nodes, in the recycle bin or gone, a type that is gone, and an
    /// element type.
    /// </summary>
    [Fact]
    public async Task GetCreateRules_LeavesOutWhatTheAdminCannotSee()
    {
        _pages.Add(new DocumentEntitySlim { Id = 4, Key = Guid.NewGuid(), Path = "-1,4" });
        _pages.Add(new DocumentEntitySlim { Id = 5, Key = Guid.NewGuid(), Path = "-1,-20,5", Trashed = true });
        _authorizer.CanSeeNode("-1,4").Returns(false);
        Store(_pages[3].Key, DefaultBehaviourContentTypeKey, VerbCreateOfType);
        Store(_pages[4].Key, DefaultBehaviourContentTypeKey, VerbCreateOfType);
        Store(Guid.NewGuid(), NewsItem, VerbCreateOfType);
        Store(Newsroom, Guid.NewGuid(), VerbCreateOfType);
        Store(Newsroom, ElementType, VerbCreateOfType);

        Assert.Empty(await GetRules());
    }

    /// <summary>However many rules there are, it is one read of the rules, one of the types and one of the pages.</summary>
    [Fact]
    public async Task GetCreateRules_CostsTheSameForManyRules()
    {
        for (var i = 0; i < 50; i++)
        {
            _types.Add(ContentType(Guid.NewGuid(), $"Type {i}", null));
            Store(Newsroom, _types[^1].Key, VerbCreateOfType);
            Store(Home, _types[^1].Key, VerbCreateOfType);
        }

        Assert.Equal(100, (await GetRules()).Count);

        Assert.Single(_repository.ReceivedCalls());
        Assert.Single(_contentTypeService.ReceivedCalls());
        Assert.Single(_entityService.ReceivedCalls());
    }

    /// <summary>Without rules nothing else is read. An empty list of pages means "all of them" to Umbraco.</summary>
    [Fact]
    public async Task GetCreateRules_NoRules_ReadsNothingElse()
    {
        Assert.Empty(await GetRules());

        Assert.Empty(_contentTypeService.ReceivedCalls());
        Assert.Empty(_entityService.ReceivedCalls());
    }

    // ─── The pages ────────────────────────────────────────────────────────────

    /// <summary>
    /// The pages with create rules, a default behaviour included, the pages above them and the ones that were
    /// asked for. Not a page that only has a rule of the content editor.
    /// </summary>
    [Fact]
    public async Task GetNodesWithCreateRules_ReturnsThePagesWithCreateRules_AndThePagesAbove()
    {
        Store(Newsroom, DefaultBehaviourContentTypeKey, VerbCreateOfType);
        Store(Shop, NewsItem, "Umb.Document.UpdateOfType");
        Store(VirtualRootNodeKey, NewsItem, VerbCreateOfType);

        var nodes = await GetNodes();

        Assert.Equal([Home, Newsroom], nodes.Select(node => node.Key));
        Assert.Equal(new CreateRuleTreeNodeResponseModel(Home, "Home", "icon-home", true, null), nodes[0]);
        Assert.Equal((Home, false), (nodes[1].ParentKey, nodes[1].HasChildren));
        Assert.Equal([Home, Shop, Newsroom], (await GetNodes(Shop)).Select(node => node.Key));
    }

    /// <summary>A page the admin can't see is not in the tree, and neither are the pages above it.</summary>
    [Fact]
    public async Task GetNodesWithCreateRules_HidesPagesOutsideTheStartNodes()
    {
        _authorizer.CanSeeNode("-1,1,2").Returns(false);
        Store(Newsroom, NewsItem, VerbCreateOfType);

        Assert.Empty(await GetNodes());
    }

    // ─── The document types ───────────────────────────────────────────────────

    /// <summary>
    /// Every document type, sorted by name, with whether it can be created anywhere: at the top level, or below
    /// some other page. An element type is no document type, and allows nothing below a page either.
    /// </summary>
    [Fact]
    public void GetCreateMenuDocumentTypes_SaysWhichCanBeCreated()
    {
        var atTheTop = ContentType(Guid.NewGuid(), "Homepage", "icon-home");
        atTheTop.AllowedAsRoot.Returns(true);
        atTheTop.AllowedContentTypes.Returns([new ContentTypeSort(NewsItem, 0, "newsItem")]);
        var unusedByElement = ContentType(Guid.NewGuid(), "Abandoned", null);
        var unused = new ContentTypeSort(unusedByElement.Key, 0, "abandoned");
        _types[2].AllowedContentTypes.Returns([unused]);
        _types.AddRange([atTheTop, unusedByElement]);

        var types = Assert.IsAssignableFrom<IReadOnlyList<CreateMenuDocumentTypeModel>>(
            Assert.IsType<OkObjectResult>(_sut.GetCreateMenuDocumentTypes()).Value);

        Assert.Equal(
            [("Abandoned", false), ("blogpost", false), ("Homepage", true), ("News item", true)],
            types.Select(type => (type.Name, type.CanBeCreated)));
        Assert.Equal((atTheTop.Key, "icon-home"), (types[2].Key, types[2].Icon));
    }

    // ─── The explanation ──────────────────────────────────────────────────────

    /// <summary>The rules for the type and the default behaviour, on the path and for the whole site.</summary>
    [Fact]
    public async Task GetCreateMenuPathEntries_ReturnsTheTypeAndTheDefaultBehaviour()
    {
        Store(Home, NewsItem, VerbCreateOfType);
        Store(Newsroom, DefaultBehaviourContentTypeKey, VerbCreateOfType, role: "writers");
        Store(VirtualRootNodeKey, DefaultBehaviourContentTypeKey, VerbCreateOfType);
        Store(Newsroom, NewsItem, "Umb.Document.UpdateOfType");
        Store(Newsroom, Blogpost, VerbCreateOfType);
        Store(Shop, DefaultBehaviourContentTypeKey, VerbCreateOfType);

        var body = Assert.IsType<DocTypePathEntriesResponseModel>(
            Assert.IsType<OkObjectResult>(await _sut.GetCreateMenuPathEntries(CancellationToken.None, Newsroom, NewsItem)).Value);

        Assert.Equal([VirtualRootNodeKey, Home, Newsroom], body.Path.Select(node => node.Key));
        Assert.Equal(
            [(Home, NewsItem, Role), (Newsroom, DefaultBehaviourContentTypeKey, "writers"), (VirtualRootNodeKey, DefaultBehaviourContentTypeKey, Role)],
            body.Entries.Select(entry => (entry.NodeKey, entry.ContentTypeKey, entry.RoleAlias)));
    }

    /// <summary>At the top level there is no page, only the whole site.</summary>
    [Fact]
    public async Task GetCreateMenuPathEntries_TopLevel_IsTheWholeSite()
    {
        Store(VirtualRootNodeKey, DefaultBehaviourContentTypeKey, VerbCreateOfType);

        var body = Assert.IsType<DocTypePathEntriesResponseModel>(
            Assert.IsType<OkObjectResult>(
                await _sut.GetCreateMenuPathEntries(CancellationToken.None, VirtualRootNodeKey, NewsItem)).Value);

        Assert.Equal(VirtualRootNodeKey, Assert.Single(body.Path).Key);
        Assert.Single(body.Entries);
    }

    /// <summary>The path has the names of pages, so it is refused for a page outside the start nodes.</summary>
    [Fact]
    public async Task GetCreateMenuPathEntries_PageOutsideTheStartNodes_Is403()
    {
        _authorizer.CanSeeNode("-1,1,2").Returns(false);

        var result = Assert.IsType<ObjectResult>(
            await _sut.GetCreateMenuPathEntries(CancellationToken.None, Newsroom, NewsItem));

        Assert.Equal(StatusCodes.Status403Forbidden, result.StatusCode);
        Assert.DoesNotContain("Newsroom", Assert.IsType<ProblemDetails>(result.Value).Detail);
        Assert.Empty(_repository.ReceivedCalls());
    }

    private async Task<IReadOnlyList<CreateRuleResponseModel>> GetRules() =>
        Assert.IsAssignableFrom<IReadOnlyList<CreateRuleResponseModel>>(
            Assert.IsType<OkObjectResult>(await _sut.GetCreateRules(CancellationToken.None, Role)).Value);

    private async Task<IReadOnlyList<CreateRuleTreeNodeResponseModel>> GetNodes(params Guid[] alsoAskedFor) =>
        Assert.IsAssignableFrom<IReadOnlyList<CreateRuleTreeNodeResponseModel>>(
            Assert.IsType<OkObjectResult>(
                await _sut.GetNodesWithCreateRules(new RuleTreeRequestModel(Role, alsoAskedFor), CancellationToken.None)).Value);

    /// <summary>The stamp of the endpoint that existed before, which the save compares with.</summary>
    /// <param name="type">The document type.</param>
    /// <returns>The stamp of its only page.</returns>
    private async Task<string> StampOfExistingEndpoint(Guid type)
    {
        var inner = Substitute.For<IDocTypePermissionService>();
        inner.GetEditorEntriesAsync(Role, type, Arg.Any<CancellationToken>())
            .Returns(_ => _repository.GetByRoleAndContentTypeAsync(Role, type));
        var controller = new DocTypePermissionsController(
            new CreateRuleService(inner), _repository, _contentTypeService, _entityService,
            Substitute.For<IUserService>(), Substitute.For<IStartNodeAccessService>(), _authorizer);

        return Assert.Single(Assert.IsAssignableFrom<IReadOnlyList<DocTypeEditorNodeResponseModel>>(
            Assert.IsType<OkObjectResult>(await controller.GetForEditor(CancellationToken.None, Role, type)).Value)).Stamp;
    }

    private void Store(
        Guid node,
        Guid type,
        string verb,
        PermissionScope scope = PermissionScope.ThisNodeAndDescendants,
        string role = Role) =>
        _rows.Add(new DocTypePermissionEntry(Guid.NewGuid(), node, type, role, verb, PermissionState.Deny, scope));

    private static IContentType ContentType(Guid key, string name, string? icon, bool isElement = false)
    {
        var type = Substitute.For<IContentType>();
        type.Key.Returns(key);
        type.Alias.Returns(name);
        type.Name.Returns(name);
        type.Icon.Returns(icon);
        type.IsElement.Returns(isElement);
        type.AllowedContentTypes.Returns([]);
        return type;
    }
}
