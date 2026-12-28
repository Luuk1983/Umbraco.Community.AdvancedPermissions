using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using NSubstitute;
using Umbraco.Cms.Core.Events;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Abstractions.Concurrency;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Controllers;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Data.Repositories;
using Umbraco.Community.AdvancedPermissions.Security;
using Umbraco.Community.AdvancedPermissions.Services;
using Umbraco.Community.AdvancedPermissions.Services.StartNodes;
using static Umbraco.Community.AdvancedPermissions.Abstractions.Constants.AdvancedPermissionsConstants;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests reading rules for one document type: for the editor, for the explanation in the viewer, and what the
/// answers that existed before gain.
/// </summary>
public sealed class AdvancedPermissionsRulesControllerReadTests
{
    private const string Role = "editors";

    private static readonly Guid Newsroom = Guid.NewGuid();
    private static readonly Guid Page = Guid.NewGuid();
    private static readonly Guid NewsItem = Guid.NewGuid();
    private static readonly Guid Blogpost = Guid.NewGuid();
    private static readonly Guid ElementType = Guid.NewGuid();

    private readonly IDocTypePermissionRepository _repository = Substitute.For<IDocTypePermissionRepository>();
    private readonly IEntityService _entityService = Substitute.For<IEntityService>();
    private readonly IPermissionManagementAuthorizer _authorizer = TestAuthorizers.AllowAll();
    private readonly List<DocTypePermissionEntry> _rows = [];
    private readonly List<IEntitySlim> _pages =
    [
        new DocumentEntitySlim { Id = 1, Key = Newsroom, Path = "-1,1", Name = "Newsroom", ContentTypeKey = Guid.NewGuid() },
        new DocumentEntitySlim { Id = 2, Key = Page, Path = "-1,1,2", Name = "Spring launch", ContentTypeKey = NewsItem },
    ];

    private readonly AdvancedPermissionsRulesController _sut;

    /// <summary>Makes the controller over two pages, two document types and an element type.</summary>
    public AdvancedPermissionsRulesControllerReadTests()
    {
        _repository.GetByRoleAsync(Role, Arg.Any<CancellationToken>())
            .Returns(_ => _rows.Where(row => row.RoleAlias == Role).ToList());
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
        var contentTypes = Substitute.For<IContentTypeService>();
        IContentType[] types =
        [
            ContentType(NewsItem, "News item", "icon-newspaper"),
            ContentType(Blogpost, "blogpost", null),
            ContentType(ElementType, "Quote", null, isElement: true),
        ];
        contentTypes.GetAll().Returns(types);
        contentTypes.Get(Arg.Any<Guid>()).Returns(call => types.FirstOrDefault(type => type.Key == call.Arg<Guid>()));
        var site = new ContentTypeRuleSite();
        _sut = new AdvancedPermissionsRulesController(
            new PermissionRuleService(
                Substitute.For<IAdvancedPermissionService>(), Substitute.For<IPermissionRuleRepository>(),
                new AdvancedPermissionCache(site.Caches), new DocTypePermissionCache(site.Caches),
                Substitute.For<IEventAggregator>(), NullLogger<PermissionRuleService>.Instance),
            contentTypes,
            _authorizer,
            _repository,
            _entityService);
    }

    // ─── For the editor ───────────────────────────────────────────────────────

    /// <summary>One item per page and type, with the ordinary verbs and what the screen shows of the type.</summary>
    [Fact]
    public async Task GetContentTypeRules_ReturnsEachRuleWithItsType()
    {
        Store(Newsroom, NewsItem, "Umb.Document.UpdateOfType");
        Store(Newsroom, NewsItem, "Umb.Document.CreateBelowType");

        var rule = Assert.Single(await GetRules());

        Assert.Equal((Newsroom, NewsItem, "News item", "icon-newspaper"), (rule.NodeKey, rule.ContentTypeKey, rule.Name, rule.Icon));
        Assert.Equal([VerbUpdate, VerbCreate], rule.Entries.Select(entry => entry.Verb));
    }

    /// <summary>
    /// The stamp is the one the save compares with: that of the entries with their ordinary verbs, without the
    /// create rule stored under the same key.
    /// </summary>
    [Fact]
    public async Task GetContentTypeRules_StampIsTheOneTheSaveAccepts()
    {
        Store(Newsroom, NewsItem, "Umb.Document.UpdateOfType");
        Store(Newsroom, NewsItem, VerbCreateOfType);

        var rule = Assert.Single(await GetRules());

        Assert.Equal(PermissionStamp.Compute(ContentTypeRuleEntries.Read(_rows)), rule.Stamp);
    }

    /// <summary>Create rules and rows of other packages are no rules for a type.</summary>
    [Fact]
    public async Task GetContentTypeRules_LeavesOutEverythingElse()
    {
        Store(Newsroom, NewsItem, VerbCreateOfType);
        Store(Newsroom, NewsItem, "Another.Package.Verb");
        Store(Newsroom, NewsItem, VerbUpdate);

        Assert.Empty(await GetRules());
    }

    /// <summary>The defaults are included, and the rules of one page are sorted by name as people read it.</summary>
    [Fact]
    public async Task GetContentTypeRules_IncludesTheDefaults_SortedByNameWithinAPage()
    {
        Store(VirtualRootNodeKey, NewsItem, "Umb.Document.DeleteOfType");
        Store(Newsroom, NewsItem, "Umb.Document.UpdateOfType");
        Store(VirtualRootNodeKey, Blogpost, "Umb.Document.DeleteOfType");

        var rules = await GetRules();

        Assert.Equal(3, rules.Count);
        Assert.Equal(["blogpost", "News item"], rules.Where(rule => rule.NodeKey == VirtualRootNodeKey).Select(rule => rule.Name));
    }

    /// <summary>
    /// Pages the admin can't see in the tree are left out: outside their start nodes, in the recycle bin, or gone.
    /// </summary>
    [Fact]
    public async Task GetContentTypeRules_LeavesOutPagesThatAreNotInTheTree()
    {
        _pages.Add(new DocumentEntitySlim { Id = 3, Key = Guid.NewGuid(), Path = "-1,3" });
        _pages.Add(new DocumentEntitySlim { Id = 4, Key = Guid.NewGuid(), Path = "-1,-20,4", Trashed = true });
        _authorizer.CanSeeNode("-1,3").Returns(false);
        Store(_pages[2].Key, NewsItem, "Umb.Document.UpdateOfType");
        Store(_pages[3].Key, NewsItem, "Umb.Document.UpdateOfType");
        Store(Guid.NewGuid(), NewsItem, "Umb.Document.UpdateOfType");

        Assert.Empty(await GetRules());
    }

    /// <summary>A type that is gone, or that isn't a document type.</summary>
    [Fact]
    public async Task GetContentTypeRules_LeavesOutTypesThatAreNoDocumentTypes()
    {
        Store(Newsroom, Guid.NewGuid(), "Umb.Document.UpdateOfType");
        Store(Newsroom, ElementType, "Umb.Document.UpdateOfType");

        Assert.Empty(await GetRules());
    }

    /// <summary>A database accepts a limited number of parameters, so many pages are asked for in parts.</summary>
    [Fact]
    public async Task GetContentTypeRules_ManyPages_AreReadInBatches()
    {
        for (var i = 0; i < 2500; i++)
        {
            Store(Guid.NewGuid(), NewsItem, "Umb.Document.UpdateOfType");
        }

        await GetRules();

        _entityService.Received(3).GetAll(UmbracoObjectTypes.Document, Arg.Is<Guid[]>(keys => keys.Length > 0 && keys.Length <= 1000));
    }

    /// <summary>No rules: Umbraco is not asked for pages. An empty list means "all of them" to it.</summary>
    [Fact]
    public async Task GetContentTypeRules_NoRules_LoadsNothing()
    {
        Store(VirtualRootNodeKey, NewsItem, "Umb.Document.UpdateOfType");

        Assert.Single(await GetRules());

        Assert.Empty(_entityService.ReceivedCalls());
    }

    // ─── For the explanation in the viewer ────────────────────────────────────

    /// <summary>The rules that reach the page: of its own type, for the permission, of every user group.</summary>
    [Fact]
    public async Task GetContentTypeRulesForPath_ReturnsTheRulesThatReachThePage()
    {
        Store(Newsroom, NewsItem, "Umb.Document.UpdateOfType");
        Store(Newsroom, NewsItem, "Umb.Document.UpdateOfType", "writers");
        Store(VirtualRootNodeKey, NewsItem, "Umb.Document.UpdateOfType");
        Store(Newsroom, NewsItem, "Umb.Document.DeleteOfType");
        Store(Newsroom, NewsItem, VerbCreateOfType);
        Store(Newsroom, Blogpost, "Umb.Document.UpdateOfType");
        Store(Guid.NewGuid(), NewsItem, "Umb.Document.UpdateOfType");

        var body = await GetForPath(Page, VerbUpdate);

        Assert.Equal((NewsItem, "News item"), (body.ContentTypeKey, body.ContentTypeName));
        Assert.Equal(
            [(Newsroom, Role), (Newsroom, "writers"), (VirtualRootNodeKey, Role)],
            body.Entries.Select(entry => (entry.NodeKey, entry.RoleAlias)));
        Assert.All(body.Entries, entry => Assert.Equal(VerbUpdate, entry.Verb));
    }

    /// <summary>A rule on the page itself is about the pages below it and has no say here.</summary>
    [Fact]
    public async Task GetContentTypeRulesForPath_LeavesOutARuleOnThePageItself()
    {
        Store(Page, NewsItem, "Umb.Document.UpdateOfType");

        Assert.Empty((await GetForPath(Page, VerbUpdate)).Entries);
    }

    /// <summary>Sorting can't be limited to a type, and the content root has none.</summary>
    /// <param name="onTheRoot">Whether the content root is asked for.</param>
    /// <param name="verb">The permission.</param>
    [Theory]
    [InlineData(true, VerbUpdate)]
    [InlineData(false, VerbSort)]
    [InlineData(false, "Another.Package.Verb")]
    public async Task GetContentTypeRulesForPath_NothingToSay_IsEmpty(bool onTheRoot, string verb)
    {
        Store(VirtualRootNodeKey, NewsItem, "Umb.Document.UpdateOfType");
        Store(VirtualRootNodeKey, NewsItem, verb);

        Assert.Empty((await GetForPath(onTheRoot ? VirtualRootNodeKey : Page, verb)).Entries);
    }

    /// <summary>A page that doesn't exist, for example because it was just deleted.</summary>
    [Fact]
    public async Task GetContentTypeRulesForPath_UnknownPage_IsEmpty()
    {
        Store(VirtualRootNodeKey, NewsItem, "Umb.Document.UpdateOfType");

        var body = await GetForPath(Guid.NewGuid(), VerbUpdate);

        Assert.Null(body.ContentTypeKey);
        Assert.Empty(body.Entries);
    }

    /// <summary>The same check as on the explanation of the general rules.</summary>
    [Fact]
    public async Task GetContentTypeRulesForPath_PageOutsideTheStartNodes_Is403()
    {
        _authorizer.CanSeeNode("-1,1,2").Returns(false);

        var result = await _sut.GetContentTypeRulesForPath(CancellationToken.None, Page, VerbUpdate);

        Assert.Equal(StatusCodes.Status403Forbidden, Assert.IsType<ObjectResult>(result).StatusCode);
    }

    // ─── What existing answers gain ───────────────────────────────────────────

    /// <summary>The viewer can tell a rule for a type from a general one.</summary>
    [Fact]
    public async Task Effective_NamesTheTypeOfARuleForAType()
    {
        var site = new ContentTypeRuleSite();
        site.AddTypeRule(site.Newsroom, PermissionState.Allow);

        var permissions = await Effective(site);

        var update = Assert.Single(permissions, permission => permission.Verb == VerbUpdate);
        Assert.Equal(site.NewsItemType, Assert.Single(update.Reasoning).ContentTypeKey);
    }

    /// <summary>
    /// Without such rules the answer is the one of earlier releases, but for one new property that is empty. The
    /// text below is what 19.0.2 answers for one permission.
    /// </summary>
    [Fact]
    public async Task Effective_WithoutRulesForAType_OnlyGainsAnEmptyProperty()
    {
        var site = new ContentTypeRuleSite();
        site.AddGeneralRule(site.Newsroom, PermissionState.Allow);

        var update = Assert.Single(await Effective(site), permission => permission.Verb == VerbUpdate);
        var json = JsonSerializer.SerializeToNode(update, new JsonSerializerOptions(JsonSerializerDefaults.Web))!.AsObject();
        var reasoning = json["reasoning"]![0]!.AsObject();

        Assert.True(reasoning.TryGetPropertyValue("contentTypeKey", out var added));
        Assert.Null(added);
        reasoning.Remove("contentTypeKey");
        Assert.True(JsonNode.DeepEquals(
            JsonNode.Parse(
                $$"""
                {
                  "verb": "Umb.Document.Update",
                  "isAllowed": true,
                  "isExplicit": false,
                  "reasoning": [{
                    "contributingRole": "writers",
                    "state": "Allow",
                    "isExplicit": false,
                    "sourceNodeKey": "{{site.Newsroom}}",
                    "sourceScope": "ThisNodeAndDescendants",
                    "isFromGroupDefault": false,
                    "isPriorityOverride": false
                  }],
                  "wasPriorityOverrideActive": false,
                  "suppressedReasoning": []
                }
                """),
            json));
    }

    /// <summary>"Only pages with rules" also shows a page that only has a rule for a type.</summary>
    [Fact]
    public async Task PagesWithRules_IncludeAPageWithOnlyARuleForAType()
    {
        Store(Newsroom, NewsItem, "Umb.Document.UpdateOfType");
        Store(Page, NewsItem, VerbCreateOfType);
        var general = Substitute.For<IAdvancedPermissionRepository>();
        general.GetByRoleAsync(Role, Arg.Any<CancellationToken>()).Returns([]);
        var controller = new AdvancedPermissionsRuleTreeController(general, _entityService, _authorizer, _repository);

        var result = await controller.GetNodesWithRules(new RuleTreeRequestModel(Role), CancellationToken.None);

        var node = Assert.Single(Assert.IsAssignableFrom<IReadOnlyList<RuleTreeNodeResponseModel>>(Assert.IsType<OkObjectResult>(result).Value));
        Assert.Equal(Newsroom, node.Key);
        Assert.Empty(node.Entries);
    }

    private static async Task<IReadOnlyList<EffectivePermissionItem>> Effective(ContentTypeRuleSite site)
    {
        var controller = new AdvancedPermissionsEffectiveController(
            site.Service, site.Entities, Substitute.For<IStartNodeAccessService>(), TestAuthorizers.AllowAll(), site.Caches);
        var result = await controller.GetEffectiveForUser(CancellationToken.None, site.User.Key, site.NewsItems[0]);
        return Assert.IsType<EffectivePermissionsResponseModel>(Assert.IsType<OkObjectResult>(result).Value).Permissions;
    }

    private async Task<IReadOnlyList<ContentTypeRuleResponseModel>> GetRules() =>
        Assert.IsAssignableFrom<IReadOnlyList<ContentTypeRuleResponseModel>>(
            Assert.IsType<OkObjectResult>(await _sut.GetContentTypeRules(CancellationToken.None, Role)).Value);

    private async Task<ContentTypeRulesForPathResponseModel> GetForPath(Guid node, string verb) =>
        Assert.IsType<ContentTypeRulesForPathResponseModel>(
            Assert.IsType<OkObjectResult>(await _sut.GetContentTypeRulesForPath(CancellationToken.None, node, verb)).Value);

    private void Store(Guid node, Guid type, string verb, string role = Role) =>
        _rows.Add(new DocTypePermissionEntry(Guid.NewGuid(), node, type, role, verb, PermissionState.Allow, PermissionScope.DescendantsOnly));

    private static IContentType ContentType(Guid key, string name, string? icon, bool isElement = false)
    {
        var type = Substitute.For<IContentType>();
        type.Key.Returns(key);
        type.Name.Returns(name);
        type.Icon.Returns(icon);
        type.IsElement.Returns(isElement);
        return type;
    }
}
