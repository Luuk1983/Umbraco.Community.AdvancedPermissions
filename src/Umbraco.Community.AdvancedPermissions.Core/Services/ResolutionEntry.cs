using Umbraco.Community.AdvancedPermissions.Abstractions.Models;

namespace Umbraco.Community.AdvancedPermissions.Core.Services;

/// <summary>
/// Minimal entry shape consumed by <see cref="ResolutionEngine"/>.
/// </summary>
/// <remarks>
/// The engine is verb-agnostic and content-type-agnostic. Callers pre-filter entries
/// (e.g. by verb or by content-type-key) and map their domain records to this shape.
/// Anything beyond <c>NodeKey</c>, <c>RoleAlias</c>, <c>State</c>, and <c>Scope</c>
/// is irrelevant to the walk of one role. <see cref="IsPriorityOverride"/> and <see cref="IsForOneType"/> count
/// between roles. <see cref="ContentTypeKey"/> is only carried along to the reasoning.
/// </remarks>
/// <param name="NodeKey">
/// The key of the node the entry is set on. Use
/// <c>AdvancedPermissionsConstants.VirtualRootNodeKey</c> for virtual-root entries.
/// </param>
/// <param name="RoleAlias">The role alias (user group alias or <c>$everyone</c>).</param>
/// <param name="State">The permission state (Allow or Deny).</param>
/// <param name="Scope">The scope at which this entry applies.</param>
/// <param name="IsPriorityOverride">
/// <see langword="true"/> if the source entry carried the priority-override flag.
/// The engine uses this to detect the override-shortcircuit before its normal aggregation runs.
/// </param>
public sealed record ResolutionEntry(
    Guid NodeKey,
    string RoleAlias,
    PermissionState State,
    PermissionScope Scope,
    bool IsPriorityOverride = false)
{
    /// <summary>
    /// The document type the entry is limited to, or <see langword="null"/> when it is for every type. The
    /// engine doesn't look at it: it only reports it.
    /// </summary>
    public Guid? ContentTypeKey { get; init; }

    /// <summary>
    /// Whether the entry is a rule for one document type, which makes it more specific than a general one:
    /// general entries of other roles give way to it when they are on the same node or further away.
    /// </summary>
    public bool IsForOneType { get; init; }
}
