using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;

namespace Umbraco.Community.AdvancedPermissions.Data.Repositories;

/// <summary>
/// Reads the rows of the document type table as rules for one document type.
/// </summary>
public static class ContentTypeRuleEntries
{
    /// <summary>
    /// Picks the entries that belong to rules for one document type and gives them their ordinary verb, so that
    /// they look and are stamped like the entries of a general rule.
    /// </summary>
    /// <param name="entries">Entries of the document type table, of any kind.</param>
    /// <returns>The entries with the ordinary verbs. Create rules and unknown verbs are left out.</returns>
    public static IReadOnlyList<AdvancedPermissionEntry> Read(IEnumerable<DocTypePermissionEntry> entries)
    {
        var result = new List<AdvancedPermissionEntry>();
        foreach (var entry in entries)
        {
            if (ContentTypeRuleVerbs.TryGetVerb(entry.Verb, out var verb))
            {
                result.Add(new AdvancedPermissionEntry(
                    entry.Id, entry.NodeKey, entry.RoleAlias, verb, entry.State, entry.Scope, entry.IsPriorityOverride));
            }
        }

        return result;
    }
}
