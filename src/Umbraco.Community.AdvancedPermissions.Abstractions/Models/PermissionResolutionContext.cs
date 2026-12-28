namespace Umbraco.Community.AdvancedPermissions.Abstractions.Models;

/// <summary>
/// Provides all the input data needed by the permission resolver to resolve
/// effective permissions for a user at a specific content node.
/// </summary>
/// <param name="TargetNodeKey">The key of the content node to resolve permissions for.</param>
/// <param name="PathFromRoot">
/// The ordered list of node keys from the root down to (and including) the target node.
/// Example: [rootKey, sectionKey, parentKey, targetKey].
/// </param>
/// <param name="RoleAliases">
/// All role aliases belonging to the user, including <c>$everyone</c>.
/// </param>
/// <param name="StoredEntries">
/// All permission entries stored in the advanced security table for the roles in
/// <paramref name="RoleAliases"/> across the nodes in <paramref name="PathFromRoot"/>,
/// plus root-level entries (<c>NodeKey = null</c>) which act as the virtual-root defaults.
/// </param>
public sealed record PermissionResolutionContext(
    Guid TargetNodeKey,
    IReadOnlyList<Guid> PathFromRoot,
    IReadOnlyList<string> RoleAliases,
    IReadOnlyList<AdvancedPermissionEntry> StoredEntries)
{
    /// <summary>
    /// The document type of the target node. <see langword="null"/> when it is not known, or when the target is
    /// not a page (the content root and the recycle bin): rules for one document type don't count then.
    /// </summary>
    public Guid? TargetContentTypeKey { get; init; }

    /// <summary>
    /// The rules for one document type of the user groups in <see cref="RoleAliases"/>. Only the entries stored
    /// under a verb of <c>ContentTypeRuleVerbs.All</c>, for <see cref="TargetContentTypeKey"/>, count; anything
    /// else is ignored. Empty by default, which resolves exactly as without such rules.
    /// </summary>
    public IReadOnlyList<DocTypePermissionEntry> ContentTypeEntries { get; init; } = [];
}
