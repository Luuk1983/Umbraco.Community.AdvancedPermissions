using Umbraco.Community.AdvancedPermissions.Abstractions.Concurrency;
using Umbraco.Community.AdvancedPermissions.Abstractions.Exceptions;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Entry = (string Verb, Umbraco.Community.AdvancedPermissions.Abstractions.Models.PermissionState State, Umbraco.Community.AdvancedPermissions.Abstractions.Models.PermissionScope Scope, bool IsPriorityOverride);

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// A site can have a store of its own that was written before a save could leave verbs alone. The default
/// implementation then has to keep them, or editing a create rule would remove a rule for one document type.
/// </summary>
public sealed class KeptVerbsDefaultTests
{
    private const string Role = "editors";
    private const string CreateRule = "Umb.Document.CreateOfType";
    private const string TypeRule = "Umb.Document.DeleteOfType";

    private static readonly Guid Node = Guid.NewGuid();
    private static readonly Guid Type = Guid.NewGuid();

    private readonly OldStore _store = new();
    private readonly IDocTypePermissionRepository _sut;

    /// <summary>Stores a create rule and a rule for the document type under one key.</summary>
    public KeptVerbsDefaultTests()
    {
        _sut = _store;
        _store.Rows.Add(Row(Node, CreateRule, PermissionState.Allow));
        _store.Rows.Add(Row(Node, TypeRule, PermissionState.Deny));
    }

    /// <summary>Overwriting, without a stamp, is where the rule was lost.</summary>
    [Fact]
    public async Task Save_WithoutStamp_KeepsTheOtherRule()
    {
        await _sut.SaveManyAsync([Change(null)], [TypeRule]);

        Assert.Equal([(CreateRule, PermissionState.Deny), (TypeRule, PermissionState.Deny)], Stored());
    }

    /// <summary>The caller's stamp doesn't cover the rule it knows nothing about, and is still accepted.</summary>
    [Fact]
    public async Task Save_WithTheStampOfWhatTheCallerRead_IsAccepted()
    {
        var stamp = PermissionStamp.ComputeForDocType([_store.Rows[0]]);

        await _sut.SaveManyAsync([Change(stamp)], [TypeRule]);

        Assert.Equal([(CreateRule, PermissionState.Deny), (TypeRule, PermissionState.Deny)], Stored());
    }

    /// <summary>A real conflict is refused, and reported without the rule the caller knows nothing about.</summary>
    [Fact]
    public async Task Save_WithAnOldStamp_IsRefusedWithoutMentioningTheOtherRule()
    {
        var thrown = await Assert.ThrowsAsync<DocTypePermissionConcurrencyException>(() => _sut.SaveManyAsync([Change("old")], [TypeRule]));

        var conflict = Assert.Single(thrown.Conflicts);
        Assert.Equal(CreateRule, Assert.Single(conflict.CurrentEntries).Verb);
        Assert.Equal(PermissionStamp.ComputeForDocType(conflict.CurrentEntries), conflict.CurrentStamp);
        Assert.Equal([(CreateRule, PermissionState.Allow), (TypeRule, PermissionState.Deny)], Stored());
    }

    /// <summary>What is not to be left alone is replaced, and a rule on another page has nothing to do with it.</summary>
    [Fact]
    public async Task Save_OnlyKeepsWhatItWasToldTo()
    {
        _store.Rows.Add(Row(Node, "Other.Verb", PermissionState.Allow));
        _store.Rows.Add(Row(Guid.NewGuid(), TypeRule, PermissionState.Allow));

        await _sut.SaveManyAsync([Change(null)], [TypeRule]);

        Assert.Equal([(CreateRule, PermissionState.Deny), (TypeRule, PermissionState.Deny)], Stored());
        Assert.Equal(3, _store.Rows.Count);
    }

    /// <summary>The same goes for an entry that would end up next to the one that is left alone.</summary>
    [Fact]
    public async Task Save_OfAVerbToLeaveAlone_IsRefused() =>
        await Assert.ThrowsAsync<ArgumentException>(() => _sut.SaveManyAsync(
            [(Node, Role, Type, (IEnumerable<Entry>)[(TypeRule, PermissionState.Allow, PermissionScope.DescendantsOnly, false)], null)], [TypeRule]));

    /// <summary>A replaced service gets the same treatment.</summary>
    [Fact]
    public async Task Service_KeepsTheOtherRuleToo()
    {
        IDocTypePermissionService service = new OldService(_store);

        await service.SaveManyAsync([(Node, Role, Type, (IReadOnlyList<Entry>)[NewCreateRule], null)], [TypeRule]);

        Assert.Equal([(CreateRule, PermissionState.Deny), (TypeRule, PermissionState.Deny)], Stored());
    }

    private static Entry NewCreateRule => (CreateRule, PermissionState.Deny, PermissionScope.ThisNodeOnly, false);

    private static (Guid, string, Guid, IEnumerable<Entry>, string?) Change(string? stamp) => (Node, Role, Type, [NewCreateRule], stamp);

    private static DocTypePermissionEntry Row(Guid node, string verb, PermissionState state) =>
        new(Guid.NewGuid(), node, Type, Role, verb, state, PermissionScope.ThisNodeOnly);

    private IEnumerable<(string Verb, PermissionState State)> Stored() =>
        _store.Rows.Where(row => row.NodeKey == Node).Select(row => (row.Verb, row.State)).OrderBy(row => row.Verb, StringComparer.Ordinal);

    /// <summary>A store as somebody could have written it for 19.0: every save replaces every verb.</summary>
    private sealed class OldStore : IDocTypePermissionRepository
    {
        public List<DocTypePermissionEntry> Rows { get; } = [];

        public Task<IReadOnlyList<DocTypePermissionEntry>> GetByRoleAsync(string roleAlias, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<DocTypePermissionEntry>> GetByRoleAndContentTypeAsync(string roleAlias, Guid contentTypeKey, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<DocTypePermissionEntry>>(Rows.Where(row => row.RoleAlias == roleAlias && row.ContentTypeKey == contentTypeKey).ToList());

        public Task SaveAsync(Guid nodeKey, string roleAlias, Guid contentTypeKey, IEnumerable<Entry> entries, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task SaveManyAsync(IEnumerable<(Guid NodeKey, string RoleAlias, Guid ContentTypeKey, IEnumerable<Entry> Entries, string? ExpectedStamp)> batch, CancellationToken cancellationToken = default)
        {
            foreach (var (node, role, type, entries, stamp) in batch)
            {
                var current = Rows.Where(row => (row.NodeKey, row.RoleAlias, row.ContentTypeKey) == (node, role, type)).ToList();
                if (stamp is not null && stamp != PermissionStamp.ComputeForDocType(current))
                {
                    throw new DocTypePermissionConcurrencyException(
                        [new DocTypePermissionConflict(node, role, type, current, PermissionStamp.ComputeForDocType(current))]);
                }

                Rows.RemoveAll(current.Contains);
                Rows.AddRange(entries.Select(entry =>
                    new DocTypePermissionEntry(Guid.NewGuid(), node, type, role, entry.Verb, entry.State, entry.Scope, entry.IsPriorityOverride)));
            }

            return Task.CompletedTask;
        }

        public Task DeleteAllForNodeAsync(Guid nodeKey, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task DeleteAllForContentTypeAsync(Guid contentTypeKey, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task DeleteAllForRoleAsync(string roleAlias, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<IReadOnlyList<DocTypePermissionEntry>> GetByContentTypeAndNodesAsync(Guid contentTypeKey, IEnumerable<Guid> nodeKeys, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }

    /// <summary>A service from the same time, over that store.</summary>
    /// <param name="store">The store.</param>
    private sealed class OldService(OldStore store) : IDocTypePermissionService
    {
        public Task<EffectivePermission> ResolveCreateAsync(Guid userKey, Guid parentNodeKey, IReadOnlyList<Guid> parentPathFromRoot, Guid contentTypeKey, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<EffectivePermission> ResolveCreateForRolesAsync(IReadOnlyList<string> roleAliases, IReadOnlyList<Guid> parentPathFromRoot, Guid contentTypeKey, string verb, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<DocTypePermissionEntry>> GetEditorEntriesAsync(string roleAlias, Guid contentTypeKey, CancellationToken cancellationToken = default) =>
            store.GetByRoleAndContentTypeAsync(roleAlias, contentTypeKey, cancellationToken);

        public Task SaveEditorEntriesAsync(Guid nodeKey, string roleAlias, Guid contentTypeKey, IEnumerable<Entry> entries, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task SaveManyAsync(IReadOnlyList<(Guid NodeKey, string RoleAlias, Guid ContentTypeKey, IReadOnlyList<Entry> Entries, string? ExpectedStamp)> batch, CancellationToken cancellationToken = default) =>
            store.SaveManyAsync(batch.Select(item => (item.NodeKey, item.RoleAlias, item.ContentTypeKey, (IEnumerable<Entry>)item.Entries, item.ExpectedStamp)), cancellationToken);
    }
}
