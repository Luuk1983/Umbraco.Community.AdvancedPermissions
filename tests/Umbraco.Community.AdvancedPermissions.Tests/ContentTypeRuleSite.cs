using Microsoft.Extensions.Logging;
using NSubstitute;
using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Events;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Persistence.Querying;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Core.Services;
using Umbraco.Community.AdvancedPermissions.Services;
using static Umbraco.Community.AdvancedPermissions.Abstractions.Constants.AdvancedPermissionsConstants;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// A small site for tests about rules for one document type: Newsroom with a number of News items below it, one
/// user in the group Writers, and the real resolution over stored rules a test fills in. Every call to the
/// stores and to Umbraco's entity service can be counted, because each stands for a database query.
/// </summary>
internal sealed class ContentTypeRuleSite
{
    /// <summary>The user group of <see cref="User"/>.</summary>
    public const string Writers = "writers";

    private const int NewsroomId = 1000;

    /// <summary>Builds the site.</summary>
    /// <param name="newsItems">How many News items are below Newsroom.</param>
    /// <param name="withContentTypeRules">
    /// Whether the permission service knows about rules for one document type. Without, it is built with the
    /// constructor of earlier releases, which is what the call counts are compared with.
    /// </param>
    public ContentTypeRuleSite(int newsItems = 1, bool withContentTypeRules = true)
    {
        NewsItems = Enumerable.Range(0, newsItems).Select(_ => Guid.NewGuid()).ToList();

        var pages = new Dictionary<int, IEntitySlim>
        {
            [NewsroomId] = Page(NewsroomId, Newsroom, $"-1,{NewsroomId}", NewsroomType),
        };
        for (var i = 0; i < newsItems; i++)
        {
            var id = NewsroomId + 1 + i;
            pages[id] = Page(id, NewsItems[i], $"-1,{NewsroomId},{id}", NewsItemType);
        }

        var byKey = pages.Values.ToDictionary(page => page.Key);
        Entities.GetAllPaths(UmbracoObjectTypes.Document, Arg.Any<Guid[]>()).Returns(call =>
            call.Arg<Guid[]>()
                .Where(byKey.ContainsKey)
                .Select(key => new TreeEntityPath { Id = byKey[key].Id, Key = key, Path = byKey[key].Path })
                .ToList());
        Entities.GetAll(UmbracoObjectTypes.Document, Arg.Any<int[]>()).Returns(call => ById(call.Arg<int[]>()));
        Entities.GetAll(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<int[]>()).Returns(call => ById(call.Arg<int[]>()));
        Entities.Get(Arg.Any<Guid>(), UmbracoObjectTypes.Document).Returns(call => byKey.GetValueOrDefault(call.Arg<Guid>()));
        Entities
            .GetPagedDescendants(NewsroomId, UmbracoObjectTypes.Document, Arg.Any<long>(), Arg.Any<int>(), out Arg.Any<long>(), Arg.Any<IQuery<IUmbracoEntity>?>(), Arg.Any<Ordering?>())
            .Returns(call =>
            {
                call[4] = (long)newsItems;
                return pages.Values.Skip(1).Skip((int)((long)call[2] * (int)call[3])).Take((int)call[3]).ToList();
            });

        Rules.GetByRoleAsync(Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(call => GeneralRules.Where(rule => rule.RoleAlias == call.Arg<string>()).ToList());
        ContentTypeRules.GetByRoleAsync(Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(call => TypeRules.Where(rule => rule.RoleAlias == call.Arg<string>()).ToList());

        var group = Substitute.For<IReadOnlyUserGroup>();
        group.Alias.Returns(Writers);
        group.StartContentId.Returns(Umbraco.Cms.Core.Constants.System.Root);
        group.AllowedSections.Returns([Umbraco.Cms.Core.Constants.Applications.Content]);
        User.Key.Returns(Guid.NewGuid());
        User.Groups.Returns([group]);
        User.StartContentIds.Returns([]);
        User.AllowedSections.Returns([Umbraco.Cms.Core.Constants.Applications.Content]);
        Users.GetAsync(Arg.Any<Guid>()).Returns(Task.FromResult<IUser?>(User));

        var logger = Substitute.For<ILogger<AdvancedPermissionService>>();
        var events = Substitute.For<IEventAggregator>();
        Service = withContentTypeRules
            ? new AdvancedPermissionService(
                Rules, new PermissionResolver(), Users, new AdvancedPermissionCache(Caches), events, logger,
                ContentTypeRules, new DocTypePermissionCache(Caches), Entities, Caches)
            : new AdvancedPermissionService(
                Rules, new PermissionResolver(), Users, new AdvancedPermissionCache(Caches), events, logger);
        ContentService = new AdvancedContentPermissionService(Service, Entities, Caches, Substitute.For<ILanguageService>(), Users);

        IEnumerable<IEntitySlim> ById(int[] ids) => ids.Where(pages.ContainsKey).Select(id => pages[id]).ToList();
    }

    /// <summary>The page the rules are usually on.</summary>
    public Guid Newsroom { get; } = Guid.NewGuid();

    /// <summary>The document type of <see cref="Newsroom"/>.</summary>
    public Guid NewsroomType { get; } = Guid.NewGuid();

    /// <summary>The document type of every page below it.</summary>
    public Guid NewsItemType { get; } = Guid.NewGuid();

    /// <summary>The pages below Newsroom.</summary>
    public IReadOnlyList<Guid> NewsItems { get; }

    /// <summary>The stored rules for every document type.</summary>
    public List<AdvancedPermissionEntry> GeneralRules { get; } = [];

    /// <summary>What is stored in the document type table.</summary>
    public List<DocTypePermissionEntry> TypeRules { get; } = [];

    /// <summary>Caches that work, unlike the no-op ones most tests use.</summary>
    public AppCaches Caches { get; } = new(
        new ObjectCacheAppCache(), new DictionaryAppCache(), new IsolatedCaches(_ => new ObjectCacheAppCache()));

    /// <summary>Umbraco's entity service.</summary>
    public IEntityService Entities { get; } = Substitute.For<IEntityService>();

    /// <summary>Umbraco's user service.</summary>
    public IUserService Users { get; } = Substitute.For<IUserService>();

    /// <summary>The store of the general rules.</summary>
    public IAdvancedPermissionRepository Rules { get; } = Substitute.For<IAdvancedPermissionRepository>();

    /// <summary>The store of the document type table.</summary>
    public IDocTypePermissionRepository ContentTypeRules { get; } = Substitute.For<IDocTypePermissionRepository>();

    /// <summary>A user in the group Writers, with the whole tree as start node.</summary>
    public IUser User { get; } = Substitute.For<IUser>();

    /// <summary>The permission service.</summary>
    public AdvancedPermissionService Service { get; }

    /// <summary>What Umbraco asks for the permissions of a page, on top of <see cref="Service"/>.</summary>
    public AdvancedContentPermissionService ContentService { get; }

    /// <summary>The path to the first News item.</summary>
    public IReadOnlyList<Guid> PathToNewsItem => [Newsroom, NewsItems[0]];

    /// <summary>Stores a rule for the document type of the News items.</summary>
    /// <param name="node">The page it is on, or the virtual root.</param>
    /// <param name="state">Allow or Deny.</param>
    /// <param name="verb">The stored verb.</param>
    public void AddTypeRule(Guid node, PermissionState state, string verb = "Umb.Document.UpdateOfType") =>
        TypeRules.Add(new DocTypePermissionEntry(
            Guid.NewGuid(), node, NewsItemType, Writers, verb, state,
            node == VirtualRootNodeKey ? PermissionScope.ThisNodeAndDescendants : PermissionScope.DescendantsOnly));

    /// <summary>Stores a rule for every document type.</summary>
    /// <param name="node">The page it is on, or the virtual root.</param>
    /// <param name="state">Allow or Deny.</param>
    /// <param name="verb">The verb.</param>
    public void AddGeneralRule(Guid node, PermissionState state, string verb = VerbUpdate) =>
        GeneralRules.Add(new AdvancedPermissionEntry(
            Guid.NewGuid(), node, Writers, verb, state, PermissionScope.ThisNodeAndDescendants));

    /// <summary>How often the entity service was asked for something. Each call is a database query.</summary>
    /// <returns>The number of calls.</returns>
    public int EntityCalls() => Entities.ReceivedCalls().Count();

    /// <summary>How often the document type table was read.</summary>
    /// <returns>The number of calls.</returns>
    public int ContentTypeRuleReads() => ContentTypeRules.ReceivedCalls().Count();

    /// <summary>Makes a page as Umbraco loads it, with its document type.</summary>
    /// <param name="id">The id.</param>
    /// <param name="key">The key.</param>
    /// <param name="path">The materialised path.</param>
    /// <param name="contentTypeKey">The document type.</param>
    /// <returns>The page.</returns>
    private static IEntitySlim Page(int id, Guid key, string path, Guid contentTypeKey) =>
        new DocumentEntitySlim { Id = id, Key = key, Path = path, ContentTypeKey = contentTypeKey };
}
