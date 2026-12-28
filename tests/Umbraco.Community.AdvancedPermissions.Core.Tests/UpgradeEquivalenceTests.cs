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
}
