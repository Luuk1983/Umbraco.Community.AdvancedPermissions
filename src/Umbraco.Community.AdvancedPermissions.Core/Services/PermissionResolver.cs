using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;

namespace Umbraco.Community.AdvancedPermissions.Core.Services;

/// <summary>
/// Resolves effective permissions by applying the advanced security inheritance and priority rules.
/// This is a thin adapter over <see cref="ResolutionEngine"/> that pre-filters the supplied
/// entries by verb and delegates the actual algorithm to the engine.
/// </summary>
/// <remarks>
/// <para>
/// Default state for node-level permissions is <see cref="PermissionState.Deny"/> — the
/// existing safe-by-default behavior. See <see cref="ResolutionEngine"/> for the full algorithm.
/// </para>
/// <para>
/// <b>Rules for one document type.</b> They are ordinary inherited entries with one extra: at the same place
/// they go before the entry for every type. The engine takes the first entry that applies at each place, so
/// putting them in front is all it takes. Between user groups the engine looks at
/// <see cref="ResolutionEntry.IsForOneType"/>. Without such a rule for the node, nothing is added and the engine
/// gets exactly what it always got.
/// </para>
/// </remarks>
public sealed class PermissionResolver : IPermissionResolver
{
    /// <inheritdoc />
    public EffectivePermission Resolve(PermissionResolutionContext context, string verb)
    {
        var entries = FilterByVerb(context.StoredEntries, verb);
        var contentTypeEntries = SelectContentTypeEntries(context, verb);

        return ResolutionEngine.Resolve(
            pathFromRoot: context.PathFromRoot,
            roleAliases: context.RoleAliases,
            entries: contentTypeEntries.Count == 0 ? entries : [.. contentTypeEntries, .. entries],
            verb: verb,
            defaultState: PermissionState.Deny);
    }

    /// <inheritdoc />
    public IReadOnlyDictionary<string, EffectivePermission> ResolveAll(
        PermissionResolutionContext context,
        IEnumerable<string> verbs)
    {
        var result = new Dictionary<string, EffectivePermission>(StringComparer.Ordinal);

        foreach (var verb in verbs)
        {
            result[verb] = Resolve(context, verb);
        }

        return result;
    }

    /// <summary>
    /// Selects the rules for the target's document type that can reach it, for one verb.
    /// </summary>
    /// <remarks>
    /// Such a rule is about the pages below a page, never about that page itself, so an entry on the target is
    /// left out whatever its scope. That also covers the content root and the recycle bin, where the virtual
    /// root is the target: they are no pages and have no document type.
    /// </remarks>
    /// <param name="context">The resolution context.</param>
    /// <param name="verb">The verb being resolved.</param>
    /// <returns>The entries, in stored order. Empty when there are none.</returns>
    private static IReadOnlyList<ResolutionEntry> SelectContentTypeEntries(PermissionResolutionContext context, string verb)
    {
        if (context.TargetContentTypeKey is not { } contentTypeKey
            || context.ContentTypeEntries.Count == 0
            || !ContentTypeRuleVerbs.TryGetStoredVerb(verb, out var storedVerb))
        {
            return [];
        }

        var path = context.PathFromRoot;
        List<ResolutionEntry>? result = null;

        foreach (var entry in context.ContentTypeEntries)
        {
            if (entry.ContentTypeKey != contentTypeKey
                || !string.Equals(entry.Verb, storedVerb, StringComparison.Ordinal)
                || (path.Count > 0 && entry.NodeKey == path[^1]))
            {
                continue;
            }

            (result ??= []).Add(new ResolutionEntry(
                NodeKey: entry.NodeKey,
                RoleAlias: entry.RoleAlias,
                State: entry.State,
                Scope: entry.Scope,
                IsPriorityOverride: entry.IsPriorityOverride)
            {
                ContentTypeKey = contentTypeKey,
                IsForOneType = true,
            });
        }

        return result ?? [];
    }

    /// <summary>
    /// Projects domain entries matching the requested verb into the verb-agnostic
    /// <see cref="ResolutionEntry"/> shape consumed by the engine.
    /// </summary>
    /// <param name="entries">All entries available in the resolution context.</param>
    /// <param name="verb">The verb to filter by.</param>
    /// <returns>A list of resolution entries for that verb only.</returns>
    private static IReadOnlyList<ResolutionEntry> FilterByVerb(
        IReadOnlyList<AdvancedPermissionEntry> entries,
        string verb)
    {
        var result = new List<ResolutionEntry>(entries.Count);

        foreach (var entry in entries)
        {
            if (!string.Equals(entry.Verb, verb, StringComparison.Ordinal))
            {
                continue;
            }

            result.Add(new ResolutionEntry(
                NodeKey: entry.NodeKey,
                RoleAlias: entry.RoleAlias,
                State: entry.State,
                Scope: entry.Scope,
                IsPriorityOverride: entry.IsPriorityOverride));
        }

        return result;
    }
}
