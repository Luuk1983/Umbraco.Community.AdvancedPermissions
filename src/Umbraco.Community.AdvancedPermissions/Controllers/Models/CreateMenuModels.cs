namespace Umbraco.Community.AdvancedPermissions.Controllers.Models;

/// <summary>
/// A user group's create rule for one document type on one node, or its default behaviour there.
/// </summary>
/// <param name="NodeKey">
/// The content node key. <c>AdvancedPermissionsConstants.VirtualRootNodeKey</c> for the whole site.
/// </param>
/// <param name="ContentTypeKey">
/// The document type, or <c>AdvancedPermissionsConstants.DefaultBehaviourContentTypeKey</c> for the default
/// behaviour.
/// </param>
/// <param name="Name">The name of the document type. <see langword="null"/> for the default behaviour.</param>
/// <param name="Icon">The icon of the document type, if it has one. <see langword="null"/> for the default behaviour.</param>
/// <param name="Entries">
/// Everything a save of this rule replaces: the create entries, and what another package stored for the same node,
/// user group and document type.
/// </param>
/// <param name="Stamp">
/// The concurrency stamp of <paramref name="Entries"/>. A client sends it back when it saves the rule.
/// </param>
public sealed record CreateRuleResponseModel(
    Guid NodeKey,
    Guid ContentTypeKey,
    string? Name,
    string? Icon,
    IReadOnlyList<DocTypePermissionEntryResponseModel> Entries,
    string Stamp);

/// <summary>
/// A content node in a tree narrowed down to the nodes with create rules. The nodes are returned as a flat list,
/// depth-first.
/// </summary>
/// <param name="Key">The unique key of the content node.</param>
/// <param name="Name">The display name of the content node.</param>
/// <param name="Icon">The content type icon, if available.</param>
/// <param name="HasChildren">Whether this node has child nodes, in this list or not.</param>
/// <param name="ParentKey">
/// The key of the node above it, which is in the same list, or <see langword="null"/> when there is none the
/// current user may see.
/// </param>
public sealed record CreateRuleTreeNodeResponseModel(Guid Key, string Name, string? Icon, bool HasChildren, Guid? ParentKey);

/// <summary>
/// A document type to make a create rule for.
/// </summary>
/// <param name="Key">The key of the document type.</param>
/// <param name="Alias">The alias of the document type.</param>
/// <param name="Name">The name of the document type.</param>
/// <param name="Icon">The icon of the document type, if it has one.</param>
/// <param name="CanBeCreated">
/// Whether Umbraco allows a page of this type anywhere: at the top level or below a page of some document type.
/// </param>
public sealed record CreateMenuDocumentTypeModel(Guid Key, string Alias, string Name, string? Icon, bool CanBeCreated);
