using Umbraco.Community.AdvancedPermissions.Abstractions.Models;

namespace Umbraco.Community.AdvancedPermissions.Data.Repositories;

/// <summary>
/// Thrown when a save of rules is refused because at least one of them changed since the caller read it. Nothing
/// was written.
/// </summary>
/// <param name="conflicts">Every rule that changed, in the order of the save.</param>
public sealed class PermissionRuleConcurrencyException(IReadOnlyList<PermissionRuleConflict> conflicts)
    : Exception($"{conflicts.Count} permission rule(s) changed since they were read; nothing was written.")
{
    /// <summary>Gets every rule that changed, in the order of the save.</summary>
    public IReadOnlyList<PermissionRuleConflict> Conflicts { get; } = conflicts;
}

/// <summary>
/// A rule whose stored entries are not the ones the caller read.
/// </summary>
/// <param name="NodeKey">The node, or the virtual root.</param>
/// <param name="RoleAlias">The user group alias.</param>
/// <param name="ContentTypeKey">The document type, or <see langword="null"/> for the general rule.</param>
/// <param name="CurrentEntries">What is stored now, with the ordinary verbs.</param>
/// <param name="CurrentStamp">The stamp of <paramref name="CurrentEntries"/>.</param>
public sealed record PermissionRuleConflict(
    Guid NodeKey,
    string RoleAlias,
    Guid? ContentTypeKey,
    IReadOnlyList<AdvancedPermissionEntry> CurrentEntries,
    string CurrentStamp);
