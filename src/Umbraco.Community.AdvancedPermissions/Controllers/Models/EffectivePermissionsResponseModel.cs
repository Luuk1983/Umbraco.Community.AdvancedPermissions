using System.Text.Json.Serialization;

namespace Umbraco.Community.AdvancedPermissions.Controllers.Models;

/// <summary>
/// Represents the full set of resolved effective permissions for a user or role at a content node or
/// Library node, plus whether start nodes let the subject reach it.
/// </summary>
/// <param name="NodeKey">The node key these permissions were resolved for.</param>
/// <param name="Permissions">
/// The effective permission for each verb. Always the advanced-permission result, even when start
/// nodes block the node, so the viewer can show what would apply if the node were reachable.
/// </param>
/// <param name="StartNodeAccess">
/// Whether the subject can reach the node through its start nodes (content start nodes for content
/// nodes, element start nodes for Library nodes): <c>Accessible</c>, <c>PathOnly</c> (an ancestor of
/// a start node) or <c>NotVisible</c>.
/// </param>
/// <param name="DocumentBlueprintAccess">
/// Content nodes only: the subject's Document Blueprint access through blueprint start nodes:
/// <c>RootAccess</c>, <c>Restricted</c> (one or more blueprint folders), <c>NoAccess</c>, or
/// <c>NotApplicable</c> (the All Users group, which has no start nodes of its own). Creating a blueprint
/// from a document needs this access as well as the document's Create Document Blueprint permission.
/// <see langword="null"/> for Library nodes and when the subject could not be found.
/// </param>
public sealed record EffectivePermissionsResponseModel(
    Guid NodeKey,
    IReadOnlyList<EffectivePermissionItem> Permissions,
    string StartNodeAccess,
    string? DocumentBlueprintAccess = null);

/// <summary>
/// Represents the resolved effective permission for a single verb, including reasoning.
/// </summary>
/// <param name="Verb">The permission verb, e.g. <c>Umb.Document.Read</c>.</param>
/// <param name="IsAllowed">Whether the permission is granted.</param>
/// <param name="IsExplicit">Whether the determining entry was set directly on the target node.</param>
/// <param name="Reasoning">
/// The per-role contributions that led to the final result, ordered from highest to lowest priority.
/// </param>
/// <param name="WasPriorityOverrideActive">
/// True when the priority-override shortcircuit fired for this verb at this node — only the
/// flagged entries on the node itself contributed to the aggregation. UI uses this flag to render
/// a "this rule won via priority override" badge.
/// </param>
/// <param name="SuppressedReasoning">
/// When <see cref="WasPriorityOverrideActive"/> is true, lists the contributions that would have
/// applied under normal resolution but were suppressed by the override path. Empty otherwise.
/// </param>
public sealed record EffectivePermissionItem(
    string Verb,
    bool IsAllowed,
    bool IsExplicit,
    IReadOnlyList<ReasoningItem> Reasoning,
    bool WasPriorityOverrideActive,
    IReadOnlyList<ReasoningItem> SuppressedReasoning)
{
    /// <summary>
    /// The general rules that gave way to a rule for one document type, set on the same node or closer to the
    /// target. <see langword="null"/> when nothing gave way, and then left out of the answer. A rule can also be
    /// in <see cref="SuppressedReasoning"/>: it would have given way without the override too.
    /// </summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<ReasoningItem>? GaveWayReasoning { get; init; }
}

/// <summary>
/// Describes a single role's contribution to a permission resolution result.
/// </summary>
/// <param name="ContributingRole">The role alias that contributed.</param>
/// <param name="State">The state contributed by this role: <c>Allow</c> or <c>Deny</c>.</param>
/// <param name="IsExplicit">Whether this contribution is from an entry on the target node itself.</param>
/// <param name="SourceNodeKey">
/// The node where the entry was found.
/// <c>AdvancedPermissionsConstants.VirtualRootNodeKey</c> indicates a virtual-root (group default) entry.
/// </param>
/// <param name="SourceScope">The scope of the source entry, or <see langword="null"/> for group defaults.</param>
/// <param name="IsFromGroupDefault">Whether this contribution comes from Umbraco group default permissions.</param>
/// <param name="IsPriorityOverride">
/// Whether the contributing entry was flagged with priority override. UI uses this to mark
/// override-driven contributions visually.
/// </param>
public sealed record ReasoningItem(
    string ContributingRole,
    string State,
    bool IsExplicit,
    Guid SourceNodeKey,
    string? SourceScope,
    bool IsFromGroupDefault,
    bool IsPriorityOverride)
{
    /// <summary>
    /// The document type the contributing rule is limited to, or <see langword="null"/> for a rule for every
    /// document type.
    /// </summary>
    public Guid? ContentTypeKey { get; init; }
}
