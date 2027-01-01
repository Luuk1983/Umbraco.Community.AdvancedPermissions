using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;

namespace Umbraco.Community.AdvancedPermissions.Core.Services;

/// <summary>
/// Thin adapter over <see cref="ResolutionEngine"/> that pre-filters doc-type entries by verb
/// and content-type-key, then delegates the algorithm. Default state is <see cref="PermissionState.Allow"/>
/// — by default any doc-type is creatable; entries narrow by exception.
/// </summary>
/// <remarks>
/// <b>The default behaviour.</b> Entries under
/// <see cref="AdvancedPermissionsConstants.DefaultBehaviourContentTypeKey"/> count for every document type
/// without an entry of its own, for documents only. They are put behind the entries of the type, because the
/// engine takes the first entry that applies at each place. Between user groups the engine looks at
/// <see cref="ResolutionEntry.IsForOneType"/>.
/// </remarks>
public sealed class DocTypePermissionResolver : IDocTypePermissionResolver
{
    /// <inheritdoc />
    public EffectivePermission Resolve(DocTypePermissionResolutionContext context, string verb)
    {
        var entries = FilterByVerbAndContentType(context.StoredEntries, verb, context.ContentTypeKey);

        return ResolutionEngine.Resolve(
            pathFromRoot: context.PathFromRoot,
            roleAliases: context.RoleAliases,
            entries: entries,
            verb: verb,
            defaultState: PermissionState.Allow);
    }

    /// <summary>
    /// Projects domain entries matching the requested verb and content-type-key into the
    /// verb-agnostic <see cref="ResolutionEntry"/> shape consumed by the engine, followed by those of the
    /// default behaviour.
    /// </summary>
    /// <param name="entries">All doc-type entries available in the resolution context.</param>
    /// <param name="verb">The verb to filter by.</param>
    /// <param name="contentTypeKey">The content-type-key to filter by.</param>
    /// <returns>The resolution entries of the type, then those of the default behaviour.</returns>
    private static IReadOnlyList<ResolutionEntry> FilterByVerbAndContentType(
        IReadOnlyList<DocTypePermissionEntry> entries,
        string verb,
        Guid contentTypeKey)
    {
        var result = new List<ResolutionEntry>(entries.Count);
        List<ResolutionEntry>? defaultBehaviour = null;

        foreach (var entry in entries)
        {
            var isDefaultBehaviour = entry.ContentTypeKey == AdvancedPermissionsConstants.DefaultBehaviourContentTypeKey;
            if (!isDefaultBehaviour && entry.ContentTypeKey != contentTypeKey)
            {
                continue;
            }

            if (!string.Equals(entry.Verb, verb, StringComparison.Ordinal))
            {
                continue;
            }

            // Only documents have a default behaviour. The endpoints refuse it for element types.
            if (isDefaultBehaviour
                && !string.Equals(verb, AdvancedPermissionsConstants.VerbCreateOfType, StringComparison.Ordinal))
            {
                continue;
            }

            (isDefaultBehaviour ? defaultBehaviour ??= [] : result).Add(new ResolutionEntry(
                NodeKey: entry.NodeKey,
                RoleAlias: entry.RoleAlias,
                State: entry.State,
                Scope: entry.Scope,
                IsPriorityOverride: entry.IsPriorityOverride)
            {
                ContentTypeKey = isDefaultBehaviour ? entry.ContentTypeKey : null,
                IsForOneType = !isDefaultBehaviour,
            });
        }

        if (defaultBehaviour is not null)
        {
            result.AddRange(defaultBehaviour);
        }

        return result;
    }
}
