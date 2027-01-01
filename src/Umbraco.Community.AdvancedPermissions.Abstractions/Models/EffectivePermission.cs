namespace Umbraco.Community.AdvancedPermissions.Abstractions.Models;

/// <summary>
/// Represents the fully resolved effective permission for a specific (user, node, verb) combination.
/// </summary>
/// <param name="Verb">The permission verb that was resolved, e.g. <c>Umb.Document.Read</c>.</param>
/// <param name="IsAllowed">
/// <see langword="true"/> if the user is allowed to perform the action;
/// <see langword="false"/> if denied (explicitly or implicitly).
/// </param>
/// <param name="IsExplicit">
/// <see langword="true"/> if the determining permission was set directly on the target node;
/// <see langword="false"/> if inherited from an ancestor or group defaults.
/// </param>
/// <param name="Reasoning">
/// The list of role contributions that led to this result, ordered from highest to lowest priority.
/// Used by the Access Viewer to explain why this permission was resolved as it was.
/// </param>
/// <param name="WasPriorityOverrideActive">
/// <see langword="true"/> when priority override took part in the decision: at the level that decided,
/// entries on the target node itself or inherited ones, at least one user group's entry carried the
/// flag, so only flagged entries counted. UI uses this to render a "this rule won via priority
/// override" badge.
/// </param>
/// <param name="SuppressedReasoning">
/// When <see cref="WasPriorityOverrideActive"/> is true, lists the contributions that would
/// have applied under normal resolution but were suppressed by the override path. Essential for
/// admins debugging "why isn't my Deny taking effect?". Empty otherwise.
/// </param>
public sealed record EffectivePermission(
    string Verb,
    bool IsAllowed,
    bool IsExplicit,
    IReadOnlyList<PermissionReasoning> Reasoning,
    bool WasPriorityOverrideActive = false,
    IReadOnlyList<PermissionReasoning>? SuppressedReasoning = null)
{
    /// <summary>
    /// The contributions that gave way to a rule for one document type: general rules, set on the same node
    /// as such a rule or further away from the page. <see langword="null"/> when nothing gave way.
    /// </summary>
    /// <remarks>
    /// With a priority override, a rule can be both here and in <see cref="SuppressedReasoning"/>. It would
    /// have given way without the override too, so the override isn't what beat it.
    /// </remarks>
    public IReadOnlyList<PermissionReasoning>? GaveWayReasoning { get; init; }
}
