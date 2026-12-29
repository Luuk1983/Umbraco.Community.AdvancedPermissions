using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using NSubstitute;
using Umbraco.Cms.Core.Events;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.PublishedContent;
using Umbraco.Cms.Core.Models.ServerEvents;
using Umbraco.Cms.Core.Preview;
using Umbraco.Cms.Core.Security;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Core.Services.AuthorizationStatus;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Controllers;
using Umbraco.Community.AdvancedPermissions.Core.Services;
using Umbraco.Community.AdvancedPermissions.Preview;
using Umbraco.Community.AdvancedPermissions.ServerEvents;
using Umbraco.Community.AdvancedPermissions.Services;
using Umbraco.Community.AdvancedPermissions.Services.StartNodes;
using static Umbraco.Community.AdvancedPermissions.Abstractions.Constants.AdvancedPermissionsConstants;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests that rules for one document type count wherever permissions are checked, and that they cost nothing
/// for a page that doesn't need them: permissions are calculated all the time, so the calls that stand for a
/// database query are counted and compared with a service that knows nothing about such rules.
/// </summary>
public sealed class AdvancedPermissionServiceContentTypeRuleTests
{
    private static readonly HashSet<string> Update = [VerbUpdate];

    // ─── They count everywhere ────────────────────────────────────────────────

    /// <summary>Through every way to resolve permissions for a user or a user group.</summary>
    [Fact]
    public async Task RuleForTheType_CountsInEveryWayToResolve()
    {
        var site = new ContentTypeRuleSite();
        site.AddTypeRule(site.Newsroom, PermissionState.Allow);
        var page = site.NewsItems[0];

        var all = await site.Service.ResolveAllAsync(site.User.Key, page, site.PathToNewsItem);
        var one = await site.Service.ResolveAsync(site.User.Key, page, site.PathToNewsItem, VerbUpdate);
        var group = await site.Service.ResolveForRoleAsync(ContentTypeRuleSite.Writers, page, site.PathToNewsItem);

        Assert.All([all[VerbUpdate], one, group[VerbUpdate]], result =>
        {
            Assert.True(result.IsAllowed);
            Assert.Equal(site.NewsItemType, Assert.Single(result.Reasoning).ContentTypeKey);
        });
        Assert.False(all[VerbDelete].IsAllowed);
    }

    /// <summary>The page the rule is on has another type, and is not below itself.</summary>
    [Fact]
    public async Task RuleForTheType_DoesNotCountForThePageItIsOn()
    {
        var site = new ContentTypeRuleSite();
        site.AddTypeRule(site.Newsroom, PermissionState.Allow);

        var result = await site.Service.ResolveAsync(site.User.Key, site.Newsroom, [site.Newsroom], VerbUpdate);

        Assert.False(result.IsAllowed);
    }

    /// <summary>What Umbraco asks before it lets somebody edit.</summary>
    [Fact]
    public async Task ContentPermissionService_UsesTheRule()
    {
        var site = new ContentTypeRuleSite();
        site.AddTypeRule(site.Newsroom, PermissionState.Allow);
        var page = site.NewsItems[0];

        Assert.Equal(ContentAuthorizationStatus.Success, await site.ContentService.AuthorizeAccessAsync(site.User, [page], Update));
        Assert.Equal(
            ContentAuthorizationStatus.UnauthorizedMissingPermissionAccess,
            await site.ContentService.AuthorizeAccessAsync(site.User, [site.Newsroom], Update));
        Assert.Equal([page], await site.ContentService.FilterAuthorizedAccessAsync(site.User, [site.Newsroom, page], Update));
        Assert.Equal(ContentAuthorizationStatus.Success, await site.ContentService.AuthorizeDescendantsAccessAsync(site.User, site.Newsroom, Update));
        Assert.Contains(VerbUpdate, Assert.Single(await site.ContentService.GetPermissionsAsync(site.User, [page])).Permissions);
    }

    /// <summary>The website preview asks for Read.</summary>
    [Fact]
    public void Preview_UsesTheRule()
    {
        var site = new ContentTypeRuleSite();
        site.AddGeneralRule(VirtualRootNodeKey, PermissionState.Allow, VerbRead);
        site.AddTypeRule(site.Newsroom, PermissionState.Deny, "Umb.Document.ReadOfType");
        var security = Substitute.For<IBackOfficeSecurityAccessor>();
        security.BackOfficeSecurity!.CurrentUser.Returns(site.User);
        site.User.IsApproved.Returns(true);
        var session = Substitute.For<IPreviewSessionService>();
        session.IsActive().Returns(true);
        var preview = new AdvancedPreviewAccessEvaluator(
            session, security, site.Entities, site.Caches, site.Service, Substitute.For<IElementNodePermissionService>());

        Assert.True(preview.CanPreviewDocument(Draft(site.Newsroom, "-1,1000")));
        Assert.False(preview.CanPreviewDocument(Draft(site.NewsItems[0], "-1,1000,1001")));
        AssertTypeWasNotReadSeparately(site);

        static IPublishedContent Draft(Guid key, string path)
        {
            var content = Substitute.For<IPublishedContent>();
            content.Key.Returns(key);
            content.Path.Returns(path);
            return content;
        }
    }

    /// <summary>Umbraco's live events are only for people who may read the page.</summary>
    [Fact]
    public async Task ServerEvents_UseTheRule()
    {
        var site = new ContentTypeRuleSite();
        site.AddGeneralRule(VirtualRootNodeKey, PermissionState.Allow, VerbRead);
        site.AddTypeRule(site.Newsroom, PermissionState.Deny, "Umb.Document.ReadOfType");
        var filter = new DocumentReadServerEventAccessFilter(site.Service, site.Entities, site.Caches);

        Assert.True(await filter.HasAccessAsync(site.User, new ServerEventRoutingContext { EntityPath = "-1,1000" }));
        Assert.False(await filter.HasAccessAsync(site.User, new ServerEventRoutingContext { EntityPath = "-1,1000,1001" }));
        AssertTypeWasNotReadSeparately(site);
    }

    /// <summary>The Access Viewer.</summary>
    [Fact]
    public async Task Viewer_UsesTheRule_WithoutReadingTheTypeSeparately()
    {
        var site = new ContentTypeRuleSite();
        site.AddTypeRule(site.Newsroom, PermissionState.Allow);
        var controller = new AdvancedPermissionsEffectiveController(
            site.Service, site.Entities, Substitute.For<IStartNodeAccessService>(), TestAuthorizers.AllowAll(), site.Caches);

        await controller.GetEffectiveForUser(CancellationToken.None, site.User.Key, site.NewsItems[0]);
        await controller.GetEffectiveForRole(CancellationToken.None, ContentTypeRuleSite.Writers, site.NewsItems[0]);

        AssertTypeWasNotReadSeparately(site);
    }

    // ─── Where they don't count ───────────────────────────────────────────────

    /// <summary>The content root and the recycle bin are no pages.</summary>
    [Fact]
    public async Task ContentRootAndRecycleBin_TheRuleDoesNotCount()
    {
        var site = new ContentTypeRuleSite();
        site.AddTypeRule(VirtualRootNodeKey, PermissionState.Allow);

        var result = await site.Service.ResolveAsync(site.User.Key, VirtualRootNodeKey, [VirtualRootNodeKey], VerbUpdate);

        Assert.False(result.IsAllowed);
        Assert.Equal(0, site.EntityCalls());
    }

    /// <summary>A key nobody knows, for example of a page that is not saved yet, is no reason to fail.</summary>
    [Fact]
    public async Task PageThatDoesNotExist_TheRuleDoesNotCount()
    {
        var site = new ContentTypeRuleSite();
        site.AddTypeRule(VirtualRootNodeKey, PermissionState.Allow);
        var unknown = Guid.NewGuid();

        var result = await site.Service.ResolveAsync(site.User.Key, unknown, [unknown], VerbUpdate);

        Assert.False(result.IsAllowed);
    }

    /// <summary>Code written against an earlier release creates the service itself. It keeps working.</summary>
    [Fact]
    public async Task OldConstructor_WorksWithoutTheRules()
    {
        var site = new ContentTypeRuleSite(withContentTypeRules: false);
        site.AddGeneralRule(site.Newsroom, PermissionState.Allow);
        site.AddTypeRule(site.Newsroom, PermissionState.Deny);

        var result = await site.Service.ResolveAsync(site.User.Key, site.NewsItems[0], site.PathToNewsItem, VerbUpdate);

        Assert.True(result.IsAllowed);
        Assert.Equal(0, site.ContentTypeRuleReads());
    }

    /// <summary>In a site the container builds the service, and has to pick the constructor with the rules.</summary>
    [Fact]
    public async Task Container_BuildsTheServiceWithTheRules()
    {
        var site = new ContentTypeRuleSite();
        site.AddTypeRule(site.Newsroom, PermissionState.Allow);
        await using var container = new ServiceCollection()
            .AddLogging()
            .AddSingleton(site.Rules)
            .AddSingleton(site.ContentTypeRules)
            .AddSingleton(site.Users)
            .AddSingleton(site.Entities)
            .AddSingleton(site.Caches)
            .AddSingleton(Substitute.For<IEventAggregator>())
            .AddSingleton<IPermissionResolver, PermissionResolver>()
            .AddSingleton<AdvancedPermissionCache>()
            .AddSingleton<DocTypePermissionCache>()
            .AddSingleton<IAdvancedPermissionService, AdvancedPermissionService>()
            .BuildServiceProvider();

        var result = await container.GetRequiredService<IAdvancedPermissionService>()
            .ResolveAsync(site.User.Key, site.NewsItems[0], site.PathToNewsItem, VerbUpdate);

        Assert.True(result.IsAllowed);
    }

    // ─── What it costs ────────────────────────────────────────────────────────

    /// <summary>
    /// No rule for a type on the path: the document type of the page is not looked up and the answer is the one
    /// of an earlier release.
    /// </summary>
    /// <param name="onAnotherBranch">Whether there is a rule, on a page this one isn't below.</param>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task NoRuleOnThePath_NothingIsLookedUp(bool onAnotherBranch)
    {
        var site = new ContentTypeRuleSite();
        var before = new ContentTypeRuleSite(withContentTypeRules: false);
        site.AddGeneralRule(VirtualRootNodeKey, PermissionState.Allow);
        before.AddGeneralRule(VirtualRootNodeKey, PermissionState.Allow);
        if (onAnotherBranch)
        {
            site.AddTypeRule(Guid.NewGuid(), PermissionState.Deny);
        }

        var result = await site.Service.ResolveAllAsync(site.User.Key, site.NewsItems[0], site.PathToNewsItem);
        var expected = await before.Service.ResolveAllAsync(before.User.Key, before.NewsItems[0], before.PathToNewsItem);

        Assert.Equal(0, site.EntityCalls());
        Assert.Equal(
            expected.Select(pair => (pair.Key, pair.Value.IsAllowed, pair.Value.IsExplicit, pair.Value.Reasoning.Count)),
            result.Select(pair => (pair.Key, pair.Value.IsAllowed, pair.Value.IsExplicit, pair.Value.Reasoning.Count)));
    }

    /// <summary>
    /// The table is read once per user group and then never again, however many pages follow. The groups here are
    /// Writers and All Users.
    /// </summary>
    [Fact]
    public async Task Rules_AreReadOncePerUserGroup()
    {
        var site = new ContentTypeRuleSite(newsItems: 50);

        await site.ContentService.GetPermissionsAsync(site.User, site.NewsItems);

        Assert.Equal(2, site.ContentTypeRuleReads());
    }

    /// <summary>The create rules use the same cache, so a group is not read twice for the two purposes.</summary>
    [Fact]
    public async Task Rules_AreNotReadAgainWhenTheCreateRulesAlreadyDid()
    {
        var site = new ContentTypeRuleSite();
        var cache = new DocTypePermissionCache(site.Caches);
        cache.SetRoleEntries(ContentTypeRuleSite.Writers, []);
        cache.SetRoleEntries(EveryoneRoleAlias, []);

        await site.Service.ResolveAllAsync(site.User.Key, site.NewsItems[0], site.PathToNewsItem);

        Assert.Equal(0, site.ContentTypeRuleReads());
    }

    /// <summary>
    /// An answer that is in the cache costs what it always did: not one extra call, and nothing is stored for a
    /// page whose answer is known.
    /// </summary>
    [Fact]
    public async Task CachedAnswer_DoesNotLookAtTheRules()
    {
        var site = new ContentTypeRuleSite();
        site.AddTypeRule(VirtualRootNodeKey, PermissionState.Allow);
        await site.ContentService.GetPermissionsAsync(site.User, site.NewsItems);
        site.Caches.RuntimeCache.ClearByKey("UAP.DocType.");
        site.Caches.RuntimeCache.ClearByKey("UAP.NodeType.");
        site.ContentTypeRules.ClearReceivedCalls();
        site.Entities.ClearReceivedCalls();

        await site.ContentService.GetPermissionsAsync(site.User, site.NewsItems);

        Assert.Equal(0, site.ContentTypeRuleReads());
        Assert.Empty(site.Caches.RuntimeCache.SearchByKey("UAP.NodeType."));
        Assert.Equal(2, site.EntityCalls());
    }

    /// <summary>The ways Umbraco checks many pages at once.</summary>
    public static readonly TheoryData<string, int> ManyPages = new()
    {
        { nameof(AdvancedContentPermissionService.GetPermissionsAsync), 1 },
        { nameof(AdvancedContentPermissionService.GetPermissionsAsync), 500 },
        { nameof(AdvancedContentPermissionService.FilterAuthorizedAccessAsync), 1 },
        { nameof(AdvancedContentPermissionService.FilterAuthorizedAccessAsync), 500 },
        { nameof(AdvancedContentPermissionService.AuthorizeAccessAsync), 1 },
        { nameof(AdvancedContentPermissionService.AuthorizeAccessAsync), 500 },
        { nameof(AdvancedContentPermissionService.AuthorizeDescendantsAccessAsync), 1 },
        { nameof(AdvancedContentPermissionService.AuthorizeDescendantsAccessAsync), 500 },
    };

    /// <summary>
    /// Without rules for a type, and with one for the whole site, checking pages asks Umbraco exactly as often as
    /// an earlier release does.
    /// </summary>
    /// <param name="check">The method that is called.</param>
    /// <param name="pages">How many pages it is about.</param>
    [Theory]
    [MemberData(nameof(ManyPages))]
    public async Task ManyPages_TakeAsManyCallsAsBefore(string check, int pages)
    {
        var before = await CallsFor(new ContentTypeRuleSite(pages, withContentTypeRules: false));
        var withoutRules = new ContentTypeRuleSite(pages);
        var withRule = new ContentTypeRuleSite(pages);
        withRule.AddTypeRule(VirtualRootNodeKey, PermissionState.Allow);

        Assert.Equal(before, await CallsFor(withoutRules));
        Assert.Equal(before, await CallsFor(withRule));
        Assert.True((await withRule.Service.ResolveAsync(
            withRule.User.Key, withRule.NewsItems[^1], [withRule.Newsroom, withRule.NewsItems[^1]], VerbUpdate)).IsAllowed);

        async Task<int> CallsFor(ContentTypeRuleSite site)
        {
            // Only allowed pages are all looked at: a refusal stops at the first one.
            site.AddGeneralRule(site.Newsroom, PermissionState.Allow);
            site.Entities.ClearReceivedCalls();
            switch (check)
            {
                case nameof(AdvancedContentPermissionService.GetPermissionsAsync):
                    await site.ContentService.GetPermissionsAsync(site.User, site.NewsItems);
                    break;
                case nameof(AdvancedContentPermissionService.FilterAuthorizedAccessAsync):
                    await site.ContentService.FilterAuthorizedAccessAsync(site.User, site.NewsItems, Update);
                    break;
                case nameof(AdvancedContentPermissionService.AuthorizeAccessAsync):
                    await site.ContentService.AuthorizeAccessAsync(site.User, site.NewsItems, Update);
                    break;
                default:
                    await site.ContentService.AuthorizeDescendantsAccessAsync(site.User, site.Newsroom, Update);
                    break;
            }

            return site.EntityCalls();
        }
    }

    /// <summary>A site without rules for a type doesn't fill a cache for nothing, once that is known.</summary>
    [Fact]
    public async Task WithoutRules_TheTypesAreNotStored()
    {
        var site = new ContentTypeRuleSite(newsItems: 20);
        site.AddTypeRule(VirtualRootNodeKey, PermissionState.Deny, VerbCreateOfType);
        await site.Service.ResolveAllAsync(site.User.Key, site.Newsroom, [site.Newsroom]);

        await site.ContentService.GetPermissionsAsync(site.User, site.NewsItems);

        Assert.Empty(site.Caches.RuntimeCache.SearchByKey("UAP.NodeType."));
    }

    /// <summary>
    /// Somebody who calls the service directly has not loaded the page. Its type is then read once and kept, for
    /// every user.
    /// </summary>
    [Fact]
    public async Task UnknownType_IsReadOnceAndKept()
    {
        var site = new ContentTypeRuleSite();
        site.AddTypeRule(VirtualRootNodeKey, PermissionState.Allow);

        await site.Service.ResolveAllAsync(site.User.Key, site.NewsItems[0], site.PathToNewsItem);
        await site.Service.ResolveAllAsync(Guid.NewGuid(), site.NewsItems[0], site.PathToNewsItem);
        await site.Service.ResolveForRoleAsync(ContentTypeRuleSite.Writers, site.NewsItems[0], site.PathToNewsItem);

        Assert.Equal(1, site.EntityCalls());
    }

    /// <summary>
    /// Code can give a page another type. Whoever loads the page then brings the new type along, so an old one is
    /// not used longer than an answer is kept.
    /// </summary>
    [Fact]
    public async Task PageLoadedAgain_ReplacesTheTypeThatWasKept()
    {
        var site = new ContentTypeRuleSite();
        site.AddTypeRule(VirtualRootNodeKey, PermissionState.Allow);
        new ContentTypeOfNodeCache(site.Caches).Set(site.NewsItems[0], Guid.NewGuid());

        var permissions = await site.ContentService.GetPermissionsAsync(site.User, site.NewsItems);

        Assert.Contains(VerbUpdate, Assert.Single(permissions).Permissions);
    }

    /// <summary>The page's type came along with the page: it was never asked for by itself.</summary>
    /// <param name="site">The site.</param>
    private static void AssertTypeWasNotReadSeparately(ContentTypeRuleSite site) =>
        site.Entities.DidNotReceive().Get(Arg.Any<Guid>(), Arg.Any<UmbracoObjectTypes>());
}
