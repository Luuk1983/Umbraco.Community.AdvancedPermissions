using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using NSubstitute;
using Umbraco.Cms.Core.Events;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Core.Constants;
using Umbraco.Community.AdvancedPermissions.Core.Interfaces;
using Umbraco.Community.AdvancedPermissions.Core.Models;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Controllers;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Core.Services;
using Umbraco.Community.AdvancedPermissions.Notifications;
using Umbraco.Community.AdvancedPermissions.Services;
using Umbraco.Community.AdvancedPermissions.Services.StartNodes;
using static Umbraco.Community.AdvancedPermissions.Core.Constants.AdvancedPermissionsConstants;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests that the endpoints for create rules behave as if rules for one document type didn't exist, although both
/// are in one table under one key. The controller is built by a container, as in a site, over the real service.
/// </summary>
public sealed class DocTypePermissionsControllerKeptVerbsTests
{
    private const string Role = "editors";
    private const string UpdateOfType = "Umb.Document.UpdateOfType";
    private const string OtherPackage = "Another.Package.Verb";

    private static readonly Guid Node = Guid.NewGuid();
    private static readonly Guid Type = Guid.NewGuid();

    private readonly IDocTypePermissionRepository _repository = Substitute.For<IDocTypePermissionRepository>();
    private readonly IEventAggregator _events = Substitute.For<IEventAggregator>();
    private readonly ContentTypeRuleSite _site = new();
    private readonly DocTypePermissionsController _sut;

    /// <summary>Stores a create rule, a rule for the type and another package's row under one key.</summary>
    public DocTypePermissionsControllerKeptVerbsTests()
    {
        IReadOnlyList<DocTypePermissionEntry> rows = [Row(VerbCreateOfType), Row(UpdateOfType), Row(OtherPackage)];
        _repository.GetByRoleAndContentTypeAsync(Role, Type, Arg.Any<CancellationToken>()).Returns(rows);
        _repository.GetByContentTypeAndNodesAsync(Type, Arg.Any<IEnumerable<Guid>>(), Arg.Any<CancellationToken>()).Returns(rows);

        var contentTypes = Substitute.For<IContentTypeService>();
        contentTypes.GetAsync(Arg.Any<Guid>()).Returns((IContentType?)null);

        var container = new ServiceCollection()
            .AddSingleton(_repository)
            .AddSingleton(_events)
            .AddSingleton(_site.Caches)
            .AddSingleton(_site.Entities)
            .AddSingleton(_site.Users)
            .AddSingleton<ILogger<DocTypePermissionService>>(NullLogger<DocTypePermissionService>.Instance)
            .AddSingleton(contentTypes)
            .AddSingleton(Substitute.For<IStartNodeAccessService>())
            .AddSingleton(TestAuthorizers.AllowAll())
            .AddSingleton<IDocTypePermissionResolver, DocTypePermissionResolver>()
            .AddSingleton<AdvancedPermissionCache>()
            .AddSingleton<DocTypePermissionCache>()
            .AddSingleton<IDocTypePermissionService, DocTypePermissionService>()
            .AddKeyedSingleton<IDocTypePermissionService, CreateRuleService>(CreateRuleService.ServiceKey)
            .BuildServiceProvider();
        _sut = ActivatorUtilities.CreateInstance<DocTypePermissionsController>(container);
    }

    /// <summary>
    /// The editor sends back every row it got, and the save refuses verbs it doesn't know. So returning a rule for
    /// the type here would block every save of a create rule.
    /// </summary>
    [Fact]
    public async Task GetForEditor_ReturnsTheRowsAndStampOfBefore()
    {
        var result = await _sut.GetForEditor(CancellationToken.None, Role, Type);

        var node = Assert.Single(Assert.IsAssignableFrom<IReadOnlyList<DocTypeEditorNodeResponseModel>>(Assert.IsType<OkObjectResult>(result).Value));
        Assert.Equal([VerbCreateOfType, OtherPackage], node.Entries.Select(entry => entry.Verb));
        Assert.Equal(node.Entries.ComputeFromResponse(), node.Stamp);
    }

    /// <summary>The explanation in the viewer doesn't name them as a reason either.</summary>
    [Fact]
    public async Task PathEntries_ReturnsTheRowsOfBefore()
    {
        var result = await _sut.PathEntries(CancellationToken.None, _site.Newsroom, Type);

        var body = Assert.IsType<DocTypePathEntriesResponseModel>(Assert.IsType<OkObjectResult>(result).Value);
        Assert.Equal([VerbCreateOfType, OtherPackage], body.Entries.Select(entry => entry.Verb));
    }

    /// <summary>Both saves tell the store to leave the rules for one document type alone, and only those.</summary>
    /// <param name="batch">Whether the batch endpoint is used.</param>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Save_LeavesTheRulesForATypeAlone(bool batch)
    {
        SavePermissionEntryItem[] entries = [new(VerbCreateOfType, "Deny", "ThisNodeOnly")];

        var result = batch
            ? await _sut.BatchSaveDocTypePermissions(
                new BatchSaveDocTypePermissionsRequestModel([new BatchSaveDocTypePermissionsNode(Node, Role, Type, entries, "stamp")]),
                CancellationToken.None)
            : await _sut.Save(new SaveDocTypePermissionsRequestModel(Node, Role, Type, entries, "stamp"), CancellationToken.None);

        Assert.IsAssignableFrom<IStatusCodeActionResult>(result);
        Assert.Equal(200, ((IStatusCodeActionResult)result).StatusCode);
        var save = Assert.Single(_repository.ReceivedCalls());
        Assert.Equal(nameof(IDocTypePermissionRepository.SaveManyAsync), save.GetMethodInfo().Name);
        Assert.Equal(ContentTypeRuleVerbs.All, save.GetArguments()[1]);
        var saved = Assert.Single(((IEnumerable<(Guid NodeKey, string RoleAlias, Guid ContentTypeKey, IEnumerable<(string Verb, PermissionState State, PermissionScope Scope, bool IsPriorityOverride)> Entries, string? ExpectedStamp)>)save.GetArguments()[0]!).ToList());
        Assert.Equal((Node, Role, Type, "stamp"), (saved.NodeKey, saved.RoleAlias, saved.ContentTypeKey, saved.ExpectedStamp));
        Assert.Equal((VerbCreateOfType, PermissionState.Deny, PermissionScope.ThisNodeOnly, false), Assert.Single(saved.Entries));
    }

    /// <summary>Saving a create rule raises what it always did, and leaves the resolved permissions alone.</summary>
    [Fact]
    public async Task Save_RaisesWhatItAlwaysDid()
    {
        var cache = new AdvancedPermissionCache(_site.Caches);
        cache.SetResolved(_site.User.Key, Node, new Dictionary<string, EffectivePermission>());

        await _sut.Save(
            new SaveDocTypePermissionsRequestModel(Node, Role, Type, [new(VerbCreateOfType, "Deny", "ThisNodeOnly")]), CancellationToken.None);

        await _events.Received(1).PublishAsync(
            Arg.Is<DocTypePermissionsChangedNotification>(raised =>
                raised.NodeKey == Node && raised.RoleAlias == Role
                && raised.ContentTypeKeys.SequenceEqual(new[] { Type }) && raised.Verbs.Count == 0),
            Arg.Any<CancellationToken>());
        Assert.Single(_events.ReceivedCalls());
        Assert.NotNull(cache.GetResolved(_site.User.Key, Node));
    }

    /// <summary>The audits resolve create rules only.</summary>
    [Fact]
    public async Task Audit_IgnoresTheRulesForAType()
    {
        _repository.GetByRoleAsync(Role, Arg.Any<CancellationToken>())
            .Returns([Row(UpdateOfType) with { NodeKey = VirtualRootNodeKey, State = PermissionState.Deny }]);
        _repository.GetByRoleAsync(EveryoneRoleAlias, Arg.Any<CancellationToken>()).Returns([]);
        var service = new DocTypePermissionService(
            _repository, new DocTypePermissionResolver(), _site.Users,
            new DocTypePermissionCache(_site.Caches), _events, NullLogger<DocTypePermissionService>.Instance);

        var result = await service.ResolveCreateForRolesAsync([Role, EveryoneRoleAlias], [Node], Type);

        Assert.True(result.IsAllowed);
        Assert.Empty(result.Reasoning);
    }

    /// <summary>
    /// C# code that uses the save which replaces every verb can remove rules for a type. The resolved permissions
    /// are then forgotten too.
    /// </summary>
    [Fact]
    public async Task ServiceSaveThatReplacesEverything_ForgetsTheResolvedPermissions()
    {
        var cache = new AdvancedPermissionCache(_site.Caches);
        cache.SetResolved(_site.User.Key, Node, new Dictionary<string, EffectivePermission>());
        var service = new DocTypePermissionService(
            _repository, new DocTypePermissionResolver(), _site.Users,
            new DocTypePermissionCache(_site.Caches), _events, NullLogger<DocTypePermissionService>.Instance, cache);

        await service.SaveManyAsync([(Node, Role, Type, [], null)]);

        Assert.Null(cache.GetResolved(_site.User.Key, Node));
    }

    private static DocTypePermissionEntry Row(string verb) =>
        new(Guid.NewGuid(), Node, Type, Role, verb, PermissionState.Allow, PermissionScope.DescendantsOnly);
}
