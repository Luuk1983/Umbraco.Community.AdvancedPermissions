using Umbraco.Community.AdvancedPermissions.Abstractions.Concurrency;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Exceptions;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Data.Repositories;

namespace Umbraco.Community.AdvancedPermissions.Data.Tests;

/// <summary>
/// Tests the save that leaves some verbs alone. Create rules and rules for one document type share a table and a
/// key, and are edited on different screens: saving one must not remove the other, nor report a conflict about it.
/// </summary>
public sealed class DocTypePermissionRepositoryKeptVerbsTests : IAsyncLifetime
{
    private const string Role = "editors";
    private const string UpdateOfType = "Umb.Document.UpdateOfType";
    private const string OtherPackage = "Another.Package.Verb";

    private static readonly Guid Node = Guid.NewGuid();
    private static readonly Guid Type = Guid.NewGuid();

    private InMemoryPermissionDatabase _database = null!;
    private DocTypePermissionRepository _repository = null!;

    /// <inheritdoc />
    public async Task InitializeAsync()
    {
        _database = await InMemoryPermissionDatabase.CreateAsync();
        _repository = new DocTypePermissionRepository(_database.Factory);
        await _repository.SaveAsync(
            Node,
            Role,
            Type,
            [
                Row(AdvancedPermissionsConstants.VerbCreateOfType, PermissionState.Allow),
                Row(UpdateOfType, PermissionState.Deny),
                Row(OtherPackage, PermissionState.Deny),
            ]);
    }

    /// <inheritdoc />
    public async Task DisposeAsync() => await _database.DisposeAsync();

    /// <summary>The kept verb stays; everything else is replaced as always, another package's row included.</summary>
    [Fact]
    public async Task KeptVerbs_AreNotDeleted_TheRestIs()
    {
        await _repository.SaveManyAsync(
            [(Node, Role, Type, [Row(AdvancedPermissionsConstants.VerbCreateOfType, PermissionState.Deny)], null)],
            ContentTypeRuleVerbs.All);

        var stored = await StoredAsync();
        Assert.Equal(
            [(AdvancedPermissionsConstants.VerbCreateOfType, PermissionState.Deny), (UpdateOfType, PermissionState.Deny)],
            stored.Select(e => (e.Verb, e.State)).Order());
    }

    /// <summary>The caller read its entries without the kept verbs, so that is what its stamp is compared with.</summary>
    [Fact]
    public async Task KeptVerbs_AreNotInTheStamp()
    {
        var stamp = PermissionStamp.ComputeForDocType((await StoredAsync()).Where(e => e.Verb != UpdateOfType));

        await _repository.SaveManyAsync([(Node, Role, Type, [], stamp)], ContentTypeRuleVerbs.All);

        Assert.Equal(UpdateOfType, Assert.Single(await StoredAsync()).Verb);
    }

    /// <summary>A conflict shows what the caller can do something about.</summary>
    [Fact]
    public async Task KeptVerbs_AreNotInAReportedConflict()
    {
        var thrown = await Assert.ThrowsAsync<DocTypePermissionConcurrencyException>(() =>
            _repository.SaveManyAsync([(Node, Role, Type, [], "stale")], ContentTypeRuleVerbs.All));

        var conflict = Assert.Single(thrown.Conflicts);
        Assert.Equal(
            [OtherPackage, AdvancedPermissionsConstants.VerbCreateOfType],
            conflict.CurrentEntries.Select(e => e.Verb).Order());
        Assert.Equal(PermissionStamp.ComputeForDocType(conflict.CurrentEntries), conflict.CurrentStamp);
        Assert.Equal(3, (await StoredAsync()).Count);
    }

    /// <summary>Writing a verb that is to be left alone is a contradiction, refused before anything is written.</summary>
    [Fact]
    public async Task EntryWithAKeptVerb_IsRefused()
    {
        await Assert.ThrowsAsync<ArgumentException>(() => _repository.SaveManyAsync(
            [(Node, Role, Type, [Row(UpdateOfType, PermissionState.Allow)], null)],
            ContentTypeRuleVerbs.All));

        Assert.Equal(3, (await StoredAsync()).Count);
    }

    /// <summary>The save of earlier releases keeps replacing every verb, as it says it does.</summary>
    [Fact]
    public async Task SaveWithoutKeptVerbs_ReplacesEveryVerb()
    {
        var stamp = PermissionStamp.ComputeForDocType(await StoredAsync());

        await _repository.SaveManyAsync([(Node, Role, Type, [], stamp)]);

        Assert.Empty(await StoredAsync());
    }

    /// <summary>Everything stored for a document type, wherever it is and whoever it is for.</summary>
    [Fact]
    public async Task GetByContentTypeAsync_ReturnsEveryNodeAndGroup()
    {
        await _repository.SaveAsync(Guid.NewGuid(), "writers", Type, [Row(UpdateOfType, PermissionState.Allow)]);
        await _repository.SaveAsync(Node, Role, Guid.NewGuid(), [Row(UpdateOfType, PermissionState.Allow)]);

        var entries = await _repository.GetByContentTypeAsync(Type);

        Assert.Equal(4, entries.Count);
        Assert.All(entries, entry => Assert.Equal(Type, entry.ContentTypeKey));
        Assert.Equal(["editors", "writers"], entries.Select(entry => entry.RoleAlias).Distinct().Order());
    }

    private Task<IReadOnlyList<DocTypePermissionEntry>> StoredAsync() => _repository.GetByRoleAndContentTypeAsync(Role, Type);

    private static (string Verb, PermissionState State, PermissionScope Scope, bool IsPriorityOverride) Row(string verb, PermissionState state) =>
        (verb, state, PermissionScope.DescendantsOnly, false);
}
