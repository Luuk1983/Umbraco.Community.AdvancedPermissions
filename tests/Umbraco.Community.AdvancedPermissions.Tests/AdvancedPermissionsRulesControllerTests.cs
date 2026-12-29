using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using NSubstitute;
using Umbraco.Cms.Core.Events;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Abstractions.Concurrency;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Controllers;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Data.Context;
using Umbraco.Community.AdvancedPermissions.Data.Repositories;
using Umbraco.Community.AdvancedPermissions.Security;
using Umbraco.Community.AdvancedPermissions.Services;
using static Umbraco.Community.AdvancedPermissions.Abstractions.Constants.AdvancedPermissionsConstants;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests saving rules over HTTP: what is refused, what reaches the store and what the answers look like.
/// </summary>
public sealed class AdvancedPermissionsRulesControllerTests
{
    private const string Role = "editors";

    private static readonly Guid Node = Guid.NewGuid();
    private static readonly Guid DocumentType = Guid.NewGuid();
    private static readonly Guid ElementType = Guid.NewGuid();

    private readonly IPermissionRuleRepository _repository = Substitute.For<IPermissionRuleRepository>();
    private readonly IPermissionManagementAuthorizer _authorizer = TestAuthorizers.AllowAll();
    private readonly List<PermissionRuleChange> _saved = [];
    private readonly AdvancedPermissionsRulesController _sut;

    /// <summary>Makes the controller with one document type and one element type.</summary>
    public AdvancedPermissionsRulesControllerTests()
    {
        var site = new ContentTypeRuleSite();
        var contentTypes = Substitute.For<IContentTypeService>();
        var documentType = ContentType(DocumentType, isElement: false);
        var elementType = ContentType(ElementType, isElement: true);
        contentTypes.Get(Arg.Any<Guid>()).Returns((IContentType?)null);
        contentTypes.Get(DocumentType).Returns(documentType);
        contentTypes.Get(ElementType).Returns(elementType);
        _repository
            .SaveManyAsync(Arg.Do<IReadOnlyList<PermissionRuleChange>>(_saved.AddRange), Arg.Any<CancellationToken>())
            .Returns(Task.CompletedTask);
        _sut = new AdvancedPermissionsRulesController(
            new PermissionRuleService(
                site.Service,
                new AdvancedPermissionRepository(Substitute.For<IDbContextFactory<AdvancedPermissionsDbContext>>()),
                _repository,
                new AdvancedPermissionCache(site.Caches),
                new DocTypePermissionCache(site.Caches),
                Substitute.For<IEventAggregator>(),
                NullLogger<PermissionRuleService>.Instance),
            contentTypes,
            _authorizer,
            Substitute.For<IDocTypePermissionRepository>(),
            Substitute.For<IEntityService>());
    }

    /// <summary>Both kinds in one call, each with its stamp, and the new stamps in the answer.</summary>
    [Fact]
    public async Task Save_StoresBothKindsAndAnswersWithTheNewStamps()
    {
        var result = await Save(
            new SaveRulesNode(Node, Role, null, [Item(VerbUpdate, "Allow", "ThisNodeAndDescendants")], "stamp-1"),
            new SaveRulesNode(Node, Role, DocumentType, [Item(VerbDelete, "Deny", "DescendantsOnly", true)], "stamp-2"));

        var stamps = Assert.IsAssignableFrom<IReadOnlyList<SavedRuleStamp>>(Assert.IsType<OkObjectResult>(result).Value);
        Assert.Equal([(null, "stamp-1"), (DocumentType, "stamp-2")], _saved.Select(change => (change.ContentTypeKey, change.ExpectedStamp)));
        Assert.Equal((VerbDelete, PermissionState.Deny, PermissionScope.DescendantsOnly, true), Assert.Single(_saved[1].Entries));
        Assert.Equal([null, DocumentType], stamps.Select(stamp => stamp.ContentTypeKey));
        Assert.Equal(PermissionStamp.ComputeFromNames([(VerbDelete, "Deny", "DescendantsOnly", true)]), stamps[1].Stamp);
    }

    /// <summary>On the whole site a rule for a type is stored like the other defaults.</summary>
    [Fact]
    public async Task Save_RuleForATypeOnTheWholeSite()
    {
        var result = await Save(new SaveRulesNode(
            VirtualRootNodeKey, Role, DocumentType, [Item(VerbDelete, "Deny", "ThisNodeAndDescendants")]));

        Assert.IsType<OkObjectResult>(result);
        Assert.Single(_saved);
    }

    /// <summary>Overwriting on purpose doesn't compare anything.</summary>
    [Fact]
    public async Task Save_Forced_SkipsTheStamps()
    {
        await _sut.SaveRules(
            new SaveRulesRequestModel([new SaveRulesNode(Node, Role, DocumentType, [], "stamp")], Force: true), CancellationToken.None);

        Assert.Null(Assert.Single(_saved).ExpectedStamp);
    }

    /// <summary>A rule for a type that can't exist, or can't do what it says, is refused and nothing is written.</summary>
    /// <param name="verb">The permission.</param>
    /// <param name="scope">The scope.</param>
    /// <param name="onTheWholeSite">Whether the rule is a default.</param>
    [Theory]
    [InlineData(VerbSort, "DescendantsOnly", false)]
    [InlineData(VerbManagePermissions, "DescendantsOnly", false)]
    [InlineData(VerbCreateOfType, "DescendantsOnly", false)]
    [InlineData("Umb.Document.UpdateOfType", "DescendantsOnly", false)]
    [InlineData("Another.Package.Verb", "DescendantsOnly", false)]
    [InlineData(VerbUpdate, "ThisNodeOnly", false)]
    [InlineData(VerbUpdate, "ThisNodeAndDescendants", false)]
    [InlineData(VerbUpdate, "DescendantsOnly", true)]
    [InlineData(VerbUpdate, "ThisNodeOnly", true)]
    [InlineData(VerbUpdate, "Everywhere", false)]
    public async Task Save_InvalidEntryForAType_Is400(string verb, string scope, bool onTheWholeSite) =>
        await AssertRefused(new SaveRulesNode(onTheWholeSite ? VirtualRootNodeKey : Node, Role, DocumentType, [Item(verb, "Allow", scope)]));

    /// <summary>The general rule accepts what it accepts in the existing save.</summary>
    /// <param name="verb">The permission.</param>
    [Theory]
    [InlineData("Another.Package.Verb")]
    [InlineData("Umb.Document.UpdateOfType")]
    public async Task Save_InvalidVerbInAGeneralRule_Is400(string verb) =>
        await AssertRefused(new SaveRulesNode(Node, Role, null, [Item(verb, "Allow", "ThisNodeOnly")]));

    /// <summary>Element types live in the Library, and an unknown type is a mistake.</summary>
    [Fact]
    public async Task Save_ElementTypeOrUnknownType_Is400()
    {
        await AssertRefused(new SaveRulesNode(Node, Role, ElementType, [Item(VerbUpdate, "Allow", "DescendantsOnly")]));
        await AssertRefused(new SaveRulesNode(Node, Role, Guid.NewGuid(), [Item(VerbUpdate, "Allow", "DescendantsOnly")]));
    }

    /// <summary>
    /// Removing the rule of a type that was deleted in the meantime is no mistake. Refusing it would hold up
    /// everything else in the same save.
    /// </summary>
    [Fact]
    public async Task Save_RemovingARuleOfADeletedType_IsAccepted() =>
        Assert.IsType<OkObjectResult>(await Save(new SaveRulesNode(Node, Role, Guid.NewGuid(), [])));

    /// <summary>The same rule twice, or the same permission twice in one rule.</summary>
    [Fact]
    public async Task Save_Duplicates_Are400()
    {
        await AssertRefused(
            new SaveRulesNode(Node, Role, DocumentType, []),
            new SaveRulesNode(Node, Role, DocumentType, []));
        await AssertRefused(
            new SaveRulesNode(Node, Role, null, []),
            new SaveRulesNode(Node, Role, null, []));
        await AssertRefused(new SaveRulesNode(
            Node, Role, DocumentType, [Item(VerbUpdate, "Allow", "DescendantsOnly"), Item(VerbUpdate, "Deny", "DescendantsOnly")]));
    }

    /// <summary>One rule the user may not change refuses all of them.</summary>
    /// <param name="groupIsAllowed">Whether the user may change the group, and not the page.</param>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Save_WithoutTheRightToChangeOneOfThem_Is403(bool groupIsAllowed)
    {
        var other = Guid.NewGuid();
        _authorizer.CanManageRole("others").Returns(groupIsAllowed);
        _authorizer.CanManageNode(other).Returns(!groupIsAllowed);

        var result = await Save(
            new SaveRulesNode(Node, Role, null, []),
            new SaveRulesNode(other, "others", DocumentType, []));

        Assert.Equal(StatusCodes.Status403Forbidden, Assert.IsType<ObjectResult>(result).StatusCode);
        Assert.Empty(_saved);
    }

    /// <summary>
    /// A conflict comes back in the shape the client reads: ProblemDetails, with per rule what is stored now.
    /// </summary>
    [Fact]
    public async Task Save_Conflict_Is409WithTheDocumentType()
    {
        var current = new AdvancedPermissionEntry(Guid.NewGuid(), Node, Role, VerbUpdate, PermissionState.Deny, PermissionScope.DescendantsOnly);
        _repository
            .SaveManyAsync(Arg.Any<IReadOnlyList<PermissionRuleChange>>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromException(new PermissionRuleConcurrencyException(
                [new PermissionRuleConflict(Node, Role, DocumentType, [current], "now")])));

        var result = await Save(new SaveRulesNode(Node, Role, DocumentType, [], "before"));

        var body = JsonSerializer.SerializeToElement(
            Assert.IsType<ConflictObjectResult>(result).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        Assert.Equal("Conflict", body.GetProperty("type").GetString());
        Assert.Equal(409, body.GetProperty("status").GetInt32());
        var conflict = Assert.Single(body.GetProperty("conflicts").EnumerateArray());
        Assert.Equal(DocumentType, conflict.GetProperty("contentTypeKey").GetGuid());
        Assert.Equal("now", conflict.GetProperty("currentStamp").GetString());
        Assert.Equal(VerbUpdate, Assert.Single(conflict.GetProperty("currentEntries").EnumerateArray()).GetProperty("verb").GetString());
    }

    private async Task AssertRefused(params SaveRulesNode[] nodes)
    {
        Assert.IsType<BadRequestObjectResult>(await Save(nodes));
        Assert.Empty(_repository.ReceivedCalls());
    }

    private Task<IActionResult> Save(params SaveRulesNode[] nodes) =>
        _sut.SaveRules(new SaveRulesRequestModel(nodes), CancellationToken.None);

    private static SavePermissionEntryItem Item(string verb, string state, string scope, bool flagged = false) => new(verb, state, scope, flagged);

    private static IContentType ContentType(Guid key, bool isElement)
    {
        var type = Substitute.For<IContentType>();
        type.Key.Returns(key);
        type.IsElement.Returns(isElement);
        return type;
    }
}
