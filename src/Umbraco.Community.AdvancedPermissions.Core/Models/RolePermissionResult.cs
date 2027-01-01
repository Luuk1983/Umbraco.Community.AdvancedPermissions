using Umbraco.Community.AdvancedPermissions.Abstractions.Models;

namespace Umbraco.Community.AdvancedPermissions.Core.Models;

/// <summary>
/// Represents the resolved permission state for a single role during resolution.
/// </summary>
/// <param name="RoleAlias">The alias of the role that produced this result.</param>
/// <param name="State">The resolved permission state (Allow or Deny).</param>
/// <param name="IsExplicit">
/// <see langword="true"/> if the state was determined by an entry set directly on the target node;
/// <see langword="false"/> if it was inherited from an ancestor node or from group defaults.
/// </param>
/// <param name="SourceNodeKey">
/// The key of the node where the determining entry was found.
/// <c>AdvancedPermissionsConstants.VirtualRootNodeKey</c> indicates a virtual-root (group default) entry.
/// </param>
/// <param name="SourceScope">
/// The scope of the determining entry, or <see langword="null"/> if derived from group defaults.
/// </param>
/// <param name="IsPriorityOverride">
/// <see langword="true"/> if the determining entry carried the priority-override flag.
/// </param>
internal sealed record RolePermissionResult(
    string RoleAlias,
    PermissionState State,
    bool IsExplicit,
    Guid SourceNodeKey,
    PermissionScope? SourceScope,
    bool IsPriorityOverride = false)
{
    /// <summary>
    /// The document type the determining entry is limited to, or <see langword="null"/> when it is for every
    /// type.
    /// </summary>
    public Guid? ContentTypeKey { get; init; }

    /// <summary>
    /// Whether the determining entry is a rule for one document type, to which general ones of other roles
    /// can give way.
    /// </summary>
    public bool IsForOneType { get; init; }

    /// <summary>
    /// How many steps above the target the determining entry was found: 0 is the target itself, and
    /// <see cref="int.MaxValue"/> the group defaults.
    /// </summary>
    public int Distance { get; init; }
}
