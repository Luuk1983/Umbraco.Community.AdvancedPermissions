namespace Umbraco.Community.AdvancedPermissions.Controllers.Models;

/// <summary>
/// Asks for the nodes a user group has permission entries on, together with the nodes above them.
/// </summary>
/// <param name="RoleAlias">The user group alias, or <c>$everyone</c>.</param>
/// <param name="IncludeNodeKeys">
/// Nodes to return as well, whether or not the user group has entries on them. An editor asks for the nodes
/// it holds unsaved changes for. Optional.
/// </param>
public sealed record RuleTreeRequestModel(string RoleAlias, IReadOnlyList<Guid>? IncludeNodeKeys = null);

/// <summary>
/// A content node in a tree narrowed down to the nodes with permission entries. The nodes are returned as a
/// flat list, depth-first.
/// </summary>
/// <param name="Key">The unique key of the content node.</param>
/// <param name="Name">The display name of the content node.</param>
/// <param name="Icon">The content type icon, if available.</param>
/// <param name="HasChildren">Whether this node has child nodes, in this list or not.</param>
/// <param name="ParentKey">
/// The key of the node above it, which is in the same list, or <see langword="null"/> when there is none the
/// current user may see.
/// </param>
/// <param name="Entries">
/// The stored permission entries for the requested user group. Empty for a node that is only there because it
/// lies above another one, or because it was asked for.
/// </param>
/// <param name="Stamp">
/// The concurrency stamp of <paramref name="Entries"/>, the same one <see cref="TreeNodeResponseModel"/>
/// carries for them.
/// </param>
public sealed record RuleTreeNodeResponseModel(
    Guid Key,
    string Name,
    string? Icon,
    bool HasChildren,
    Guid? ParentKey,
    IReadOnlyList<PermissionEntryResponseModel> Entries,
    string Stamp);

/// <summary>
/// A Library node in a tree narrowed down to the nodes with permission entries. The Library counterpart of
/// <see cref="RuleTreeNodeResponseModel"/>.
/// </summary>
/// <param name="Key">The unique key of the element or folder.</param>
/// <param name="Name">The display name.</param>
/// <param name="Icon">The icon (the element's content-type icon, or a folder icon).</param>
/// <param name="HasChildren">Whether this node has children, in this list or not.</param>
/// <param name="IsFolder">Whether this node is an element folder (container) rather than an element.</param>
/// <param name="ParentKey">
/// The key of the folder above it, which is in the same list, or <see langword="null"/> when there is none the
/// current user may see.
/// </param>
/// <param name="Entries">
/// The stored permission entries for the requested user group. Empty for a folder that is only there because it
/// lies above another node, or for a node that was asked for.
/// </param>
/// <param name="Stamp">
/// The concurrency stamp of <paramref name="Entries"/>, the same one <see cref="ElementTreeNodeResponseModel"/>
/// carries for them.
/// </param>
public sealed record ElementRuleTreeNodeResponseModel(
    Guid Key,
    string Name,
    string? Icon,
    bool HasChildren,
    bool IsFolder,
    Guid? ParentKey,
    IReadOnlyList<PermissionEntryResponseModel> Entries,
    string Stamp);
