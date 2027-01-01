using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Core.Services;

namespace Umbraco.Community.AdvancedPermissions.Core.Tests;

/// <summary>
/// Pins what the default behaviour does in the Create menu: what counts for document types without a rule of
/// their own, within a user group and between user groups. The page is Newsroom, below Home.
/// </summary>
public class DefaultBehaviourResolutionTests
{
    private const string News = "news";
    private const string Events = "events";
    private const string Shop = "shop";
    private const string AllUsers = AdvancedPermissionsConstants.EveryoneRoleAlias;

    private static readonly Guid Default = AdvancedPermissionsConstants.DefaultBehaviourContentTypeKey;
    private static readonly Guid Site = AdvancedPermissionsConstants.VirtualRootNodeKey;
    private static readonly Guid Home = Guid.NewGuid();
    private static readonly Guid Newsroom = Guid.NewGuid();
    private static readonly Guid Article = Guid.NewGuid();
    private static readonly Guid NewsItem = Guid.NewGuid();
    private static readonly Guid Event = Guid.NewGuid();
    private static readonly Guid ContentPage = Guid.NewGuid();

    private readonly DocTypePermissionResolver _resolver = new();

    /// <summary>
    /// The situations of the design: the rules, the groups of the user, and whether a News item, an Event and
    /// a Content page are in the Create menu of Newsroom.
    /// </summary>
    public static TheoryData<string, DocTypePermissionEntry[], string[], bool, bool, bool> Situations => new()
    {
        {
            "One group with a list",
            [Deny(Newsroom, Default, News), Allow(Newsroom, NewsItem, News)],
            [News], true, false, false
        },
        {
            "Two groups with a list each",
            [
                Deny(Newsroom, Default, News), Allow(Newsroom, NewsItem, News),
                Deny(Newsroom, Default, Events), Allow(Newsroom, Event, Events),
            ],
            [News, Events], true, true, false
        },
        {
            "A group without rules brings nothing back",
            [Deny(Newsroom, Default, News)],
            [News, Shop], false, false, false
        },
        {
            "A rule for a type that is further away",
            [Deny(Newsroom, Default, News), Allow(Site, ContentPage, Shop)],
            [News, Shop], false, false, false
        },
        {
            "Two rules for the same type",
            [Deny(Newsroom, ContentPage, News), Allow(Newsroom, ContentPage, Shop)],
            [News, Shop], true, true, false
        },
        {
            "Two default behaviours",
            [Deny(Newsroom, Default, News), Allow(Newsroom, Default, Shop)],
            [News, Shop], false, false, false
        },
        {
            "All Users closes the site, a group opens a type on the site",
            [Deny(Site, Default, AllUsers), Allow(Site, NewsItem, News)],
            [News], true, false, false
        },
        {
            "All Users closes the site, a group opens a type on the page",
            [Deny(Site, Default, AllUsers), Allow(Newsroom, NewsItem, News)],
            [News], true, false, false
        },
    };

    /// <summary>The key is stored in databases, so it is the same in every version, forever.</summary>
    [Fact]
    public void TheKey_IsTheSameInEveryVersion() =>
        Assert.Equal(Guid.Parse("0fd77936-05ca-496e-b91b-b24a64e06952"), Default);

    /// <summary>The table of the design.</summary>
    /// <param name="situation">What it is about.</param>
    /// <param name="rules">The stored rules.</param>
    /// <param name="groups">The user's groups, without All Users.</param>
    /// <param name="newsItem">Whether a News item can be created.</param>
    /// <param name="event">Whether an Event can be created.</param>
    /// <param name="contentPage">Whether a Content page can be created.</param>
    [Theory]
    [MemberData(nameof(Situations), DisableDiscoveryEnumeration = true)]
    public void Newsroom_ShowsWhatTheDesignSays(
        string situation, DocTypePermissionEntry[] rules, string[] groups, bool newsItem, bool @event, bool contentPage)
    {
        string[] roles = [.. groups, AllUsers];

        Assert.True(
            (newsItem, @event, contentPage) ==
            (IsAllowed(rules, NewsItem, roles), IsAllowed(rules, Event, roles), IsAllowed(rules, ContentPage, roles)),
            situation);
    }

    /// <summary>Within a group place goes before type: closing a page also closes what was opened above it.</summary>
    [Fact]
    public void WithinOneGroup_TheClosestRuleCounts() =>
        Assert.False(IsAllowed([Allow(Home, NewsItem, News), Deny(Newsroom, Default, News)], NewsItem, [News]));

    /// <summary>
    /// On one place the rule for the type goes first, in whatever order they are stored.
    /// </summary>
    /// <param name="onSite">Whether both are on the whole site instead of on a page.</param>
    /// <param name="scope">The scope of both rules.</param>
    /// <param name="below">Whether it is asked for a page below the rules.</param>
    [Theory]
    [InlineData(false, PermissionScope.ThisNodeOnly, false)]
    [InlineData(false, PermissionScope.ThisNodeAndDescendants, false)]
    [InlineData(false, PermissionScope.DescendantsOnly, true)]
    [InlineData(true, PermissionScope.ThisNodeAndDescendants, false)]
    public void WithinOneGroup_OnOnePage_TheTypeGoesFirst(bool onSite, PermissionScope scope, bool below)
    {
        var place = onSite ? Site : Newsroom;
        Guid[] path = below ? [Home, Newsroom, Article] : [Home, Newsroom];
        DocTypePermissionEntry[] rules = [Deny(place, Default, News, scope), Allow(place, NewsItem, News, scope)];

        Assert.True(Resolve(rules, NewsItem, [News], path).IsAllowed);
        Assert.False(Resolve(rules, Event, [News], path).IsAllowed);
        Assert.True(Resolve([rules[1], rules[0]], NewsItem, [News], path).IsAllowed);
    }

    /// <summary>A default behaviour can be for the descendants only.</summary>
    [Fact]
    public void ThisNodeAndDescendants_CanDiffer()
    {
        DocTypePermissionEntry[] rules = [Deny(Newsroom, Default, News, PermissionScope.DescendantsOnly)];

        Assert.True(Resolve(rules, Event, [News], [Home, Newsroom]).IsAllowed);
        Assert.False(Resolve(rules, Event, [News], [Home, Newsroom, Article]).IsAllowed);
    }

    /// <summary>With an override the default behaviour doesn't give way to a rule without one.</summary>
    /// <param name="typeIsFlagged">Whether the rule for the type has an override too.</param>
    /// <param name="allowed">Whether a News item can be created.</param>
    [Theory]
    [InlineData(false, false)]
    [InlineData(true, true)]
    public void PriorityOverride(bool typeIsFlagged, bool allowed)
    {
        DocTypePermissionEntry[] rules =
        [
            Deny(Newsroom, Default, News) with { IsPriorityOverride = true },
            Allow(Newsroom, NewsItem, Shop) with { IsPriorityOverride = typeIsFlagged },
        ];

        Assert.Equal(allowed, IsAllowed(rules, NewsItem, [News, Shop]));
    }

    /// <summary>At the top level there is no page, and the whole site counts there.</summary>
    [Fact]
    public void TopLevel_FollowsTheWholeSite()
    {
        var closed = Deny(Site, Default, News);

        Assert.False(Resolve([closed], NewsItem, [News, Shop], [Site]).IsAllowed);
        Assert.True(Resolve([closed, Allow(Site, NewsItem, Shop)], NewsItem, [News, Shop], [Site]).IsAllowed);
        Assert.False(Resolve([closed, Allow(Site, NewsItem, Shop)], Event, [News, Shop], [Site]).IsAllowed);
    }

    /// <summary>A user without a group still is one of All Users; a group can win a type back for the others.</summary>
    [Fact]
    public void UserWithoutGroups_FollowsAllUsers()
    {
        DocTypePermissionEntry[] rules = [Deny(Site, Default, AllUsers), Allow(Site, NewsItem, News)];

        Assert.False(IsAllowed(rules, NewsItem, [AllUsers]));
        Assert.True(IsAllowed(rules, NewsItem, [News, AllUsers]));
    }

    /// <summary>The Library shares the table, but the default behaviour isn't for element types.</summary>
    [Fact]
    public void ElementVerb_IgnoresTheKey()
    {
        DocTypePermissionEntry[] rules =
        [
            Deny(Newsroom, Default, News) with { Verb = AdvancedPermissionsConstants.VerbElementCreateOfType },
            Deny(Newsroom, Default, News),
        ];

        var result = _resolver.Resolve(
            new DocTypePermissionResolutionContext(NewsItem, Newsroom, [Home, Newsroom], [News], rules),
            AdvancedPermissionsConstants.VerbElementCreateOfType);

        Assert.True(result.IsAllowed);
        Assert.Empty(result.Reasoning);
    }

    /// <summary>The explanation can tell the default behaviour from a rule for the type itself.</summary>
    [Fact]
    public void Reasoning_NamesTheDefaultBehaviour()
    {
        var byDefault = Resolve([Deny(Newsroom, Default, News)], NewsItem, [News], [Home, Newsroom]);
        Assert.Equal(Default, Assert.Single(byDefault.Reasoning).ContentTypeKey);

        var byType = Resolve(
            [Deny(Newsroom, Default, News), Allow(Newsroom, NewsItem, Shop)], NewsItem, [News, Shop], [Home, Newsroom]);
        var decided = Assert.Single(byType.Reasoning);
        Assert.Equal((Shop, (Guid?)null), (decided.ContributingRole, decided.ContentTypeKey));
        var gaveWay = Assert.Single(byType.GaveWayReasoning!);
        Assert.Equal((News, (Guid?)Default), (gaveWay.ContributingRole, gaveWay.ContentTypeKey));
    }

    /// <summary>Asking for the default behaviour itself gives its own answer, once.</summary>
    [Fact]
    public void AskingForTheDefaultBehaviourItself_GivesItsAnswer()
    {
        var result = Resolve([Deny(Newsroom, Default, News)], Default, [News], [Home, Newsroom]);

        Assert.False(result.IsAllowed);
        Assert.Equal(Default, Assert.Single(result.Reasoning).ContentTypeKey);
    }

    private bool IsAllowed(DocTypePermissionEntry[] rules, Guid type, string[] roles) =>
        Resolve(rules, type, roles, [Home, Newsroom]).IsAllowed;

    private EffectivePermission Resolve(DocTypePermissionEntry[] rules, Guid type, string[] roles, Guid[] path) =>
        _resolver.Resolve(
            new DocTypePermissionResolutionContext(type, path[^1], path, roles, rules),
            AdvancedPermissionsConstants.VerbCreateOfType);

    private static DocTypePermissionEntry Allow(
        Guid node, Guid type, string group, PermissionScope scope = PermissionScope.ThisNodeAndDescendants) =>
        Rule(node, type, group, PermissionState.Allow, scope);

    private static DocTypePermissionEntry Deny(
        Guid node, Guid type, string group, PermissionScope scope = PermissionScope.ThisNodeAndDescendants) =>
        Rule(node, type, group, PermissionState.Deny, scope);

    private static DocTypePermissionEntry Rule(
        Guid node, Guid type, string group, PermissionState state, PermissionScope scope) =>
        new(Guid.NewGuid(), node, type, group, AdvancedPermissionsConstants.VerbCreateOfType, state, scope);
}
