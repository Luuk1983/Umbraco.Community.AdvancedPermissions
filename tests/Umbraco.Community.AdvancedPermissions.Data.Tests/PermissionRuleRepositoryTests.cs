using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Umbraco.Community.AdvancedPermissions.Abstractions.Concurrency;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Data.Context;
using Umbraco.Community.AdvancedPermissions.Data.Repositories;

namespace Umbraco.Community.AdvancedPermissions.Data.Tests;

/// <summary>
/// Tests the save that writes general rules and rules for one document type together. They are in two tables, but
/// one save is one thing to the person who pressed the button: all of it is stored, or nothing is.
/// </summary>
public sealed class PermissionRuleRepositoryTests : IAsyncLifetime
{
    private const string Role = "editors";
    private const string OtherPackage = "Another.Package.Verb";

    private static readonly Guid Node = Guid.NewGuid();
    private static readonly Guid Type = Guid.NewGuid();
    private static readonly string EmptyStamp = PermissionStamp.Compute([]);

    private InMemoryPermissionDatabase _database = null!;
    private AdvancedPermissionRepository _general = null!;
    private DocTypePermissionRepository _forTypes = null!;
    private PermissionRuleRepository _repository = null!;

    /// <inheritdoc />
    public async Task InitializeAsync()
    {
        _database = await InMemoryPermissionDatabase.CreateAsync();
        _general = new AdvancedPermissionRepository(_database.Factory);
        _forTypes = new DocTypePermissionRepository(_database.Factory);
        _repository = new PermissionRuleRepository(_database.Factory);
    }

    /// <inheritdoc />
    public async Task DisposeAsync() => await _database.DisposeAsync();

    /// <summary>Both kinds arrive in their own table, the one for a type under its stored verb.</summary>
    [Fact]
    public async Task SaveMany_StoresBothKinds()
    {
        await _repository.SaveManyAsync([General(PermissionState.Allow, EmptyStamp), ForType(PermissionState.Deny, EmptyStamp)]);

        var general = Assert.Single(await _general.GetByNodeAndRoleAsync(Node, Role));
        Assert.Equal((AdvancedPermissionsConstants.VerbUpdate, PermissionState.Allow), (general.Verb, general.State));
        var forType = Assert.Single(await _forTypes.GetByRoleAsync(Role));
        Assert.Equal(
            (Node, Type, "Umb.Document.UpdateOfType", PermissionState.Deny, PermissionScope.DescendantsOnly, true),
            (forType.NodeKey, forType.ContentTypeKey, forType.Verb, forType.State, forType.Scope, forType.IsPriorityOverride));
    }

    /// <summary>One outdated stamp, in either table, and neither table changes.</summary>
    /// <param name="generalIsOutdated">Whether the general rule has the outdated stamp.</param>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task SaveMany_OneOutdatedStamp_StoresNothing(bool generalIsOutdated)
    {
        var thrown = await Assert.ThrowsAsync<PermissionRuleConcurrencyException>(() => _repository.SaveManyAsync(
        [
            General(PermissionState.Allow, generalIsOutdated ? "outdated" : EmptyStamp),
            ForType(PermissionState.Allow, generalIsOutdated ? EmptyStamp : "outdated"),
        ]));

        Assert.Equal(generalIsOutdated ? null : Type, Assert.Single(thrown.Conflicts).ContentTypeKey);
        Assert.Empty(await _general.GetByNodeAndRoleAsync(Node, Role));
        Assert.Empty(await _forTypes.GetByRoleAsync(Role));
    }

    /// <summary>A rule for a type leaves the create rule and another package's row on the same page and type alone.</summary>
    [Fact]
    public async Task SaveMany_ForAType_LeavesOtherVerbsAlone()
    {
        await StoreOtherVerbsAsync();
        await _repository.SaveManyAsync([ForType(PermissionState.Allow, null)]);

        await _repository.SaveManyAsync([ForType(PermissionState.Deny, null) with { Entries = [] }]);

        Assert.Equal(
            [OtherPackage, AdvancedPermissionsConstants.VerbCreateOfType],
            (await _forTypes.GetByRoleAsync(Role)).Select(e => e.Verb).Order());
    }

    /// <summary>
    /// Somebody who changes a create rule for the same page and type doesn't make the stamp of this rule outdated.
    /// </summary>
    [Fact]
    public async Task SaveMany_ForAType_OtherVerbsAreNotInTheStamp()
    {
        await StoreOtherVerbsAsync();

        await _repository.SaveManyAsync([ForType(PermissionState.Allow, EmptyStamp)]);

        Assert.Equal(3, (await _forTypes.GetByRoleAsync(Role)).Count);
    }

    /// <summary>
    /// A conflict carries what is stored now in the verbs the caller uses, and the stamp to try again with.
    /// </summary>
    [Fact]
    public async Task SaveMany_Conflict_CanBeRetriedWithTheReportedStamp()
    {
        await StoreOtherVerbsAsync();
        await _repository.SaveManyAsync([ForType(PermissionState.Allow, null)]);

        var thrown = await Assert.ThrowsAsync<PermissionRuleConcurrencyException>(() =>
            _repository.SaveManyAsync([ForType(PermissionState.Deny, EmptyStamp)]));

        var conflict = Assert.Single(thrown.Conflicts);
        Assert.Equal((Node, Role, (Guid?)Type), (conflict.NodeKey, conflict.RoleAlias, conflict.ContentTypeKey));
        var current = Assert.Single(conflict.CurrentEntries);
        Assert.Equal((AdvancedPermissionsConstants.VerbUpdate, PermissionState.Allow), (current.Verb, current.State));
        Assert.Equal(PermissionStamp.Compute(conflict.CurrentEntries), conflict.CurrentStamp);

        await _repository.SaveManyAsync([ForType(PermissionState.Deny, conflict.CurrentStamp)]);
        Assert.Contains(await _forTypes.GetByRoleAsync(Role), e => e is { Verb: "Umb.Document.UpdateOfType", State: PermissionState.Deny });
    }

    /// <summary>Another page, group or type is another rule.</summary>
    [Fact]
    public async Task SaveMany_ForAType_LeavesOtherRulesAlone()
    {
        await _repository.SaveManyAsync(
        [
            ForType(PermissionState.Allow, null) with { NodeKey = Guid.NewGuid() },
            ForType(PermissionState.Allow, null) with { RoleAlias = "writers" },
            ForType(PermissionState.Allow, null) with { ContentTypeKey = Guid.NewGuid() },
        ]);

        await _repository.SaveManyAsync([ForType(PermissionState.Deny, EmptyStamp)]);

        Assert.Equal(3, (await _forTypes.GetByRoleAsync(Role)).Count);
        Assert.Single(await _forTypes.GetByRoleAsync("writers"));
    }

    /// <summary>The same rule twice, or a permission that can't be limited to a type, is a mistake of the caller.</summary>
    [Fact]
    public async Task SaveMany_InvalidInput_IsRefusedBeforeAnythingIsWritten()
    {
        await Assert.ThrowsAsync<ArgumentException>(() =>
            _repository.SaveManyAsync([ForType(PermissionState.Allow, null), ForType(PermissionState.Deny, null)]));
        await Assert.ThrowsAsync<ArgumentException>(() => _repository.SaveManyAsync(
        [
            General(PermissionState.Allow, null),
            ForType(PermissionState.Allow, null) with
            {
                Entries = [(AdvancedPermissionsConstants.VerbSort, PermissionState.Allow, PermissionScope.DescendantsOnly, false)],
            },
        ]));

        Assert.Empty(await _general.GetByNodeAndRoleAsync(Node, Role));
        Assert.Empty(await _forTypes.GetByRoleAsync(Role));
    }

    /// <summary>
    /// Two people who save the same rule at the same moment, each with the stamp they read: one is refused. Run
    /// for real, on a file, with a connection each.
    /// </summary>
    [Fact]
    public async Task SaveMany_TwoSaversWithTheSameStamp_OneIsRefused()
    {
        var path = Path.Combine(Path.GetTempPath(), $"advperm-rule-race-{Guid.NewGuid():N}.db");
        var options = new DbContextOptionsBuilder<AdvancedPermissionsDbContext>()
            .UseSqlite($"Data Source={path};Cache=Shared;Foreign Keys=True;Pooling=True")
            .Options;

        try
        {
            await using (var setup = new AdvancedPermissionsDbContext(options))
            {
                await setup.Database.EnsureCreatedAsync();
            }

            var repository = new PermissionRuleRepository(new SingleConnectionDbContextFactory(options));
            for (var round = 0; round < 10; round++)
            {
                var node = Guid.NewGuid();
                var start = new TaskCompletionSource();
                var savers = new[] { PermissionState.Allow, PermissionState.Deny }.Select(state => Task.Run(async () =>
                {
                    await start.Task;
                    try
                    {
                        await repository.SaveManyAsync(
                        [
                            General(state, EmptyStamp) with { NodeKey = node },
                            ForType(state, EmptyStamp) with { NodeKey = node },
                        ]);
                        return true;
                    }
                    catch (PermissionRuleConcurrencyException)
                    {
                        return false;
                    }
                })).ToList();
                start.SetResult();

                Assert.Single(await Task.WhenAll(savers), won => won);
            }
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            File.Delete(path);
        }
    }

    private Task StoreOtherVerbsAsync() =>
        _forTypes.SaveAsync(
            Node,
            Role,
            Type,
            [
                (AdvancedPermissionsConstants.VerbCreateOfType, PermissionState.Allow, PermissionScope.DescendantsOnly, false),
                (OtherPackage, PermissionState.Allow, PermissionScope.DescendantsOnly, false),
            ]);

    private static PermissionRuleChange General(PermissionState state, string? stamp) =>
        new(Node, Role, null, [(AdvancedPermissionsConstants.VerbUpdate, state, PermissionScope.ThisNodeAndDescendants, false)], stamp);

    private static PermissionRuleChange ForType(PermissionState state, string? stamp) =>
        new(Node, Role, Type, [(AdvancedPermissionsConstants.VerbUpdate, state, PermissionScope.DescendantsOnly, true)], stamp);
}
