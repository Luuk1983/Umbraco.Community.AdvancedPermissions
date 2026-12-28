using System.Data;
using Microsoft.EntityFrameworkCore;
using Umbraco.Community.AdvancedPermissions.Abstractions.Concurrency;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Data.Context;
using Umbraco.Community.AdvancedPermissions.Data.Entities;

namespace Umbraco.Community.AdvancedPermissions.Data.Repositories;

/// <summary>
/// Saves general rules and rules for one document type in a single transaction.
/// </summary>
/// <remarks>
/// <para>
/// The two kinds are in two tables, each with a repository of its own. An editor changes both in one go, and a
/// save that stores only half of it leaves a state nobody asked for. Neither repository can offer that, so this
/// one does the write; reading stays with the other two.
/// </para>
/// <para>
/// A rule for a document type shares its key with the create rules for that type. Only the verbs of
/// <see cref="ContentTypeRuleVerbs"/> are read, compared and replaced here.
/// </para>
/// </remarks>
/// <param name="dbContextFactory">Creates the short-lived contexts.</param>
public sealed class PermissionRuleRepository(IDbContextFactory<AdvancedPermissionsDbContext> dbContextFactory)
    : IPermissionRuleRepository
{
    /// <summary>The verbs of rules for one document type, as an array because that translates to SQL reliably.</summary>
    private static readonly string[] StoredVerbs = [.. ContentTypeRuleVerbs.All];

    /// <inheritdoc />
    public async Task SaveManyAsync(IReadOnlyList<PermissionRuleChange> changes, CancellationToken cancellationToken = default)
    {
        Validate(changes);

        await using var db = await dbContextFactory.CreateDbContextAsync(cancellationToken);

        // Serializable, for the reasons set out in NodePermissionRepositoryBase.SaveManyAsync: the stamp check and
        // the delete that follows it have to be one operation.
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);

        // Every rule is checked before the first one is written, so a refusal names them all.
        var conflicts = new List<PermissionRuleConflict>();
        foreach (var change in changes.Where(change => change.ExpectedStamp is not null))
        {
            var stored = change.ContentTypeKey is null
                ? (await GeneralRows(db, change).AsNoTracking().ToListAsync(cancellationToken))
                    .ConvertAll(NodePermissionRepositoryBase<AdvancedPermissionEntity>.MapToDomain)
                : ContentTypeRuleEntries.Read(
                    (await ContentTypeRows(db, change).AsNoTracking().ToListAsync(cancellationToken))
                    .ConvertAll(DocTypePermissionRepository.MapToDomain));
            var stamp = PermissionStamp.Compute(stored);

            if (!string.Equals(stamp, change.ExpectedStamp, StringComparison.Ordinal))
            {
                conflicts.Add(new PermissionRuleConflict(change.NodeKey, change.RoleAlias, change.ContentTypeKey, stored, stamp));
            }
        }

        if (conflicts.Count > 0)
        {
            throw new PermissionRuleConcurrencyException(conflicts);
        }

        foreach (var change in changes)
        {
            // Deleted at once, while the new rows wait for SaveChanges. See ReplacePairAsync in
            // NodePermissionRepositoryBase for why that order matters.
            if (change.ContentTypeKey is { } contentTypeKey)
            {
                await ContentTypeRows(db, change).ExecuteDeleteAsync(cancellationToken);
                db.DocTypePermissions.AddRange(change.Entries.Select(entry => new DocTypePermissionEntity
                {
                    Id = Guid.NewGuid(),
                    NodeKey = change.NodeKey,
                    ContentTypeKey = contentTypeKey,
                    RoleAlias = change.RoleAlias,
                    Verb = StoredVerb(entry.Verb),
                    State = entry.State,
                    Scope = entry.Scope,
                    IsPriorityOverride = entry.IsPriorityOverride,
                }));
            }
            else
            {
                await NodePermissionRepositoryBase<AdvancedPermissionEntity>.ReplacePairAsync(
                    db, change.NodeKey, change.RoleAlias, change.Entries, cancellationToken);
            }
        }

        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
    }

    /// <summary>Refuses input that can't be written, before the database is touched.</summary>
    /// <param name="changes">The rules to replace.</param>
    private static void Validate(IReadOnlyList<PermissionRuleChange> changes)
    {
        var rules = new HashSet<(Guid NodeKey, string RoleAlias, Guid? ContentTypeKey)>();
        foreach (var change in changes)
        {
            if (!rules.Add((change.NodeKey, change.RoleAlias, change.ContentTypeKey)))
            {
                throw new ArgumentException(
                    $"The rule of '{change.RoleAlias}' on node '{change.NodeKey}' for document type '{change.ContentTypeKey}' is in the list more than once.",
                    nameof(changes));
            }

            if (change.ContentTypeKey is not null)
            {
                foreach (var entry in change.Entries)
                {
                    StoredVerb(entry.Verb);
                }
            }
        }
    }

    /// <summary>Gets the verb an entry of a rule for one document type is stored under.</summary>
    /// <param name="verb">The ordinary verb.</param>
    /// <returns>The stored verb.</returns>
    /// <exception cref="ArgumentException">The permission can't be limited to a document type.</exception>
    private static string StoredVerb(string verb) =>
        ContentTypeRuleVerbs.TryGetStoredVerb(verb, out var storedVerb)
            ? storedVerb
            : throw new ArgumentException($"'{verb}' can't be limited to a document type.", nameof(verb));

    /// <summary>The rows of a general rule.</summary>
    /// <param name="db">The context.</param>
    /// <param name="change">The rule.</param>
    /// <returns>The query.</returns>
    private static IQueryable<AdvancedPermissionEntity> GeneralRows(AdvancedPermissionsDbContext db, PermissionRuleChange change) =>
        db.Permissions.Where(row => row.NodeKey == change.NodeKey && row.RoleAlias == change.RoleAlias);

    /// <summary>The rows of a rule for one document type, without the create rules under the same key.</summary>
    /// <param name="db">The context.</param>
    /// <param name="change">The rule.</param>
    /// <returns>The query.</returns>
    private static IQueryable<DocTypePermissionEntity> ContentTypeRows(AdvancedPermissionsDbContext db, PermissionRuleChange change) =>
        db.DocTypePermissions.Where(row =>
            row.NodeKey == change.NodeKey
            && row.RoleAlias == change.RoleAlias
            && row.ContentTypeKey == change.ContentTypeKey
            && StoredVerbs.Contains(row.Verb));
}
