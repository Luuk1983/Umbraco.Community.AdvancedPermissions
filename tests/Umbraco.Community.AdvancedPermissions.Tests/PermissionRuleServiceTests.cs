using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using NSubstitute;
using Umbraco.Cms.Core.Events;
using Umbraco.Community.AdvancedPermissions.Abstractions.Exceptions;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Data.Context;
using Umbraco.Community.AdvancedPermissions.Data.Repositories;
using Umbraco.Community.AdvancedPermissions.Notifications;
using Umbraco.Community.AdvancedPermissions.Services;
using static Umbraco.Community.AdvancedPermissions.Abstractions.Constants.AdvancedPermissionsConstants;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests what happens around a save of rules: which way it is stored, that no cache keeps an old answer, and who
/// hears about it.
/// </summary>
public sealed class PermissionRuleServiceTests
{
    private const string Role = "editors";

    private static readonly Guid Node = Guid.NewGuid();
    private static readonly Guid Type = Guid.NewGuid();

    private readonly ContentTypeRuleSite _site = new();
    private readonly IAdvancedPermissionService _permissions = Substitute.For<IAdvancedPermissionService>();
    private readonly IPermissionRuleRepository _repository = Substitute.For<IPermissionRuleRepository>();
    private readonly IEventAggregator _events = Substitute.For<IEventAggregator>();
    private readonly List<string> _log = [];
    private readonly List<AdvancedPermissionsChangedNotification> _permissionsChanged = [];
    private readonly List<DocTypePermissionsChangedNotification> _typesChanged = [];
    private readonly AdvancedPermissionCache _cache;
    private readonly DocTypePermissionCache _typeCache;

    /// <summary>The service on a site that replaced where general rules are saved.</summary>
    private readonly PermissionRuleService _sut;

    /// <summary>The service on any other site.</summary>
    private readonly PermissionRuleService _own;

    /// <summary>Makes the service over working caches, filled for the user group.</summary>
    public PermissionRuleServiceTests()
    {
        _cache = new AdvancedPermissionCache(_site.Caches);
        _typeCache = new DocTypePermissionCache(_site.Caches);
        _cache.SetRoleEntries(Role, []);
        _cache.SetResolved(_site.User.Key, Node, new Dictionary<string, EffectivePermission>());
        _typeCache.SetRoleEntries(Role, []);
        _events
            .PublishAsync(Arg.Do<AdvancedPermissionsChangedNotification>(Record), Arg.Any<CancellationToken>())
            .Returns(Task.CompletedTask);
        _events
            .PublishAsync(Arg.Do<DocTypePermissionsChangedNotification>(Record), Arg.Any<CancellationToken>())
            .Returns(Task.CompletedTask);
        _sut = Create(_permissions, _site.Rules);
        _own = Create(_site.Service, OwnStore());
    }

    /// <summary>
    /// A save of general rules only goes the way it always did, so that a site with a store of its own for them
    /// keeps working, and so do the notifications that come with it.
    /// </summary>
    [Fact]
    public async Task OnlyGeneralRules_AreSavedThroughTheExistingService()
    {
        await _sut.SaveManyAsync([General(VerbUpdate) with { ExpectedStamp = "stamp" }]);

        await _permissions.Received(1).SaveManyAsync(
            Arg.Is<IReadOnlyList<(Guid NodeKey, string RoleAlias, IReadOnlyList<(string Verb, PermissionState State, PermissionScope Scope, bool IsPriorityOverride)> Entries, string? ExpectedStamp)>>(batch =>
                batch.Count == 1 && batch[0].NodeKey == Node && batch[0].RoleAlias == Role && batch[0].ExpectedStamp == "stamp" && batch[0].Entries.Count == 1),
            Arg.Any<CancellationToken>());
        Assert.Empty(_repository.ReceivedCalls());
        Assert.Empty(_events.ReceivedCalls());
    }

    /// <summary>A refusal from there looks the same as one from the save of both kinds.</summary>
    [Fact]
    public async Task OnlyGeneralRules_AConflictIsReportedAsARuleConflict()
    {
        var current = new AdvancedPermissionEntry(Guid.NewGuid(), Node, Role, VerbUpdate, PermissionState.Deny, PermissionScope.ThisNodeOnly);
        _permissions
            .SaveManyAsync(Arg.Any<IReadOnlyList<(Guid, string, IReadOnlyList<(string, PermissionState, PermissionScope, bool)>, string?)>>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromException(new PermissionConcurrencyException([new PermissionConflict(Node, Role, [current], "now")])));

        var thrown = await Assert.ThrowsAsync<PermissionRuleConcurrencyException>(() => _sut.SaveManyAsync([General(VerbUpdate)]));

        var conflict = Assert.Single(thrown.Conflicts);
        Assert.Null(conflict.ContentTypeKey);
        Assert.Equal((Node, Role, "now"), (conflict.NodeKey, conflict.RoleAlias, conflict.CurrentStamp));
        Assert.Same(current, Assert.Single(conflict.CurrentEntries));
    }

    /// <summary>
    /// A site with its own service or store for general rules reads them from there. Saved with a rule for a type,
    /// they still have to end up there, and only the rule for the type goes to the package's table.
    /// </summary>
    /// <param name="ownService">Whether the service is the package's, so that only the store was replaced.</param>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task BothKinds_WithAReplacedStore_SavesTheGeneralRulesThere(bool ownService)
    {
        var (general, forType) = (General(VerbUpdate) with { ExpectedStamp = "stamp" }, ForType(VerbDelete));
        var permissions = ownService ? _site.Service : _permissions;

        await Create(permissions, ownService ? _site.Rules : OwnStore()).SaveManyAsync([forType, general]);

        Assert.Equal(ownService ? 1 : 0, _site.Rules.ReceivedCalls().Count(call => call.GetMethodInfo().Name == "SaveManyAsync"));
        Assert.Equal(ownService ? 0 : 1, _permissions.ReceivedCalls().Count());
        await _repository.Received(1).SaveManyAsync(
            Arg.Is<IReadOnlyList<PermissionRuleChange>>(saved => saved.Count == 1 && saved[0] == forType), Arg.Any<CancellationToken>());
    }

    /// <summary>When the general rules are refused, the rule for the type isn't saved either.</summary>
    [Fact]
    public async Task BothKinds_WithAReplacedStore_ARefusalSavesNothing()
    {
        _permissions
            .SaveManyAsync(Arg.Any<IReadOnlyList<(Guid, string, IReadOnlyList<(string, PermissionState, PermissionScope, bool)>, string?)>>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromException(new PermissionConcurrencyException([new PermissionConflict(Node, Role, [], "now")])));

        await Assert.ThrowsAsync<PermissionRuleConcurrencyException>(() => _sut.SaveManyAsync([General(VerbUpdate), ForType(VerbDelete)]));

        Assert.Empty(_repository.ReceivedCalls());
    }

    /// <summary>As soon as there is a rule for a type, everything goes in one transaction.</summary>
    [Fact]
    public async Task BothKinds_AreSavedTogether()
    {
        PermissionRuleChange[] changes = [General(VerbUpdate), ForType(VerbDelete)];

        await _own.SaveManyAsync(changes);

        await _repository.Received(1).SaveManyAsync(changes, Arg.Any<CancellationToken>());
        Assert.Empty(_site.Rules.ReceivedCalls());
    }

    /// <summary>
    /// A rule for a type tells both kinds of listeners: those of the document type table, in stored verbs, and
    /// those of permissions, in ordinary verbs. The second one makes open editors and viewers look again.
    /// </summary>
    [Fact]
    public async Task RuleForAType_RaisesBothNotifications()
    {
        await _own.SaveManyAsync([General(VerbUpdate), ForType(VerbDelete)]);

        Assert.Equal([VerbUpdate, VerbDelete], _permissionsChanged.Select(raised => Assert.Single(raised.Verbs)));
        Assert.All(_permissionsChanged, raised => Assert.Equal((Node, Role), (raised.NodeKey, raised.RoleAlias)));
        var typeChanged = Assert.Single(_typesChanged);
        Assert.Equal((Node, Role, Type, DocTypePermissionFamily.Document), (typeChanged.NodeKey, typeChanged.RoleAlias, typeChanged.ContentTypeKey, typeChanged.Family));
        Assert.Equal(["Umb.Document.DeleteOfType"], typeChanged.Verbs);
    }

    /// <summary>
    /// Every cache is cleared before the first notification: who reads again because of it must find the new
    /// rules, and is not told a second time.
    /// </summary>
    [Fact]
    public async Task Caches_AreClearedBeforeAnythingIsRaised()
    {
        await _own.SaveManyAsync([General(VerbUpdate), ForType(VerbDelete)]);

        Assert.Equal(3, _log.Count);
        Assert.All(_log, state => Assert.Equal("cleared", state));
    }

    /// <summary>A refused save changed nothing, so nothing is cleared or raised.</summary>
    [Fact]
    public async Task RefusedSave_ClearsAndRaisesNothing()
    {
        _repository
            .SaveManyAsync(Arg.Any<IReadOnlyList<PermissionRuleChange>>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromException(new PermissionRuleConcurrencyException([new PermissionRuleConflict(Node, Role, Type, [], "now")])));

        await Assert.ThrowsAsync<PermissionRuleConcurrencyException>(() => _own.SaveManyAsync([ForType(VerbDelete)]));

        Assert.Empty(_events.ReceivedCalls());
        Assert.Equal("cached", CacheState());
    }

    /// <summary>Nothing to save: nothing happens.</summary>
    [Fact]
    public async Task NoChanges_DoesNothing()
    {
        await _own.SaveManyAsync([]);

        Assert.Empty(_site.Rules.ReceivedCalls());
        Assert.Empty(_repository.ReceivedCalls());
        Assert.Empty(_events.ReceivedCalls());
    }

    private PermissionRuleService Create(IAdvancedPermissionService permissions, IAdvancedPermissionRepository store) =>
        new(permissions, store, _repository, _cache, _typeCache, _events, NullLogger<PermissionRuleService>.Instance);

    /// <summary>The package's own store. The tests never get as far as its database.</summary>
    /// <returns>The store.</returns>
    private static AdvancedPermissionRepository OwnStore() =>
        new(Substitute.For<IDbContextFactory<AdvancedPermissionsDbContext>>());

    private void Record(AdvancedPermissionsChangedNotification raised)
    {
        _permissionsChanged.Add(raised);
        _log.Add(CacheState());
    }

    private void Record(DocTypePermissionsChangedNotification raised)
    {
        _typesChanged.Add(raised);
        _log.Add(CacheState());
    }

    private string CacheState() =>
        (_cache.GetRoleEntries(Role), _cache.GetResolved(_site.User.Key, Node), _typeCache.GetRoleEntries(Role)) switch
        {
            (null, null, null) => "cleared",
            (not null, not null, not null) => "cached",
            _ => "partly cleared",
        };

    private static PermissionRuleChange General(string verb) =>
        new(Node, Role, null, [(verb, PermissionState.Allow, PermissionScope.ThisNodeAndDescendants, false)], null);

    private static PermissionRuleChange ForType(string verb) =>
        new(Node, Role, Type, [(verb, PermissionState.Allow, PermissionScope.DescendantsOnly, false)], null);
}
