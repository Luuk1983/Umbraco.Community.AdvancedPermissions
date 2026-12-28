namespace Umbraco.Community.AdvancedPermissions.Controllers.Models;

/// <summary>
/// A request to replace several rules at once: general rules and rules for one document type.
/// </summary>
/// <remarks>
/// Applied all or nothing. The editor changes several rules before saving, and storing some of them would leave a
/// state nobody asked for.
/// </remarks>
/// <param name="Nodes">The rules to write.</param>
/// <param name="Force">
/// Whether to skip the concurrency check. Sent only after a user has been shown what they would overwrite and has
/// confirmed.
/// </param>
public sealed record SaveRulesRequestModel(IReadOnlyList<SaveRulesNode> Nodes, bool Force = false);

/// <summary>
/// One rule within a save.
/// </summary>
/// <param name="NodeKey">
/// The content node key. Use <c>AdvancedPermissionsConstants.VirtualRootNodeKey</c> for the defaults.
/// </param>
/// <param name="RoleAlias">The user group alias, or <c>$everyone</c>.</param>
/// <param name="ContentTypeKey">
/// The document type the rule is for, or <see langword="null"/> for the general rule. A rule for a document type
/// is about the nodes below the node, so its entries have the scope <c>DescendantsOnly</c>, or
/// <c>ThisNodeAndDescendants</c> for the defaults.
/// </param>
/// <param name="Entries">
/// The replacement entries, with the ordinary verbs, also for a document type. An empty list removes the rule.
/// </param>
/// <param name="ExpectedStamp">
/// The stamp this client was given when it read the rule. When null the concurrency check is skipped for it.
/// </param>
public sealed record SaveRulesNode(
    Guid NodeKey,
    string RoleAlias,
    Guid? ContentTypeKey,
    IReadOnlyList<SavePermissionEntryItem> Entries,
    string? ExpectedStamp = null);

/// <summary>
/// One rule's new stamp after a successful save.
/// </summary>
/// <param name="NodeKey">The content node key.</param>
/// <param name="RoleAlias">The user group alias.</param>
/// <param name="ContentTypeKey">The document type, or <see langword="null"/> for the general rule.</param>
/// <param name="Stamp">The stamp of what was just written.</param>
public sealed record SavedRuleStamp(
    Guid NodeKey,
    string RoleAlias,
    Guid? ContentTypeKey,
    string Stamp);

/// <summary>
/// The body of the <c>409 Conflict</c> a save of rules is refused with.
/// </summary>
/// <remarks>
/// Documents the shape for OpenAPI and client codegen only. At runtime the endpoint returns a
/// <see cref="Microsoft.AspNetCore.Mvc.ProblemDetails"/> built by <c>ConflictProblemDetails</c> that carries these
/// conflicts as its <c>conflicts</c> extension.
/// </remarks>
/// <param name="Conflicts">Only the rules whose stored entries changed.</param>
public sealed record SaveRulesConflictResponseModel(IReadOnlyList<SaveRulesConflict> Conflicts);

/// <summary>
/// One rule whose stored entries are not the ones the client read.
/// </summary>
/// <param name="NodeKey">The content node key.</param>
/// <param name="RoleAlias">The user group alias.</param>
/// <param name="ContentTypeKey">The document type, or <see langword="null"/> for the general rule.</param>
/// <param name="CurrentEntries">What is stored right now, with the ordinary verbs.</param>
/// <param name="CurrentStamp">The stamp of <paramref name="CurrentEntries"/>.</param>
public sealed record SaveRulesConflict(
    Guid NodeKey,
    string RoleAlias,
    Guid? ContentTypeKey,
    IReadOnlyList<PermissionEntryResponseModel> CurrentEntries,
    string CurrentStamp);
