using Umbraco.Community.AdvancedPermissions.Abstractions.Models;

namespace Umbraco.Community.AdvancedPermissions.Data.Repositories;

/// <summary>
/// What one user group's rule on one node has to become: the general rule, or the rule for one document type.
/// </summary>
/// <param name="NodeKey">The node, or the virtual root for the defaults.</param>
/// <param name="RoleAlias">The user group alias, or <c>$everyone</c>.</param>
/// <param name="ContentTypeKey">The document type the rule is for, or <see langword="null"/> for the general rule.</param>
/// <param name="Entries">
/// The entries that replace the rule's current ones, with the ordinary verbs, also for a document type. None
/// removes the rule.
/// </param>
/// <param name="ExpectedStamp">
/// The stamp the caller read the rule under, or <see langword="null"/> to skip the check.
/// </param>
public sealed record PermissionRuleChange(
    Guid NodeKey,
    string RoleAlias,
    Guid? ContentTypeKey,
    IReadOnlyList<(string Verb, PermissionState State, PermissionScope Scope, bool IsPriorityOverride)> Entries,
    string? ExpectedStamp);
