using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Core.Services;
using Umbraco.Community.AdvancedPermissions.Core.Tests.Reference;
using ReferenceEngine = Umbraco.Community.AdvancedPermissions.Core.Tests.Reference.ResolutionEngine;
using ReferenceEntry = Umbraco.Community.AdvancedPermissions.Core.Tests.Reference.ResolutionEntry;
using ReferenceResolver = Umbraco.Community.AdvancedPermissions.Core.Tests.Reference.PermissionResolver;
using ResolutionEngine = Umbraco.Community.AdvancedPermissions.Core.Services.ResolutionEngine;
using ResolutionEntry = Umbraco.Community.AdvancedPermissions.Core.Services.ResolutionEntry;
using PermissionResolver = Umbraco.Community.AdvancedPermissions.Core.Services.PermissionResolver;

namespace Umbraco.Community.AdvancedPermissions.Core.Tests;

/// <summary>
/// Guards the promise that an update changes nothing: for thousands of random sets of rules, the current code
/// gives exactly what the released code (<see cref="ReferenceResolver"/>) gives, reasoning and order included.
/// A failure here is a breaking change, not a test to adapt.
/// </summary>
public class UpgradeEquivalenceTests
{
    private const int RuleSets = 20_000;

    private readonly PermissionResolver _current = new();
    private readonly ReferenceResolver _reference = new();

    /// <summary>The resolver, for sets of rules as they exist in a site today.</summary>
    [Fact]
    public void Resolver_GivesWhatTheReleasedOneGives()
    {
        var generator = new RuleSetGenerator(seed: 114);

        for (var i = 0; i < RuleSets; i++)
        {
            var context = generator.Next();
            var expected = _reference.ResolveAll(context, RuleSetGenerator.Verbs);
            var actual = _current.ResolveAll(context, RuleSetGenerator.Verbs);

            Assert.Equal(expected.Keys, actual.Keys);
            foreach (var verb in RuleSetGenerator.Verbs)
            {
                RuleSetGenerator.AssertSame(expected[verb], actual[verb], context);
            }
        }
    }

    /// <summary>
    /// The engine itself with either default. The create rules of document types use it with Allow.
    /// </summary>
    /// <param name="defaultState">What counts when no user group says anything.</param>
    [Theory]
    [InlineData(PermissionState.Allow)]
    [InlineData(PermissionState.Deny)]
    public void Engine_GivesWhatTheReleasedOneGives(PermissionState defaultState)
    {
        var generator = new RuleSetGenerator(seed: 2026);

        for (var i = 0; i < RuleSets / 4; i++)
        {
            var context = generator.Next();
            var expected = ReferenceEngine.Resolve(
                context.PathFromRoot,
                context.RoleAliases,
                [.. context.StoredEntries.Select(e => new ReferenceEntry(e.NodeKey, e.RoleAlias, e.State, e.Scope, e.IsPriorityOverride))],
                "verb",
                defaultState);
            var actual = ResolutionEngine.Resolve(
                context.PathFromRoot,
                context.RoleAliases,
                [.. context.StoredEntries.Select(e => new ResolutionEntry(e.NodeKey, e.RoleAlias, e.State, e.Scope, e.IsPriorityOverride))],
                "verb",
                defaultState);

            RuleSetGenerator.AssertSame(expected, actual, context);
        }
    }

    /// <summary>
    /// Sets of rules with rows for document types that are no concern of the page: rules for a type that can't
    /// reach it, create rules, and rows under a verb that never meant anything here. Nothing may change.
    /// </summary>
    [Fact]
    public void RowsForDocumentTypesThatCannotReachThePage_ChangeNothing()
    {
        var generator = new RuleSetGenerator(seed: 28);
        var random = generator.Random;
        string[] verbsOfOthers =
        [
            AdvancedPermissionsConstants.VerbCreateOfType,
            AdvancedPermissionsConstants.VerbElementCreateOfType,
            .. RuleSetGenerator.Verbs,
            "Another.Package.Verb",
        ];

        for (var i = 0; i < RuleSets; i++)
        {
            var context = generator.Next();
            var pageType = Guid.NewGuid();
            var rows = Enumerable.Range(0, random.Next(1, 8)).Select(_ =>
            {
                var place = context.PathFromRoot.Count > 0 && random.Next(3) > 0
                    ? context.PathFromRoot[random.Next(context.PathFromRoot.Count)]
                    : AdvancedPermissionsConstants.VirtualRootNodeKey;
                var row = new DocTypePermissionEntry(
                    Guid.NewGuid(),
                    place,
                    pageType,
                    generator.NextRole(),
                    ContentTypeRuleVerbs.All[random.Next(ContentTypeRuleVerbs.All.Count)],
                    generator.NextState(),
                    generator.NextScope(),
                    generator.NextFlag());

                // One reason per row why it doesn't concern this page.
                return random.Next(4) switch
                {
                    0 => row with { NodeKey = Guid.NewGuid() },
                    1 => row with { ContentTypeKey = Guid.NewGuid() },
                    2 => row with { Verb = verbsOfOthers[random.Next(verbsOfOthers.Length)] },
                    _ => row with { NodeKey = context.PathFromRoot.Count > 0 ? context.PathFromRoot[^1] : Guid.NewGuid() },
                };
            }).ToList();

            var withRows = context with { TargetContentTypeKey = pageType, ContentTypeEntries = rows };
            foreach (var verb in RuleSetGenerator.Verbs)
            {
                RuleSetGenerator.AssertSame(_reference.Resolve(context, verb), _current.Resolve(withRows, verb), withRows);
            }
        }
    }

    /// <summary>
    /// The other direction, so that the test above can't pass because nothing ever counts: a rule for the type
    /// on the page above gives the same as the general rule there would, stored in front of the others. That is
    /// for a user in one group. What changes between groups is in
    /// <see cref="BetweenGroups_TheNewOrderOnlyTurnsADenyIntoAnAllow"/>.
    /// </summary>
    [Fact]
    public void RuleForTheTypeAbove_GivesWhatAGeneralRuleInFrontWouldGive()
    {
        var generator = new RuleSetGenerator(seed: 12);
        var compared = 0;

        for (var i = 0; i < RuleSets / 4; i++)
        {
            var context = generator.Next();
            if (context.PathFromRoot.Count < 2)
            {
                continue;
            }

            var pageType = Guid.NewGuid();
            var verb = AdvancedPermissionsConstants.VerbUpdate;
            var place = context.PathFromRoot[generator.Random.Next(context.PathFromRoot.Count - 1)];
            var general = new AdvancedPermissionEntry(
                Guid.NewGuid(), place, generator.NextRole(), verb, generator.NextState(), PermissionScope.DescendantsOnly, generator.NextFlag());
            var forType = new DocTypePermissionEntry(
                Guid.NewGuid(), place, pageType, general.RoleAlias, "Umb.Document.UpdateOfType", general.State, general.Scope, general.IsPriorityOverride);

            context = context with { RoleAliases = [general.RoleAlias] };
            var expected = _reference.Resolve(context with { StoredEntries = [general, .. context.StoredEntries] }, verb);
            var actual = _current.Resolve(context with { TargetContentTypeKey = pageType, ContentTypeEntries = [forType] }, verb);

            Assert.Equal(
                (expected.IsAllowed, expected.IsExplicit, expected.WasPriorityOverrideActive, expected.Reasoning.Count),
                (actual.IsAllowed, actual.IsExplicit, actual.WasPriorityOverrideActive, actual.Reasoning.Count));
            compared++;
        }

        Assert.True(compared > 1000);
    }

    /// <summary>
    /// What the order between groups changes, compared with the order before it, where a rule for a type was
    /// an inherited rule like any other: nothing for a user in one group, and otherwise only a Deny that
    /// becomes an Allow.
    /// </summary>
    [Fact]
    public void BetweenGroups_TheNewOrderOnlyTurnsADenyIntoAnAllow()
    {
        var generator = new RuleSetGenerator(seed: 115);
        var random = generator.Random;
        var verb = AdvancedPermissionsConstants.VerbUpdate;
        var different = 0;

        for (var i = 0; i < RuleSets; i++)
        {
            var context = generator.Next();
            var pageType = Guid.NewGuid();
            List<Guid> places = [.. context.PathFromRoot, AdvancedPermissionsConstants.VirtualRootNodeKey];
            var forType = Enumerable.Range(0, random.Next(1, 5)).Select(_ =>
            {
                var place = places[random.Next(places.Count)];
                return new DocTypePermissionEntry(
                    Guid.NewGuid(),
                    place,
                    pageType,
                    generator.NextRole(),
                    "Umb.Document.UpdateOfType",
                    generator.NextState(),
                    place == AdvancedPermissionsConstants.VirtualRootNodeKey
                        ? PermissionScope.ThisNodeAndDescendants
                        : PermissionScope.DescendantsOnly,
                    generator.NextFlag());
            }).ToList();

            // A rule for a type on the page itself is about the pages below it, so it never counts here.
            var before = ReferenceEngine.Resolve(
                context.PathFromRoot,
                context.RoleAliases,
                [
                    .. forType
                        .Where(e => context.PathFromRoot.Count == 0 || e.NodeKey != context.PathFromRoot[^1])
                        .Select(e => new ReferenceEntry(e.NodeKey, e.RoleAlias, e.State, e.Scope, e.IsPriorityOverride)),
                    .. context.StoredEntries
                        .Where(e => e.Verb == verb)
                        .Select(e => new ReferenceEntry(e.NodeKey, e.RoleAlias, e.State, e.Scope, e.IsPriorityOverride)),
                ],
                verb,
                PermissionState.Deny);
            var input = context with { TargetContentTypeKey = pageType, ContentTypeEntries = forType };
            var now = _current.Resolve(input, verb);

            Assert.False(before.IsAllowed && !now.IsAllowed, "An Allow became a Deny.");
            Assert.Equal(
                (before.IsExplicit, before.WasPriorityOverrideActive),
                (now.IsExplicit, now.WasPriorityOverrideActive));

            if (context.RoleAliases.Count == 1)
            {
                // The order before didn't name the document type; everything else has to be the same.
                RuleSetGenerator.AssertSame(
                    before,
                    now with { Reasoning = [.. now.Reasoning.Select(reason => reason with { ContentTypeKey = null })] },
                    input);
            }

            if (before.IsAllowed != now.IsAllowed)
            {
                different++;
            }
        }

        Assert.True(different >= 100, $"Only {different} sets gave another answer.");
    }

    /// <summary>
    /// Create rules as they exist in a site today, for a mix of document types and without a default behaviour:
    /// every type gets exactly the answer it got, reasoning included.
    /// </summary>
    [Fact]
    public void CreateRules_WithoutDefaultBehaviour_GiveWhatTheReleasedOneGives()
    {
        var generator = new RuleSetGenerator(seed: 1154);
        var resolver = new DocTypePermissionResolver();
        string[] verbs = [AdvancedPermissionsConstants.VerbCreateOfType, AdvancedPermissionsConstants.VerbElementCreateOfType];

        for (var i = 0; i < RuleSets; i++)
        {
            var context = generator.Next();
            Guid[] types = [Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid()];
            var stored = context.StoredEntries
                .Select(e => new DocTypePermissionEntry(
                    e.Id,
                    e.NodeKey,
                    types[generator.Random.Next(types.Length)],
                    e.RoleAlias,
                    verbs[generator.Random.Next(verbs.Length)],
                    e.State,
                    e.Scope,
                    e.IsPriorityOverride))
                .ToList();

            foreach (var type in types)
            {
                foreach (var verb in verbs)
                {
                    var expected = ReferenceEngine.Resolve(
                        context.PathFromRoot,
                        context.RoleAliases,
                        [
                            .. stored
                                .Where(e => e.ContentTypeKey == type && e.Verb == verb)
                                .Select(e => new ReferenceEntry(e.NodeKey, e.RoleAlias, e.State, e.Scope, e.IsPriorityOverride)),
                        ],
                        verb,
                        PermissionState.Allow);
                    var input = new DocTypePermissionResolutionContext(
                        type, context.TargetNodeKey, context.PathFromRoot, context.RoleAliases, stored);

                    RuleSetGenerator.AssertSame(expected, resolver.Resolve(input, verb), input);
                }
            }
        }
    }
}
