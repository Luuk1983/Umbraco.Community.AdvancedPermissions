using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;

namespace Umbraco.Community.AdvancedPermissions.Services;

/// <summary>
/// The document type service as the create rule endpoints use it: without the rules for one document type that are
/// stored under the same key.
/// </summary>
/// <remarks>
/// <para>
/// Those endpoints existed before such rules did, and their clients know nothing about them. A client that got
/// them would send them back, and the save would refuse the unknown verbs. A client that didn't get them would
/// remove them, because a save replaces everything under the key. So they are left out of what is read, and left
/// alone by what is saved.
/// </para>
/// <para>
/// A wrapper of its own, because the public service keeps doing what it always did for everybody else.
/// </para>
/// </remarks>
/// <param name="service">The service to use.</param>
internal sealed class CreateRuleService(IDocTypePermissionService service) : IDocTypePermissionService
{
    /// <summary>The key this wrapper is registered under.</summary>
    public const string ServiceKey = "UAP.CreateRules";

    /// <inheritdoc />
    public Task<EffectivePermission> ResolveCreateAsync(
        Guid userKey,
        Guid parentNodeKey,
        IReadOnlyList<Guid> parentPathFromRoot,
        Guid contentTypeKey,
        CancellationToken cancellationToken = default) =>
        service.ResolveCreateAsync(userKey, parentNodeKey, parentPathFromRoot, contentTypeKey, cancellationToken);

    /// <inheritdoc />
    public Task<EffectivePermission> ResolveCreateForRolesAsync(
        IReadOnlyList<string> roleAliases,
        IReadOnlyList<Guid> parentPathFromRoot,
        Guid contentTypeKey,
        string verb = AdvancedPermissionsConstants.VerbCreateOfType,
        CancellationToken cancellationToken = default) =>
        service.ResolveCreateForRolesAsync(roleAliases, parentPathFromRoot, contentTypeKey, verb, cancellationToken);

    /// <inheritdoc />
    public async Task<IReadOnlyList<DocTypePermissionEntry>> GetEditorEntriesAsync(
        string roleAlias,
        Guid contentTypeKey,
        CancellationToken cancellationToken = default) =>
        WithoutContentTypeRules(await service.GetEditorEntriesAsync(roleAlias, contentTypeKey, cancellationToken));

    /// <inheritdoc />
    public Task SaveEditorEntriesAsync(
        Guid nodeKey,
        string roleAlias,
        Guid contentTypeKey,
        IEnumerable<(string Verb, PermissionState State, PermissionScope Scope, bool IsPriorityOverride)> entries,
        CancellationToken cancellationToken = default) =>
        SaveEditorEntriesAsync(nodeKey, roleAlias, contentTypeKey, entries, (string?)null, cancellationToken);

    /// <inheritdoc />
    public Task SaveEditorEntriesAsync(
        Guid nodeKey,
        string roleAlias,
        Guid contentTypeKey,
        IEnumerable<(string Verb, PermissionState State, PermissionScope Scope, bool IsPriorityOverride)> entries,
        string? expectedStamp,
        CancellationToken cancellationToken = default) =>
        SaveManyAsync([(nodeKey, roleAlias, contentTypeKey, entries.ToList(), expectedStamp)], cancellationToken);

    /// <inheritdoc />
    public Task SaveManyAsync(
        IReadOnlyList<(Guid NodeKey, string RoleAlias, Guid ContentTypeKey, IReadOnlyList<(string Verb, PermissionState State, PermissionScope Scope, bool IsPriorityOverride)> Entries, string? ExpectedStamp)> batch,
        CancellationToken cancellationToken = default) =>
        service.SaveManyAsync(batch, ContentTypeRuleVerbs.All, cancellationToken);

    /// <inheritdoc />
    public Task SaveManyAsync(
        IReadOnlyList<(Guid NodeKey, string RoleAlias, Guid ContentTypeKey, IReadOnlyList<(string Verb, PermissionState State, PermissionScope Scope, bool IsPriorityOverride)> Entries, string? ExpectedStamp)> batch,
        IReadOnlyCollection<string> keptVerbs,
        CancellationToken cancellationToken = default) =>
        service.SaveManyAsync(batch, [.. ContentTypeRuleVerbs.All.Union(keptVerbs)], cancellationToken);

    /// <summary>
    /// Leaves out the rules for one document type. What another package stored under a verb of its own stays:
    /// leaving that out would change what the endpoints return today.
    /// </summary>
    /// <param name="entries">Entries of the document type table.</param>
    /// <returns>The entries without those rules, in the same order.</returns>
    public static IReadOnlyList<DocTypePermissionEntry> WithoutContentTypeRules(IEnumerable<DocTypePermissionEntry> entries) =>
        [.. entries.Where(entry => !ContentTypeRuleVerbs.TryGetVerb(entry.Verb, out _))];
}
