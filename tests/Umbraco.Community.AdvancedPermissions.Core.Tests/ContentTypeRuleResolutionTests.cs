using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Core.Services;
using Umbraco.Community.AdvancedPermissions.Core.Tests.Reference;
using ReferenceResolver = Umbraco.Community.AdvancedPermissions.Core.Tests.Reference.PermissionResolver;
using PermissionResolver = Umbraco.Community.AdvancedPermissions.Core.Services.PermissionResolver;

namespace Umbraco.Community.AdvancedPermissions.Core.Tests;

/// <summary>
/// Pins how rules for one document type take part in the resolution. The page is a News item below
/// Newsroom › Archive. Within one user group the closest rule counts and at one place the rule for the type
/// goes before the general one. Between user groups a rule for a type is an inherited rule too; when it goes
/// before a general one is in <see cref="TypeRuleBetweenGroupsTests"/>.
/// </summary>
public class ContentTypeRuleResolutionTests
{
    private const string GroupA = "groupA";
    private const string GroupB = "groupB";

    private static readonly Guid Site = AdvancedPermissionsConstants.VirtualRootNodeKey;
    private static readonly Guid Newsroom = Guid.NewGuid();
    private static readonly Guid Archive = Guid.NewGuid();
    private static readonly Guid Page = Guid.NewGuid();
    private static readonly Guid Elsewhere = Guid.NewGuid();
    private static readonly Guid NewsItem = Guid.NewGuid();
    private static readonly Guid Blogpost = Guid.NewGuid();

    private readonly PermissionResolver _resolver = new();
    private readonly ReferenceResolver _reference = new();

    /// <summary>The example the feature is for: the news team may edit the News items below Newsroom.</summary>
    [Fact]
    public void AllowForTheType_AllowsAPageOfThatTypeBelow()
    {
        var result = Update(ForType(Newsroom, PermissionState.Allow));

        Assert.True(result.IsAllowed);
        Assert.False(result.IsExplicit);
        var reason = Assert.Single(result.Reasoning);
        Assert.Equal(NewsItem, reason.ContentTypeKey);
        Assert.Equal(Newsroom, reason.SourceNodeKey);
        Assert.Equal(PermissionScope.DescendantsOnly, reason.SourceScope);
        Assert.False(reason.IsExplicit);
        Assert.False(reason.IsFromGroupDefault);
    }

    /// <summary>The other pages there stay denied.</summary>
    [Fact]
    public void AllowForTheType_DoesNothingForAPageOfAnotherType()
    {
        var result = Update(Blogpost, ForType(Newsroom, PermissionState.Allow));

        Assert.False(result.IsAllowed);
        Assert.Empty(result.Reasoning);
    }

    /// <summary>At the same place the rule for the type goes first, also when it was stored later.</summary>
    [Fact]
    public void SamePlace_TheRuleForTheTypeGoesFirst()
    {
        var result = Update(
            General(Newsroom, PermissionState.Allow),
            ForType(Newsroom, PermissionState.Deny));

        Assert.False(result.IsAllowed);
        Assert.Equal(NewsItem, Assert.Single(result.Reasoning).ContentTypeKey);
    }

    /// <summary>A closer rule goes before one further away, whatever its kind.</summary>
    [Fact]
    public void CloserGeneralRule_GoesBeforeARuleForTheTypeFurtherAway()
    {
        var result = Update(
            ForType(Newsroom, PermissionState.Allow),
            General(Archive, PermissionState.Deny));

        Assert.False(result.IsAllowed);
        Assert.Null(Assert.Single(result.Reasoning).ContentTypeKey);
    }

    /// <summary>A rule on a page above goes before the defaults, also when the default is for the type.</summary>
    [Fact]
    public void RuleOnAPageAbove_GoesBeforeADefaultForTheType()
    {
        Assert.True(Update(
            ForType(Site, PermissionState.Deny),
            General(Newsroom, PermissionState.Allow)).IsAllowed);
    }

    /// <summary>Among the defaults the one for the type goes first.</summary>
    [Fact]
    public void Defaults_TheRuleForTheTypeGoesFirst()
    {
        var result = Update(
            General(Site, PermissionState.Allow),
            ForType(Site, PermissionState.Deny));

        Assert.False(result.IsAllowed);
        var reason = Assert.Single(result.Reasoning);
        Assert.True(reason.IsFromGroupDefault);
        Assert.Equal(NewsItem, reason.ContentTypeKey);
    }

    /// <summary>What is set on the page itself always goes first, whatever flag an inherited rule has.</summary>
    [Fact]
    public void RuleOnThePageItself_GoesBeforeAFlaggedDefaultForTheType()
    {
        var result = Update(
            ForType(Site, PermissionState.Deny, flagged: true),
            General(Page, PermissionState.Allow));

        Assert.True(result.IsAllowed);
        Assert.True(result.IsExplicit);
        Assert.False(result.WasPriorityOverrideActive);
    }

    /// <summary>Within one user group a flag decides nothing: the rule for the type still goes first.</summary>
    [Fact]
    public void WithinOneGroup_TheFlagOfTheGeneralRuleDoesNotCount()
    {
        Assert.True(Update(
            General(Newsroom, PermissionState.Deny, flagged: true),
            ForType(Newsroom, PermissionState.Allow)).IsAllowed);
    }

    /// <summary>Another group's rule on the page itself goes before an inherited one.</summary>
    /// <param name="flagged">Whether the inherited rule for the type has the flag, which changes nothing.</param>
    /// <param name="onTheWholeSite">Whether it is a default.</param>
    [Theory]
    [InlineData(false, false)]
    [InlineData(true, true)]
    public void BetweenGroups_TheRuleOnThePageItselfGoesFirst(bool flagged, bool onTheWholeSite)
    {
        Assert.True(Update(
            ForType(onTheWholeSite ? Site : Newsroom, PermissionState.Deny, GroupA, flagged),
            General(Page, PermissionState.Allow, GroupB)).IsAllowed);
    }

    /// <summary>A flagged default for the type wins from what another group inherits, however close.</summary>
    [Fact]
    public void BetweenGroups_AFlaggedDefaultForTheTypeWinsFromAnInheritedAllow()
    {
        var result = Update(
            ForType(Site, PermissionState.Deny, GroupA, flagged: true),
            General(Newsroom, PermissionState.Allow, GroupB));

        Assert.False(result.IsAllowed);
        Assert.True(result.WasPriorityOverrideActive);
        Assert.Equal(NewsItem, Assert.Single(result.Reasoning).ContentTypeKey);
        Assert.Equal(GroupB, Assert.Single(result.SuppressedReasoning!).ContributingRole);
    }

    /// <summary>A flagged Allow for the type wins from another group's inherited Deny.</summary>
    [Fact]
    public void BetweenGroups_AFlaggedAllowForTheTypeWinsFromAnInheritedDeny()
    {
        var result = Update(
            ForType(Newsroom, PermissionState.Allow, GroupA, flagged: true),
            General(Newsroom, PermissionState.Deny, GroupB));

        Assert.True(result.IsAllowed);
        Assert.True(result.WasPriorityOverrideActive);
        Assert.True(Assert.Single(result.Reasoning).IsPriorityOverride);
    }

    /// <summary>But not from another group's Deny on the page itself.</summary>
    [Fact]
    public void BetweenGroups_AFlaggedAllowForTheTypeLosesFromADenyOnThePageItself()
    {
        Assert.False(Update(
            ForType(Newsroom, PermissionState.Allow, GroupA, flagged: true),
            General(Page, PermissionState.Deny, GroupB)).IsAllowed);
    }

    /// <summary>Both flagged: Deny goes first, as always.</summary>
    [Fact]
    public void BetweenGroups_BothFlagged_DenyGoesFirst()
    {
        var result = Update(
            ForType(Newsroom, PermissionState.Allow, GroupA, flagged: true),
            General(Archive, PermissionState.Deny, GroupB, flagged: true));

        Assert.False(result.IsAllowed);
        Assert.Equal(2, result.Reasoning.Count);
    }

    /// <summary>A rule for the type that a flag pushed aside is named as such.</summary>
    [Fact]
    public void SuppressedRuleForTheType_KeepsItsDocumentType()
    {
        var result = Update(
            ForType(Newsroom, PermissionState.Deny, GroupA),
            General(Newsroom, PermissionState.Allow, GroupB, flagged: true));

        Assert.True(result.IsAllowed);
        Assert.Equal(NewsItem, Assert.Single(result.SuppressedReasoning!).ContentTypeKey);
    }

    /// <summary>Create for a type means: create below a page of that type.</summary>
    [Fact]
    public void Create_CanBeLimitedToATypeToo()
    {
        var context = Context(NewsItem, ForType(Newsroom, PermissionState.Allow, verb: "Umb.Document.CreateBelowType"));

        Assert.True(_resolver.Resolve(context, AdvancedPermissionsConstants.VerbCreate).IsAllowed);
        Assert.False(_resolver.Resolve(context, AdvancedPermissionsConstants.VerbUpdate).IsAllowed);
    }

    /// <summary>
    /// A create rule, on the same page and type, is about the Create menu and says nothing about permissions.
    /// </summary>
    [Fact]
    public void CreateRule_DoesNotCountAsAPermission()
    {
        AssertAsReference(Context(
            NewsItem,
            ForType(Newsroom, PermissionState.Allow, verb: AdvancedPermissionsConstants.VerbCreateOfType)));
    }

    /// <summary>And a permission for a type says nothing about the Create menu.</summary>
    [Fact]
    public void PermissionForAType_DoesNotCountAsACreateRule()
    {
        var context = new DocTypePermissionResolutionContext(
            NewsItem,
            Newsroom,
            [Newsroom],
            [GroupA],
            [
                Entry(Newsroom, PermissionState.Deny, GroupA, false, "Umb.Document.CreateBelowType", PermissionScope.ThisNodeAndDescendants),
                Entry(Site, PermissionState.Deny, GroupA, false, "Umb.Document.CreateBelowType", PermissionScope.ThisNodeAndDescendants),
            ]);

        var result = new DocTypePermissionResolver().Resolve(context, AdvancedPermissionsConstants.VerbCreateOfType);

        Assert.True(result.IsAllowed);
        Assert.Empty(result.Reasoning);
    }

    /// <summary>A rule that can't reach the page leaves no trace: another branch, also when flagged.</summary>
    /// <param name="flagged">Whether the rule has the flag.</param>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void RuleOnAnotherBranch_ChangesNothing(bool flagged) =>
        AssertAsReference(Context(
            NewsItem,
            General(Newsroom, PermissionState.Deny),
            ForType(Elsewhere, PermissionState.Allow, flagged: flagged)));

    /// <summary>A rule for another type changes nothing.</summary>
    [Fact]
    public void RuleForAnotherType_ChangesNothing() =>
        AssertAsReference(Context(Blogpost, General(Newsroom, PermissionState.Deny), ForType(Newsroom, PermissionState.Allow)));

    /// <summary>
    /// The rule is about the pages below. On the page itself it changes nothing, whatever scope somebody stored.
    /// </summary>
    /// <param name="scope">The stored scope.</param>
    [Theory]
    [InlineData(PermissionScope.DescendantsOnly)]
    [InlineData(PermissionScope.ThisNodeAndDescendants)]
    [InlineData(PermissionScope.ThisNodeOnly)]
    public void RuleOnThePageItself_ChangesNothingThere(PermissionScope scope) =>
        AssertAsReference(Context(
            NewsItem,
            General(Newsroom, PermissionState.Deny),
            new Rule(null, Entry(Page, PermissionState.Allow, GroupA, true, "Umb.Document.UpdateOfType", scope))));

    /// <summary>The content root and the recycle bin are no pages: a default for a type doesn't count there.</summary>
    [Fact]
    public void ContentRoot_ARuleForATypeDoesNotCount() =>
        AssertAsReference(Context(NewsItem, ForType(Site, PermissionState.Allow)) with
        {
            TargetNodeKey = Site,
            PathFromRoot = [Site],
        });

    /// <summary>Without a known document type the rules don't count.</summary>
    [Fact]
    public void UnknownDocumentType_ChangesNothing() =>
        AssertAsReference(Context(null, General(Newsroom, PermissionState.Deny), ForType(Newsroom, PermissionState.Allow)));

    /// <summary>
    /// Rows that are no rules for a type: an ordinary verb, which another package may have stored, a create
    /// rule and a verb nobody knows.
    /// </summary>
    /// <param name="verb">The stored verb.</param>
    [Theory]
    [InlineData(AdvancedPermissionsConstants.VerbUpdate)]
    [InlineData(AdvancedPermissionsConstants.VerbCreateOfType)]
    [InlineData("Umb.Document.SortOfType")]
    [InlineData("Another.Package.Verb")]
    public void RowsUnderOtherVerbs_ChangeNothing(string verb)
    {
        var context = Context(NewsItem, General(Newsroom, PermissionState.Deny), ForType(Newsroom, PermissionState.Allow, flagged: true, verb: verb));

        foreach (var permission in AdvancedPermissionsConstants.AllVerbs)
        {
            RuleSetGenerator.AssertSame(_reference.Resolve(context, permission), _resolver.Resolve(context, permission), context);
        }
    }

    /// <summary>A rule of a group the user isn't in changes nothing.</summary>
    [Fact]
    public void RuleOfAnotherGroup_ChangesNothing() =>
        AssertAsReference(Context(NewsItem, General(Newsroom, PermissionState.Deny), ForType(Newsroom, PermissionState.Allow, "somebody-else", flagged: true)));

    private EffectivePermission Update(params Rule[] rules) => Update(NewsItem, rules);

    private EffectivePermission Update(Guid? pageType, params Rule[] rules) =>
        _resolver.Resolve(Context(pageType, rules), AdvancedPermissionsConstants.VerbUpdate);

    private void AssertAsReference(PermissionResolutionContext context)
    {
        foreach (var verb in AdvancedPermissionsConstants.AllVerbs)
        {
            RuleSetGenerator.AssertSame(_reference.Resolve(context, verb), _resolver.Resolve(context, verb), context);
        }
    }

    private static PermissionResolutionContext Context(Guid? pageType, params Rule[] rules) =>
        new(
            Page,
            [Newsroom, Archive, Page],
            [GroupA, GroupB],
            [.. rules.Where(rule => rule.General is not null).Select(rule => rule.General!)])
        {
            TargetContentTypeKey = pageType,
            ContentTypeEntries = [.. rules.Where(rule => rule.ForType is not null).Select(rule => rule.ForType!)],
        };

    private static Rule General(Guid node, PermissionState state, string group = GroupA, bool flagged = false) =>
        new(
            new AdvancedPermissionEntry(
                Guid.NewGuid(),
                node,
                group,
                AdvancedPermissionsConstants.VerbUpdate,
                state,
                PermissionScope.ThisNodeAndDescendants,
                flagged),
            null);

    private static Rule ForType(
        Guid node,
        PermissionState state,
        string group = GroupA,
        bool flagged = false,
        string verb = "Umb.Document.UpdateOfType") =>
        new(null, Entry(node, state, group, flagged, verb, node == Site ? PermissionScope.ThisNodeAndDescendants : PermissionScope.DescendantsOnly));

    private static DocTypePermissionEntry Entry(
        Guid node,
        PermissionState state,
        string group,
        bool flagged,
        string verb,
        PermissionScope scope) =>
        new(Guid.NewGuid(), node, NewsItem, group, verb, state, scope, flagged);

    /// <summary>Either a general rule or a rule for the document type News item.</summary>
    private sealed record Rule(AdvancedPermissionEntry? General, DocTypePermissionEntry? ForType);
}
