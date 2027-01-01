using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using NSubstitute;
using Umbraco.Cms.Core.Events;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Controllers;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Core.Services;
using Umbraco.Community.AdvancedPermissions.Notifications;
using Umbraco.Community.AdvancedPermissions.Services;
using Umbraco.Community.AdvancedPermissions.Services.StartNodes;
using static Umbraco.Community.AdvancedPermissions.Abstractions.Constants.AdvancedPermissionsConstants;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests what the save endpoints accept for the default behaviour, the create rule for document types without a
/// rule of their own. The controller is built by a container, as in a site, over the real service.
/// </summary>
public sealed class DefaultBehaviourSaveTests
{
    private const string Role = "editors";

    private static readonly Guid Page = Guid.NewGuid();
    private static readonly Guid OtherPage = Guid.NewGuid();
    private static readonly Guid Type = Guid.NewGuid();

    private readonly IDocTypePermissionRepository _repository = Substitute.For<IDocTypePermissionRepository>();
    private readonly IEventAggregator _events = Substitute.For<IEventAggregator>();
    private readonly IContentTypeService _contentTypes = Substitute.For<IContentTypeService>();
    private readonly ContentTypeRuleSite _site = new();
    private readonly DocTypePermissionsController _sut;

    /// <summary>Builds the controller over a store that accepts everything.</summary>
    public DefaultBehaviourSaveTests()
    {
        var container = new ServiceCollection()
            .AddSingleton(_repository)
            .AddSingleton(_events)
            .AddSingleton(_site.Caches)
            .AddSingleton(_site.Entities)
            .AddSingleton(_site.Users)
            .AddSingleton<ILogger<DocTypePermissionService>>(NullLogger<DocTypePermissionService>.Instance)
            .AddSingleton(_contentTypes)
            .AddSingleton(Substitute.For<IAdvancedPermissionService>())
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

    /// <summary>What is refused: the verb, where it is set, the scopes, and the title of the problem.</summary>
    public static TheoryData<string, bool, string[], string> Refused => new()
    {
        { VerbElementCreateOfType, false, ["ThisNodeAndDescendants"], "Invalid verb" },
        { VerbElementCreateOfType, true, ["ThisNodeAndDescendants"], "Invalid verb" },
        { VerbCreateOfType, true, ["ThisNodeOnly"], "Invalid scope" },
        { VerbCreateOfType, true, ["DescendantsOnly"], "Invalid scope" },
        { VerbCreateOfType, true, ["ThisNodeAndDescendants", "ThisNodeAndDescendants"], "Overlapping entries" },
        { VerbCreateOfType, false, ["ThisNodeAndDescendants", "ThisNodeOnly"], "Overlapping entries" },
        { VerbCreateOfType, false, ["DescendantsOnly", "ThisNodeAndDescendants"], "Overlapping entries" },
        { VerbCreateOfType, false, ["ThisNodeOnly", "ThisNodeOnly"], "Overlapping entries" },
        { VerbCreateOfType, false, ["DescendantsOnly", "DescendantsOnly"], "Overlapping entries" },
        { VerbCreateOfType, false, ["ThisNodeOnly", "DescendantsOnly", "ThisNodeOnly"], "Overlapping entries" },
    };

    /// <summary>What is saved: where it is set, and the scopes.</summary>
    public static TheoryData<bool, string[]> Accepted => new()
    {
        { true, ["ThisNodeAndDescendants"] },
        { true, [] },
        { false, ["ThisNodeOnly", "DescendantsOnly"] },
        { false, ["ThisNodeAndDescendants"] },
        { false, ["ThisNodeOnly"] },
        { false, ["DescendantsOnly"] },
        { false, [] },
    };

    /// <summary>A default behaviour that can't be resolved in one way is refused, and nothing is written.</summary>
    /// <param name="verb">The verb of every entry.</param>
    /// <param name="onSite">Whether it is for the whole site instead of a page.</param>
    /// <param name="scopes">The scope of each entry.</param>
    /// <param name="title">The title of the problem.</param>
    [Theory]
    [MemberData(nameof(Refused))]
    public async Task DefaultBehaviour_IsRefused(string verb, bool onSite, string[] scopes, string title)
    {
        var node = onSite ? VirtualRootNodeKey : Page;

        foreach (var result in new[]
                 {
                     await SaveOneAsync(node, DefaultBehaviourContentTypeKey, Entries(verb, scopes)),
                     await SaveBatchAsync((node, DefaultBehaviourContentTypeKey, Entries(verb, scopes))),
                 })
        {
            var problem = Assert.IsType<ProblemDetails>(Assert.IsType<BadRequestObjectResult>(result).Value);
            Assert.Equal((title, 400), (problem.Title, problem.Status));
        }

        Assert.Empty(_repository.ReceivedCalls());
    }

    /// <summary>A valid default behaviour is saved.</summary>
    /// <param name="onSite">Whether it is for the whole site instead of a page.</param>
    /// <param name="scopes">The scope of each entry.</param>
    [Theory]
    [MemberData(nameof(Accepted))]
    public async Task DefaultBehaviour_IsSaved(bool onSite, string[] scopes)
    {
        var node = onSite ? VirtualRootNodeKey : Page;

        AssertOk(await SaveOneAsync(node, DefaultBehaviourContentTypeKey, Entries(VerbCreateOfType, scopes)));
        AssertOk(await SaveBatchAsync((node, DefaultBehaviourContentTypeKey, Entries(VerbCreateOfType, scopes))));

        Assert.Equal(2, _repository.ReceivedCalls().Count());
    }

    /// <summary>A batch is all or nothing, so one wrong default behaviour stops the rest too.</summary>
    [Fact]
    public async Task Batch_WithOneWrongDefaultBehaviour_SavesNothing()
    {
        var result = await SaveBatchAsync(
            (Page, Type, Entries(VerbCreateOfType, "ThisNodeOnly")),
            (VirtualRootNodeKey, DefaultBehaviourContentTypeKey, Entries(VerbCreateOfType, "ThisNodeOnly")));

        Assert.IsType<BadRequestObjectResult>(result);
        Assert.Empty(_repository.ReceivedCalls());
    }

    /// <summary>An ordinary document type keeps what it accepts today.</summary>
    /// <param name="verb">The verb of every entry.</param>
    /// <param name="onSite">Whether it is for the whole site instead of a page.</param>
    /// <param name="scopes">The scope of each entry.</param>
    /// <param name="title">Why the default behaviour is refused. Not used here.</param>
    [Theory]
    [MemberData(nameof(Refused))]
    public async Task OrdinaryDocumentType_IsSavedAsBefore(string verb, bool onSite, string[] scopes, string title)
    {
        _ = title;
        var node = onSite ? VirtualRootNodeKey : Page;

        AssertOk(await SaveOneAsync(node, Type, Entries(verb, scopes)));
        AssertOk(await SaveBatchAsync((node, Type, Entries(verb, scopes)), (OtherPage, Type, [])));
    }

    /// <summary>
    /// The change is announced as one for documents, so that the Library screens don't refresh. The key is known,
    /// so nothing has to be looked up.
    /// </summary>
    /// <param name="batch">Whether the batch endpoint is used.</param>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Save_AnnouncesAChangeForDocuments(bool batch)
    {
        var entries = Entries(VerbCreateOfType, "ThisNodeAndDescendants");

        AssertOk(batch
            ? await SaveBatchAsync((Page, DefaultBehaviourContentTypeKey, entries))
            : await SaveOneAsync(Page, DefaultBehaviourContentTypeKey, entries));

        await _events.Received(1).PublishAsync(
            new DocTypePermissionsChangedNotification(
                Page, Role, DefaultBehaviourContentTypeKey, DocTypePermissionFamily.Document),
            Arg.Any<CancellationToken>());
        Assert.Empty(_contentTypes.ReceivedCalls());
    }

    private Task<IActionResult> SaveOneAsync(Guid node, Guid type, IReadOnlyList<SavePermissionEntryItem> entries) =>
        _sut.Save(new SaveDocTypePermissionsRequestModel(node, Role, type, entries, "stamp"), CancellationToken.None);

    private Task<IActionResult> SaveBatchAsync(
        params (Guid Node, Guid Type, IReadOnlyList<SavePermissionEntryItem> Entries)[] rules) =>
        _sut.BatchSaveDocTypePermissions(
            new BatchSaveDocTypePermissionsRequestModel(
                [.. rules.Select(rule => new BatchSaveDocTypePermissionsNode(rule.Node, Role, rule.Type, rule.Entries, "stamp"))]),
            CancellationToken.None);

    private static IReadOnlyList<SavePermissionEntryItem> Entries(string verb, params string[] scopes) =>
        [.. scopes.Select(scope => new SavePermissionEntryItem(verb, "Deny", scope))];

    private static void AssertOk(IActionResult result) =>
        Assert.Equal(200, Assert.IsAssignableFrom<IStatusCodeActionResult>(result).StatusCode);
}
