using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using NSubstitute;
using Umbraco.Cms.Core.Events;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Notifications;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Notifications;
using static Umbraco.Community.AdvancedPermissions.Abstractions.Constants.AdvancedPermissionsConstants;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests what happens to the rules for a document type when that type is deleted. Deleting one raises no event of
/// this package by itself, so without these notifications an open editor or viewer keeps showing rules that are
/// gone.
/// </summary>
public sealed class DocTypePermissionCleanupContentTypeRuleTests
{
    private readonly ContentTypeRuleSite _site = new();
    private readonly IEventAggregator _events = Substitute.For<IEventAggregator>();
    private readonly List<AdvancedPermissionsChangedNotification> _raised = [];
    private readonly AdvancedPermissionCache _resolved;
    private readonly DocTypePermissionCleanup _sut;

    /// <summary>Makes the handler over a site with working caches.</summary>
    public DocTypePermissionCleanupContentTypeRuleTests()
    {
        _site.ContentTypeRules
            .GetByContentTypeAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>())
            .Returns(call => _site.TypeRules.Where(rule => rule.ContentTypeKey == call.Arg<Guid>()).ToList());
        _site.ContentTypeRules
            .When(rules => rules.DeleteAllForContentTypeAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>()))
            .Do(call => _site.TypeRules.RemoveAll(rule => rule.ContentTypeKey == call.Arg<Guid>()));
        _events
            .PublishAsync(Arg.Do<AdvancedPermissionsChangedNotification>(_raised.Add), Arg.Any<CancellationToken>())
            .Returns(Task.CompletedTask);
        _resolved = new AdvancedPermissionCache(_site.Caches);
        _sut = new DocTypePermissionCleanup(
            _site.ContentTypeRules,
            new DocTypePermissionCache(_site.Caches),
            NullLogger<DocTypePermissionCleanup>.Instance,
            _resolved,
            _events);
    }

    /// <summary>The permissions change at once, not when the cache runs out.</summary>
    [Fact]
    public async Task DeletedType_ItsRulesStopCountingAtOnce()
    {
        _site.AddTypeRule(VirtualRootNodeKey, PermissionState.Allow);
        Assert.True((await Resolve()).IsAllowed);

        await _sut.HandleAsync(Deleted(_site.NewsItemType), CancellationToken.None);

        Assert.False((await Resolve()).IsAllowed);
    }

    /// <summary>One notification per page and user group, with the ordinary verbs of the rules that are gone.</summary>
    [Fact]
    public async Task DeletedType_RaisesOneNotificationPerPageAndGroup()
    {
        _site.AddTypeRule(_site.Newsroom, PermissionState.Allow);
        _site.AddTypeRule(_site.Newsroom, PermissionState.Allow, "Umb.Document.DeleteOfType");
        _site.AddTypeRule(_site.Newsroom, PermissionState.Allow, VerbCreateOfType);
        _site.AddTypeRule(VirtualRootNodeKey, PermissionState.Deny);

        await _sut.HandleAsync(Deleted(_site.NewsItemType), CancellationToken.None);

        Assert.Equal(2, _raised.Count);
        var newsroom = Assert.Single(_raised, raised => raised.NodeKey == _site.Newsroom);
        Assert.Equal(ContentTypeRuleSite.Writers, newsroom.RoleAlias);
        Assert.Equal([VerbUpdate, VerbDelete], newsroom.Verbs);
        Assert.Equal([VerbUpdate], Assert.Single(_raised, raised => raised.NodeKey == VirtualRootNodeKey).Verbs);
    }

    /// <summary>Who reads again because of the notification must not find the old answer in a cache.</summary>
    [Fact]
    public async Task DeletedType_CachesAreClearedBeforeTheNotification()
    {
        _site.AddTypeRule(VirtualRootNodeKey, PermissionState.Allow);
        await Resolve();
        bool? allowedWhenRaised = null;
        _events
            .PublishAsync(Arg.Any<AdvancedPermissionsChangedNotification>(), Arg.Any<CancellationToken>())
            .Returns(async _ => allowedWhenRaised = (await Resolve()).IsAllowed);

        await _sut.HandleAsync(Deleted(_site.NewsItemType), CancellationToken.None);

        Assert.False(allowedWhenRaised);
    }

    /// <summary>A type with only create rules raises nothing and leaves the answers alone, as before.</summary>
    [Fact]
    public async Task DeletedTypeWithOnlyCreateRules_RaisesNothing()
    {
        _site.AddTypeRule(_site.Newsroom, PermissionState.Allow, VerbCreateOfType);
        await Resolve();

        await _sut.HandleAsync(Deleted(_site.NewsItemType), CancellationToken.None);

        Assert.Empty(_raised);
        Assert.NotNull(_resolved.GetResolved(_site.User.Key, _site.NewsItems[0]));
    }

    /// <summary>When the rules could not be removed they still count, so nothing is announced.</summary>
    [Fact]
    public async Task FailedCleanup_RaisesNothing()
    {
        _site.AddTypeRule(_site.Newsroom, PermissionState.Allow);
        _site.ContentTypeRules
            .DeleteAllForContentTypeAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromException(new InvalidOperationException("database is gone")));

        await _sut.HandleAsync(Deleted(_site.NewsItemType), CancellationToken.None);

        Assert.Empty(_raised);
    }

    /// <summary>The constructor of earlier releases keeps cleaning up, without notifications.</summary>
    [Fact]
    public async Task OldConstructor_KeepsWorking()
    {
        var sut = new DocTypePermissionCleanup(
            _site.ContentTypeRules, new DocTypePermissionCache(_site.Caches), NullLogger<DocTypePermissionCleanup>.Instance);

        await sut.HandleAsync(Deleted(_site.NewsItemType), CancellationToken.None);

        await _site.ContentTypeRules.Received(1).DeleteAllForContentTypeAsync(_site.NewsItemType, Arg.Any<CancellationToken>());
        Assert.Empty(_raised);
    }

    private Task<EffectivePermission> Resolve() =>
        _site.Service.ResolveAsync(_site.User.Key, _site.NewsItems[0], _site.PathToNewsItem, VerbUpdate);

    private static ContentTypeDeletedNotification Deleted(Guid key)
    {
        var type = Substitute.For<IContentType>();
        type.Key.Returns(key);
        return new ContentTypeDeletedNotification(type, new EventMessages());
    }
}
