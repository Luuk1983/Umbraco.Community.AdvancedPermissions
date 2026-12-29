using Umbraco.Community.AdvancedPermissions.Abstractions.Concurrency;
using Umbraco.Community.AdvancedPermissions.Abstractions.Exceptions;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Change = (
    System.Guid NodeKey,
    string RoleAlias,
    System.Guid ContentTypeKey,
    System.Collections.Generic.IReadOnlyList<(string Verb, Umbraco.Community.AdvancedPermissions.Abstractions.Models.PermissionState State, Umbraco.Community.AdvancedPermissions.Abstractions.Models.PermissionScope Scope, bool IsPriorityOverride)> Entries,
    string? ExpectedStamp);

namespace Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;

/// <summary>
/// Leaves verbs alone on top of a save that replaces every verb: it adds what is stored under them to what is saved.
/// For stores and services written before a save could leave verbs alone.
/// </summary>
/// <remarks>
/// Reading and saving are two steps here. A change to one of those verbs in between is refused when the caller sent
/// a stamp, and lost when it didn't. A store that implements the save itself has no such gap.
/// </remarks>
internal static class KeptVerbsFallback
{
    /// <summary>Saves a batch, leaving the entries with certain verbs alone.</summary>
    /// <param name="batch">The batch. Its stamps are over the entries without those verbs.</param>
    /// <param name="keptVerbs">The verbs to leave alone.</param>
    /// <param name="read">Reads what is stored for a user group and a document type, on every node.</param>
    /// <param name="save">Saves a batch, replacing every verb.</param>
    /// <returns>A task that completes once the batch is saved.</returns>
    /// <exception cref="ArgumentException">An entry has one of the verbs to leave alone.</exception>
    /// <exception cref="DocTypePermissionConcurrencyException">A stamp no longer matches.</exception>
    public static async Task SaveManyAsync(
        IReadOnlyList<Change> batch,
        IReadOnlyCollection<string> keptVerbs,
        Func<string, Guid, Task<IReadOnlyList<DocTypePermissionEntry>>> read,
        Func<IReadOnlyList<Change>, Task> save)
    {
        if (batch.SelectMany(change => change.Entries).FirstOrDefault(entry => keptVerbs.Contains(entry.Verb)) is { Verb: { } keptVerb })
        {
            throw new ArgumentException($"'{keptVerb}' is one of the verbs to leave alone, so it can't be saved.", nameof(batch));
        }

        var completed = new List<Change>(batch.Count);
        foreach (var group in batch.GroupBy(change => (change.RoleAlias, change.ContentTypeKey)))
        {
            var stored = (await read(group.Key.RoleAlias, group.Key.ContentTypeKey)).ToLookup(entry => entry.NodeKey);
            completed.AddRange(group.Select(change => Complete(change, stored[change.NodeKey].ToList(), keptVerbs)));
        }

        try
        {
            await save(completed);
        }
        catch (DocTypePermissionConcurrencyException exception)
        {
            throw new DocTypePermissionConcurrencyException(
                [.. exception.Conflicts.Select(conflict => WithoutKept(conflict, keptVerbs))]);
        }
    }

    /// <summary>Adds the entries that are left alone to a change, and to its stamp.</summary>
    /// <param name="change">The change.</param>
    /// <param name="stored">Everything stored under its key.</param>
    /// <param name="keptVerbs">The verbs to leave alone.</param>
    /// <returns>The change as a save that replaces every verb needs it.</returns>
    private static Change Complete(Change change, IReadOnlyList<DocTypePermissionEntry> stored, IReadOnlyCollection<string> keptVerbs)
    {
        var kept = stored.Where(entry => keptVerbs.Contains(entry.Verb)).ToList();
        if (kept.Count == 0)
        {
            return change;
        }

        // The old save compares the stamp with everything that is stored. A stamp that is out of date stays as it
        // is, and is refused there.
        var matches = change.ExpectedStamp == PermissionStamp.ComputeForDocType(stored.Except(kept));

        return change with
        {
            Entries = [.. change.Entries, .. kept.Select(entry => (entry.Verb, entry.State, entry.Scope, entry.IsPriorityOverride))],
            ExpectedStamp = matches ? PermissionStamp.ComputeForDocType(stored) : change.ExpectedStamp,
        };
    }

    /// <summary>Leaves out of a conflict what the caller knows nothing about.</summary>
    /// <param name="conflict">The conflict.</param>
    /// <param name="keptVerbs">The verbs that are left alone.</param>
    /// <returns>The conflict without them.</returns>
    private static DocTypePermissionConflict WithoutKept(DocTypePermissionConflict conflict, IReadOnlyCollection<string> keptVerbs)
    {
        var entries = conflict.CurrentEntries.Where(entry => !keptVerbs.Contains(entry.Verb)).ToList();
        return conflict with { CurrentEntries = entries, CurrentStamp = PermissionStamp.ComputeForDocType(entries) };
    }
}
