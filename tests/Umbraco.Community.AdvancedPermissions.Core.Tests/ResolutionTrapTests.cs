using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Core.Services;

namespace Umbraco.Community.AdvancedPermissions.Core.Tests;

/// <summary>
/// Pins behaviour of the resolution that looks like a mistake but that sites may depend on. A cleanup that
/// "fixes" one of these changes what people may do after an update.
/// </summary>
public class ResolutionTrapTests
{
    private const string Role = "writers";
    private const string Verb = AdvancedPermissionsConstants.VerbUpdate;

    private readonly PermissionResolver _resolver = new();

    /// <summary>The scope of a default is not looked at. The API accepts any scope there.</summary>
    /// <param name="scope">The stored scope.</param>
    [Theory]
    [InlineData(PermissionScope.ThisNodeOnly)]
    [InlineData(PermissionScope.DescendantsOnly)]
    [InlineData(PermissionScope.ThisNodeAndDescendants)]
    public void Default_CountsEverywhere_WhateverItsScope(PermissionScope scope)
    {
        Guid[] path = [Guid.NewGuid(), Guid.NewGuid()];

        var result = Resolve(path, Entry(AdvancedPermissionsConstants.VirtualRootNodeKey, PermissionState.Allow, scope));

        Assert.True(result.IsAllowed);
        Assert.False(result.IsExplicit);
        Assert.Equal(scope, Assert.Single(result.Reasoning).SourceScope);
    }

    /// <summary>Of two rows that both apply at one place, the first one stored wins. Nothing sorts them.</summary>
    /// <param name="first">The state of the first row.</param>
    [Theory]
    [InlineData(PermissionState.Allow)]
    [InlineData(PermissionState.Deny)]
    public void OverlappingRows_FirstOneWins(PermissionState first)
    {
        var node = Guid.NewGuid();
        var second = first == PermissionState.Allow ? PermissionState.Deny : PermissionState.Allow;

        var result = Resolve(
            [node],
            Entry(node, first, PermissionScope.ThisNodeAndDescendants),
            Entry(node, second, PermissionScope.ThisNodeOnly));

        Assert.Equal(first == PermissionState.Allow, result.IsAllowed);
        Assert.Equal(PermissionScope.ThisNodeAndDescendants, Assert.Single(result.Reasoning).SourceScope);
    }

    /// <summary>
    /// For the content root and the recycle bin the virtual root is the page itself, so a default counts as set
    /// on the page there.
    /// </summary>
    [Fact]
    public void VirtualRootAsThePageItself_CountsAsExplicit()
    {
        var result = Resolve(
            [AdvancedPermissionsConstants.VirtualRootNodeKey],
            Entry(AdvancedPermissionsConstants.VirtualRootNodeKey, PermissionState.Allow, PermissionScope.ThisNodeAndDescendants));

        Assert.True(result.IsAllowed);
        Assert.True(result.IsExplicit);
        Assert.True(Assert.Single(result.Reasoning).IsFromGroupDefault);
    }

    private EffectivePermission Resolve(IReadOnlyList<Guid> path, params AdvancedPermissionEntry[] entries) =>
        _resolver.Resolve(new PermissionResolutionContext(path[^1], path, [Role], entries), Verb);

    private static AdvancedPermissionEntry Entry(Guid node, PermissionState state, PermissionScope scope) =>
        new(Guid.NewGuid(), node, Role, Verb, state, scope);
}
