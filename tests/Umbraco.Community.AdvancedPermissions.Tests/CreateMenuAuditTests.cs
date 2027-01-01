using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using NSubstitute;
using Umbraco.Cms.Core.Events;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Controllers;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Core.Services;
using Umbraco.Community.AdvancedPermissions.Services;
using Umbraco.Community.AdvancedPermissions.Services.StartNodes;
using static Umbraco.Community.AdvancedPermissions.Abstractions.Constants.AdvancedPermissionsConstants;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests what the audit of the Create menu says besides the document types: whether the subject may create there
/// at all, and where an answer came from. Over the real services and a small site.
/// </summary>
public sealed class CreateMenuAuditTests
{
    private const string Writers = ContentTypeRuleSite.Writers;
    private const string CreateBelowType = "Umb.Document.CreateBelowType";

    private readonly ContentTypeRuleSite _site = new();
    private readonly List<IContentType> _types = [];

    /// <summary>Makes one document type and one element type for the Library.</summary>
    public CreateMenuAuditTests()
    {
        _types.Add(ContentType("News item"));
        var element = ContentType("Quote");
        element.IsElement.Returns(true);
        element.AllowedInLibrary.Returns(true);
        _types.Add(element);
    }

    // ─── The service ──────────────────────────────────────────────────────────

    /// <summary>Exactly the given groups count, so All Users only when it is one of them.</summary>
    [Fact]
    public async Task ResolveForRoles_CountsExactlyTheGivenGroups()
    {
        _site.AddGeneralRule(VirtualRootNodeKey, PermissionState.Allow, VerbCreate);
        AddGeneralRule(_site.Newsroom, EveryoneRoleAlias, PermissionState.Deny);

        var both = await ResolveForRoles(_site.Newsroom, [_site.Newsroom], Writers, EveryoneRoleAlias);
        var alone = await ResolveForRoles(_site.Newsroom, [_site.Newsroom], Writers);
        var byRole = await _site.Service.ResolveForRoleAsync(Writers, _site.Newsroom, [_site.Newsroom]);

        Assert.Equal((false, EveryoneRoleAlias), (both!.IsAllowed, Assert.Single(both.Reasoning).ContributingRole));
        Assert.True(alone!.IsAllowed);
        Assert.True(byRole[VerbCreate].IsAllowed);
    }

    /// <summary>Creating can be limited to pages below one document type, so those rules count too.</summary>
    [Fact]
    public async Task ResolveForRoles_CountsARuleForTheTypeOfThePage()
    {
        _site.AddTypeRule(_site.Newsroom, PermissionState.Allow, CreateBelowType);

        var result = await ResolveForRoles(_site.NewsItems[0], _site.PathToNewsItem, Writers, EveryoneRoleAlias);

        Assert.True(result!.IsAllowed);
        Assert.Equal(_site.NewsItemType, Assert.Single(result.Reasoning).ContentTypeKey);
    }

    /// <summary>A service written for an earlier release doesn't know.</summary>
    [Fact]
    public async Task ResolveForRoles_IsNotKnownByDefault()
    {
        INodePermissionService older = new OlderService();

        Assert.Null(await older.ResolveForRolesAsync([Writers], _site.Newsroom, [_site.Newsroom], VerbCreate));
    }

    // ─── The audit ────────────────────────────────────────────────────────────

    /// <summary>For a user it is what Umbraco checks when that user creates a page.</summary>
    [Fact]
    public async Task Audit_ForAUser_SaysWhatTheUserMay()
    {
        _site.AddGeneralRule(_site.Newsroom, PermissionState.Allow, VerbCreate);

        var create = (await AuditUser(_site.Newsroom)).CreatePermission!;
        var expected = await _site.Service.ResolveAsync(_site.User.Key, _site.Newsroom, [_site.Newsroom], VerbCreate);

        Assert.True(create.IsAllowed);
        Assert.Equal(
            (expected.Verb, expected.IsAllowed, expected.IsExplicit),
            (create.Verb, create.IsAllowed, create.IsExplicit));
        Assert.Equal(
            expected.Reasoning.Select(line => (line.ContributingRole, line.SourceNodeKey)),
            create.Reasoning.Select(line => (line.ContributingRole, line.SourceNodeKey)));
    }

    /// <summary>For a user group All Users counts as well, as it does for the document types.</summary>
    [Fact]
    public async Task Audit_ForAGroup_CountsAllUsersToo()
    {
        _site.AddGeneralRule(VirtualRootNodeKey, PermissionState.Allow, VerbCreate);
        AddGeneralRule(_site.Newsroom, EveryoneRoleAlias, PermissionState.Deny);

        var create = (await AuditGroup(_site.Newsroom)).CreatePermission!;

        Assert.False(create.IsAllowed);
        Assert.Equal(EveryoneRoleAlias, Assert.Single(create.Reasoning).ContributingRole);
    }

    /// <summary>All Users can be audited itself, and then counts once.</summary>
    [Fact]
    public async Task Audit_ForAllUsers_CountsThemOnce()
    {
        AddGeneralRule(_site.Newsroom, EveryoneRoleAlias, PermissionState.Allow);

        var audit = Value(await Controller(_site.Service).AuditForNode(
            CancellationToken.None, _site.Newsroom, null, EveryoneRoleAlias));

        Assert.True(audit.CreatePermission!.IsAllowed);
        Assert.Single(audit.CreatePermission.Reasoning);
    }

    /// <summary>At the top level there is no page, and the default permissions count.</summary>
    /// <param name="forUser">Whether a user is audited instead of a group.</param>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Audit_AtTheTopLevel_ResolvesTheDefaultPermissions(bool forUser)
    {
        _site.AddGeneralRule(VirtualRootNodeKey, PermissionState.Allow, VerbCreate);

        var audit = forUser ? await AuditUser(VirtualRootNodeKey) : await AuditGroup(VirtualRootNodeKey);

        Assert.True(audit.CreatePermission!.IsAllowed);
        Assert.Equal(VirtualRootNodeKey, Assert.Single(audit.CreatePermission.Reasoning).SourceNodeKey);
    }

    /// <summary>Nothing is claimed about a page that is gone.</summary>
    [Fact]
    public async Task Audit_OfAPageThatIsGone_DoesNotSay()
    {
        _site.AddGeneralRule(VirtualRootNodeKey, PermissionState.Allow, VerbCreate);

        Assert.Null((await AuditGroup(Guid.NewGuid())).CreatePermission);
        Assert.Null((await AuditUser(Guid.NewGuid())).CreatePermission);
    }

    /// <summary>
    /// A site can replace the permission service by one that was written for an earlier release. Then it isn't
    /// known for a group, and the rest of the answer is exactly the one of before.
    /// </summary>
    [Fact]
    public async Task Audit_WithAnOlderPermissionService_LeavesItOut()
    {
        AddCreateRule(_site.Newsroom, _types[0].Key, PermissionState.Deny);

        var older = Json(await AuditGroup(_site.Newsroom, new OlderService()));
        var released = Json(Value(await ReleasedController().AuditForNode(CancellationToken.None, _site.Newsroom, null, Writers)));
        var current = Json(await AuditGroup(_site.Newsroom));

        Assert.True(JsonNode.DeepEquals(released, older));
        Assert.False(older.ContainsKey("createPermission"));
        Assert.True(current.Remove("createPermission"));
        Assert.True(JsonNode.DeepEquals(released, current));
    }

    /// <summary>A row names the default behaviour as its reason, and a rule for the type as nothing special.</summary>
    [Fact]
    public async Task Audit_Rows_NameTheDefaultBehaviour()
    {
        AddCreateRule(_site.Newsroom, DefaultBehaviourContentTypeKey, PermissionState.Deny);

        var byDefault = Assert.Single((await AuditGroup(_site.Newsroom)).Results);

        Assert.Equal(DefaultBehaviourContentTypeKey, Assert.Single(byDefault.Reasoning).ContentTypeKey);
        Assert.Null(byDefault.GaveWayReasoning);
    }

    /// <summary>A default behaviour that gave way to a rule for the type is reported.</summary>
    [Fact]
    public async Task Audit_Rows_ReportADefaultBehaviourThatGaveWay()
    {
        AddCreateRule(_site.Newsroom, DefaultBehaviourContentTypeKey, PermissionState.Deny);
        AddCreateRule(_site.Newsroom, _types[0].Key, PermissionState.Allow, EveryoneRoleAlias);

        var row = Assert.Single((await AuditGroup(_site.Newsroom)).Results);

        Assert.True(row.IsAllowed);
        Assert.Null(Assert.Single(row.Reasoning).ContentTypeKey);
        var gaveWay = Assert.Single(row.GaveWayReasoning!);
        Assert.Equal((Writers, (Guid?)DefaultBehaviourContentTypeKey), (gaveWay.ContributingRole, gaveWay.ContentTypeKey));
    }

    /// <summary>
    /// Saying whether creating is allowed costs one read of the rules per user group the first time, like opening
    /// the page in the Content Access Viewer, and nothing after that. Never more because of the number of types.
    /// </summary>
    [Fact]
    public async Task Audit_CostsTheSameForManyDocumentTypes()
    {
        var released = new ContentTypeRuleSite();
        for (var i = 0; i < 49; i++)
        {
            _types.Add(ContentType($"Type {i}"));
        }

        released.AddTypeRule(released.Newsroom, PermissionState.Allow, CreateBelowType);
        _site.AddTypeRule(_site.Newsroom, PermissionState.Allow, CreateBelowType);
        await ReleasedController(released).AuditForNode(CancellationToken.None, released.NewsItems[0], null, Writers);

        Assert.Equal(50, (await AuditGroup(_site.NewsItems[0])).Results.Count);

        Assert.Equal(
            (released.EntityCalls(), released.ContentTypeRuleReads()),
            (_site.EntityCalls(), _site.ContentTypeRuleReads()));
        Assert.Equal(2, _site.Rules.ReceivedCalls().Count());

        // The next page reads no rules at all.
        await AuditGroup(_site.Newsroom);
        Assert.Equal(released.ContentTypeRuleReads(), _site.ContentTypeRuleReads());
        Assert.Equal(2, _site.Rules.ReceivedCalls().Count());
    }

    /// <summary>The Library has no such thing, and its answer stays as it was.</summary>
    [Fact]
    public async Task ElementTypeAudit_DoesNotSay()
    {
        var audit = Value(await Controller(_site.Service).ElementTypeAudit(CancellationToken.None, null, Writers));

        Assert.Null(audit.CreatePermission);
        Assert.Equal(["nodeKey", "results", "startNodeAccess"], Json(audit).Select(property => property.Key));
    }

    private Task<EffectivePermission?> ResolveForRoles(Guid node, IReadOnlyList<Guid> path, params string[] roles) =>
        ((INodePermissionService)_site.Service).ResolveForRolesAsync(roles, node, path, VerbCreate);

    private async Task<DocTypeAuditForNodeResponseModel> AuditUser(Guid node) =>
        Value(await Controller(_site.Service).AuditForNode(CancellationToken.None, node, _site.User.Key));

    private async Task<DocTypeAuditForNodeResponseModel> AuditGroup(Guid node, IAdvancedPermissionService? service = null) =>
        Value(await Controller(service ?? _site.Service).AuditForNode(CancellationToken.None, node, null, Writers));

    private DocTypePermissionsController Controller(IAdvancedPermissionService service) =>
        new(
            DocTypeService(_site), _site.ContentTypeRules, ContentTypes(), _site.Entities, _site.Users,
            Substitute.For<IStartNodeAccessService>(), TestAuthorizers.AllowAll(), service, _site.Caches);

    /// <summary>The controller with the constructor of earlier releases.</summary>
    /// <param name="site">The site, or <see langword="null"/> for the one of the test.</param>
    /// <returns>The controller.</returns>
    private DocTypePermissionsController ReleasedController(ContentTypeRuleSite? site = null)
    {
        site ??= _site;
        return new DocTypePermissionsController(
            DocTypeService(site), site.ContentTypeRules, ContentTypes(), site.Entities, site.Users,
            Substitute.For<IStartNodeAccessService>(), TestAuthorizers.AllowAll());
    }

    private DocTypePermissionService DocTypeService(ContentTypeRuleSite site) =>
        new(
            site.ContentTypeRules, new DocTypePermissionResolver(), site.Users, ContentTypes(),
            new DocTypePermissionCache(site.Caches), Substitute.For<IEventAggregator>(),
            NullLogger<DocTypePermissionService>.Instance);

    private IContentTypeService ContentTypes()
    {
        var service = Substitute.For<IContentTypeService>();
        service.GetAll().Returns(_types);
        return service;
    }

    private void AddGeneralRule(Guid node, string group, PermissionState state) =>
        _site.GeneralRules.Add(new AdvancedPermissionEntry(
            Guid.NewGuid(), node, group, VerbCreate, state, PermissionScope.ThisNodeAndDescendants));

    private void AddCreateRule(Guid node, Guid type, PermissionState state, string group = Writers) =>
        _site.TypeRules.Add(new DocTypePermissionEntry(
            Guid.NewGuid(), node, type, group, VerbCreateOfType, state, PermissionScope.ThisNodeAndDescendants));

    private static DocTypeAuditForNodeResponseModel Value(IActionResult result) =>
        Assert.IsType<DocTypeAuditForNodeResponseModel>(Assert.IsType<OkObjectResult>(result).Value);

    private static JsonObject Json(DocTypeAuditForNodeResponseModel audit) =>
        JsonSerializer.SerializeToNode(audit, new JsonSerializerOptions(JsonSerializerDefaults.Web))!.AsObject();

    private static IContentType ContentType(string name)
    {
        var type = Substitute.For<IContentType>();
        type.Key.Returns(Guid.NewGuid());
        type.Alias.Returns(name);
        type.Name.Returns(name);
        return type;
    }

    /// <summary>
    /// A permission service as a site could write it for an earlier release: everything but the new method. Only
    /// what the audit of a user group could call is of interest, so nothing else does anything.
    /// </summary>
    private sealed class OlderService : IAdvancedPermissionService
    {
        /// <inheritdoc />
        public Task<EffectivePermission> ResolveAsync(
            Guid userKey, Guid nodeKey, IReadOnlyList<Guid> pathFromRoot, string verb, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        /// <inheritdoc />
        public Task<IReadOnlyDictionary<string, EffectivePermission>> ResolveAllAsync(
            Guid userKey, Guid nodeKey, IReadOnlyList<Guid> pathFromRoot, IEnumerable<string>? verbs = null, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        /// <inheritdoc />
        public Task<IReadOnlyList<AdvancedPermissionEntry>> GetEntriesAsync(
            Guid nodeKey, string roleAlias, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        /// <inheritdoc />
        public Task SaveEntriesAsync(
            Guid nodeKey,
            string roleAlias,
            IEnumerable<(string Verb, PermissionState State, PermissionScope Scope, bool IsPriorityOverride)> entries,
            CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        /// <inheritdoc />
        public Task SaveManyAsync(
            IReadOnlyList<(Guid NodeKey, string RoleAlias, IReadOnlyList<(string Verb, PermissionState State, PermissionScope Scope, bool IsPriorityOverride)> Entries, string? ExpectedStamp)> batch,
            CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        /// <inheritdoc />
        public Task<IReadOnlyList<AdvancedPermissionEntry>> GetEntriesByNodesAndRoleAsync(
            IEnumerable<Guid> nodeKeys, string roleAlias, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        /// <inheritdoc />
        public Task<IReadOnlyList<AdvancedPermissionEntry>> GetEntriesByNodeAsync(
            Guid nodeKey, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        /// <inheritdoc />
        public Task<IReadOnlyDictionary<string, EffectivePermission>> ResolveForRoleAsync(
            string roleAlias, Guid nodeKey, IReadOnlyList<Guid> pathFromRoot, IEnumerable<string>? verbs = null, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        /// <inheritdoc />
        public Task DeleteEntryAsync(
            Guid nodeKey, string roleAlias, string verb, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }
}
