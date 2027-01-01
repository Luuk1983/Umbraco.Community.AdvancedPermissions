using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Core.Services;

namespace Umbraco.Community.AdvancedPermissions.Core.Tests;

/// <summary>
/// Pins the order between a rule for one document type and a general rule of another user group: on the same
/// node or closer to the page, the rule for the type goes first. The page is a News item at
/// Home › Newsroom › Page.
/// </summary>
public class TypeRuleBetweenGroupsTests
{
    private const string GroupA = "groupA";
    private const string GroupB = "groupB";

    private static readonly Guid Site = AdvancedPermissionsConstants.VirtualRootNodeKey;
    private static readonly Guid Home = Guid.NewGuid();
    private static readonly Guid Newsroom = Guid.NewGuid();
    private static readonly Guid Page = Guid.NewGuid();
    private static readonly Guid NewsItem = Guid.NewGuid();

    private readonly PermissionResolver _resolver = new();

    /// <summary>
    /// Group A denies Delete for all page types, group B allows it for News items.
    /// </summary>
    /// <param name="placeOfA">Where group A's general Deny is set.</param>
    /// <param name="flaggedA">Whether group A's rule has Priority Override.</param>
    /// <param name="placeOfB">Where group B's Allow for News items is set.</param>
    /// <param name="flaggedB">Whether group B's rule has Priority Override.</param>
    /// <param name="allowed">Whether the News item may be deleted.</param>
    [Theory]
    [InlineData(nameof(Home), false, nameof(Home), false, true)]
    [InlineData(nameof(Home), false, nameof(Newsroom), false, true)]
    [InlineData(nameof(Newsroom), false, nameof(Site), false, false)]
    [InlineData(nameof(Page), false, nameof(Home), false, false)]
    [InlineData(nameof(Home), true, nameof(Home), false, false)]
    [InlineData(nameof(Home), true, nameof(Home), true, true)]
    [InlineData(nameof(Site), false, nameof(Site), false, true)]
    [InlineData(nameof(Home), false, nameof(Site), false, false)]
    public void BetweenGroups(string placeOfA, bool flaggedA, string placeOfB, bool flaggedB, bool allowed)
    {
        var result = Delete(
            [General(Node(placeOfA), PermissionState.Deny, GroupA, flaggedA)],
            [ForType(Node(placeOfB), PermissionState.Allow, GroupB, flaggedB)]);

        Assert.Equal(allowed, result.IsAllowed);
    }

    /// <summary>It works both ways: a Deny for the type goes before a general Allow too.</summary>
    [Fact]
    public void TypeDeny_GoesBeforeAGeneralAllowOfAnotherGroup()
    {
        var result = Delete(
            [General(Home, PermissionState.Allow, GroupA)],
            [ForType(Home, PermissionState.Deny, GroupB)]);

        Assert.False(result.IsAllowed);
        Assert.Equal(GroupB, Assert.Single(result.Reasoning).ContributingRole);
    }

    /// <summary>The rule that gave way no longer explains the result, but is still reported.</summary>
    [Fact]
    public void TheRuleThatGaveWay_IsReported()
    {
        var result = Delete(
            [General(Home, PermissionState.Deny, GroupA)],
            [ForType(Home, PermissionState.Allow, GroupB)]);

        Assert.Equal(GroupB, Assert.Single(result.Reasoning).ContributingRole);
        var gaveWay = Assert.Single(result.GaveWayReasoning!);
        Assert.Equal((GroupA, Home, (Guid?)null), (gaveWay.ContributingRole, gaveWay.SourceNodeKey, gaveWay.ContentTypeKey));
        Assert.Null(result.SuppressedReasoning);
    }

    /// <summary>
    /// The override pushed the Deny aside, but it changed nothing: the Deny would have given way anyway. Both
    /// are reported, so that nobody has to claim the override made the difference.
    /// </summary>
    [Fact]
    public void ARuleThatWouldHaveGivenWayAnyway_IsSuppressedAndGaveWay()
    {
        var result = Delete(
            [General(Home, PermissionState.Deny, GroupA)],
            [ForType(Home, PermissionState.Allow, GroupB, flagged: true)]);

        Assert.True(result.IsAllowed);
        Assert.Equal(GroupA, Assert.Single(result.SuppressedReasoning!).ContributingRole);
        Assert.Equal(GroupA, Assert.Single(result.GaveWayReasoning!).ContributingRole);
    }

    /// <summary>Here only the override beat the Deny: it is closer than the rule for the type.</summary>
    [Fact]
    public void ARuleThatOnlyTheOverrideBeat_DidNotGiveWay()
    {
        var result = Delete(
            [General(Newsroom, PermissionState.Deny, GroupA)],
            [ForType(Home, PermissionState.Allow, GroupB, flagged: true)]);

        Assert.True(result.IsAllowed);
        Assert.Equal(GroupA, Assert.Single(result.SuppressedReasoning!).ContributingRole);
        Assert.Null(result.GaveWayReasoning);
    }

    /// <summary>Between two general rules nothing changed: which one is closer doesn't count.</summary>
    [Fact]
    public void TwoGeneralRules_AreComparedAsBefore()
    {
        var result = Delete(
            [General(Home, PermissionState.Deny, GroupA), General(Newsroom, PermissionState.Allow, GroupB)],
            []);

        Assert.False(result.IsAllowed);
        Assert.Null(result.GaveWayReasoning);
    }

    private EffectivePermission Delete(
        IReadOnlyList<AdvancedPermissionEntry> general,
        IReadOnlyList<DocTypePermissionEntry> forType) =>
        _resolver.Resolve(
            new PermissionResolutionContext(Page, [Home, Newsroom, Page], [GroupA, GroupB], general)
            {
                TargetContentTypeKey = NewsItem,
                ContentTypeEntries = forType,
            },
            AdvancedPermissionsConstants.VerbDelete);

    private static Guid Node(string name) => name switch
    {
        nameof(Site) => Site,
        nameof(Home) => Home,
        nameof(Newsroom) => Newsroom,
        nameof(Page) => Page,
        _ => throw new ArgumentOutOfRangeException(nameof(name), name, "Not a place in these tests."),
    };

    private static AdvancedPermissionEntry General(Guid node, PermissionState state, string group, bool flagged = false) =>
        new(
            Guid.NewGuid(),
            node,
            group,
            AdvancedPermissionsConstants.VerbDelete,
            state,
            PermissionScope.ThisNodeAndDescendants,
            flagged);

    private static DocTypePermissionEntry ForType(Guid node, PermissionState state, string group, bool flagged = false) =>
        new(
            Guid.NewGuid(),
            node,
            NewsItem,
            group,
            "Umb.Document.DeleteOfType",
            state,
            node == Site ? PermissionScope.ThisNodeAndDescendants : PermissionScope.DescendantsOnly,
            flagged);
}
