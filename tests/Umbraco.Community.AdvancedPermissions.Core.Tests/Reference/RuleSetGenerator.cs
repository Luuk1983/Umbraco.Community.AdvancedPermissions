using System.Text.Json;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;

namespace Umbraco.Community.AdvancedPermissions.Core.Tests.Reference;

/// <summary>
/// Makes random but repeatable sets of rules, wide enough to reach every branch of the resolution: paths of 0
/// to 5 nodes, 1 to 4 user groups, 0 to 12 entries with every scope, state and override, entries on the
/// virtual root, on other branches and of other user groups, and duplicate and overlapping entries.
/// </summary>
/// <param name="seed">The seed. The same seed gives the same sets.</param>
internal sealed class RuleSetGenerator(int seed)
{
    /// <summary>The verbs the entries are about.</summary>
    public static readonly IReadOnlyList<string> Verbs =
        [AdvancedPermissionsConstants.VerbRead, AdvancedPermissionsConstants.VerbUpdate];

    private static readonly string[] Roles = ["writers", "editors", "translators", AdvancedPermissionsConstants.EveryoneRoleAlias];
    private static readonly PermissionScope[] Scopes = Enum.GetValues<PermissionScope>();

    /// <summary>The source of randomness, for tests that add something of their own to a set.</summary>
    public Random Random { get; } = new(seed);

    /// <summary>Makes the next set.</summary>
    /// <returns>A resolution context without anything about document types.</returns>
    public PermissionResolutionContext Next()
    {
        var path = NextPath();
        var roles = Roles.OrderBy(_ => Random.Next()).Take(Random.Next(1, 5)).ToList();
        var otherBranch = Guid.NewGuid();

        // Every place an entry can be: the nodes of the path, the defaults and a node outside the path.
        List<Guid> places = [.. path, AdvancedPermissionsConstants.VirtualRootNodeKey, otherBranch];

        var entries = new List<AdvancedPermissionEntry>();
        var count = Random.Next(0, 13);
        while (entries.Count < count)
        {
            // Now and then a row that is there already, with its own state and flag: the first one has to win.
            var place = entries.Count > 0 && Random.Next(4) == 0
                ? entries[Random.Next(entries.Count)] with { State = NextState(), IsPriorityOverride = NextFlag() }
                : new AdvancedPermissionEntry(
                    Guid.NewGuid(),
                    places[Random.Next(places.Count)],
                    Roles[Random.Next(Roles.Length)],
                    Verbs[Random.Next(Verbs.Count)],
                    NextState(),
                    NextScope(),
                    NextFlag());
            entries.Add(place);
        }

        return new PermissionResolutionContext(path.Count > 0 ? path[^1] : Guid.NewGuid(), path, roles, entries);
    }

    /// <summary>A random state.</summary>
    /// <returns>Allow or Deny.</returns>
    public PermissionState NextState() => Random.Next(2) == 0 ? PermissionState.Allow : PermissionState.Deny;

    /// <summary>A random scope.</summary>
    /// <returns>One of the scopes.</returns>
    public PermissionScope NextScope() => Scopes[Random.Next(Scopes.Length)];

    /// <summary>A random priority override, set in a quarter of the cases.</summary>
    /// <returns>Whether it is set.</returns>
    public bool NextFlag() => Random.Next(4) == 0;

    /// <summary>One of the user groups the entries can be about.</summary>
    /// <returns>The alias.</returns>
    public string NextRole() => Roles[Random.Next(Roles.Length)];

    /// <summary>
    /// Asserts that two results are the same in everything, reasoning and its order included. Compared as
    /// text, because the lists in a result are compared by reference otherwise.
    /// </summary>
    /// <param name="expected">What the reference gives.</param>
    /// <param name="actual">What the current code gives.</param>
    /// <param name="input">The input, shown when they differ.</param>
    public static void AssertSame(EffectivePermission expected, EffectivePermission actual, object input)
    {
        var expectedText = JsonSerializer.Serialize(expected);
        var actualText = JsonSerializer.Serialize(actual);
        Assert.True(
            string.Equals(expectedText, actualText, StringComparison.Ordinal),
            $"Expected {expectedText}{Environment.NewLine}Actual   {actualText}{Environment.NewLine}For {JsonSerializer.Serialize(input)}");
    }

    /// <summary>
    /// A path. One in ten is the virtual root itself, which is how the content root and the recycle bin are
    /// resolved.
    /// </summary>
    /// <returns>The keys from the root down.</returns>
    private List<Guid> NextPath() =>
        Random.Next(10) == 0
            ? [AdvancedPermissionsConstants.VirtualRootNodeKey]
            : Enumerable.Range(0, Random.Next(0, 6)).Select(_ => Guid.NewGuid()).ToList();
}
