using System.Security.Claims;
using Microsoft.Extensions.DependencyInjection;
using NSubstitute;
using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Models.PublishedContent;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Core.Constants;
using Umbraco.Community.AdvancedPermissions.Core.Interfaces;
using Umbraco.Community.AdvancedPermissions.Core.Models;
using Umbraco.Community.AdvancedPermissions.Preview;
using UmbracoConstants = Umbraco.Cms.Core.Constants;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests <see cref="AdvancedPreviewAccessEvaluator"/> and the way <see cref="PreviewAccessHook"/> plugs it into
/// Umbraco.
/// </summary>
/// <remarks>
/// <para>
/// Since Umbraco 18.3.0 the website preview only shows a draft document or element to a previewing user who may
/// browse it. Umbraco decides that with its own group permissions, not through <c>IContentPermissionService</c>
/// or <c>IElementPermissionService</c>. Those native permissions are no longer the authority once this package
/// is installed, so an editor the package denies Read could still read the draft through preview. The
/// package's evaluator makes the same decision with the package's Read verdicts.
/// </para>
/// <para>
/// The hook (<c>IPreviewAccessEvaluator</c>) does not exist before Umbraco 18.3.0, and the package still
/// supports 18.0.0, so it is wired up at runtime when present. These tests run against 18.0.0, so the wiring is
/// tested with a stand-in interface of the same shape.
/// </para>
/// </remarks>
public sealed class AdvancedPreviewAccessEvaluatorTests
{
    private const int NodeId = 1050;
    private static readonly Guid NodeKey = Guid.Parse("10500000-0000-0000-0000-000000000000");
    private const int ElementId = 3001;
    private const int ElementFolderId = 3000;
    private static readonly Guid ElementKey = Guid.Parse("30010000-0000-0000-0000-000000000000");
    private static readonly Guid ElementFolderKey = Guid.Parse("30000000-0000-0000-0000-000000000000");

    private readonly IPreviewService _previewService = Substitute.For<IPreviewService>();
    private readonly IUserService _userService = Substitute.For<IUserService>();
    private readonly IEntityService _entityService = Substitute.For<IEntityService>();
    private readonly IAdvancedPermissionService _permissionService = Substitute.For<IAdvancedPermissionService>();
    private readonly IElementNodePermissionService _elementPermissionService = Substitute.For<IElementNodePermissionService>();
    private readonly AdvancedPreviewAccessEvaluator _sut;

    /// <summary>Initializes a new instance of the <see cref="AdvancedPreviewAccessEvaluatorTests"/> class.</summary>
    public AdvancedPreviewAccessEvaluatorTests()
    {
        var entity = Substitute.For<IEntitySlim>();
        entity.Id.Returns(NodeId);
        entity.Key.Returns(NodeKey);
        _entityService.GetAll(UmbracoObjectTypes.Document, Arg.Any<int[]>()).Returns([entity]);

        var folder = Substitute.For<IEntitySlim>();
        folder.Id.Returns(ElementFolderId);
        folder.Key.Returns(ElementFolderKey);
        var element = Substitute.For<IEntitySlim>();
        element.Id.Returns(ElementId);
        element.Key.Returns(ElementKey);
        _entityService.GetAll(Arg.Any<IEnumerable<UmbracoObjectTypes>>(), Arg.Any<int[]>()).Returns([folder, element]);
        _entityService
            .GetAllPaths(UmbracoObjectTypes.Element, Arg.Any<Guid[]>())
            .Returns(call => ((Guid[])call[1]).Contains(ElementKey)
                ? [new TreeEntityPath { Id = ElementId, Key = ElementKey, Path = "-1,3000,3001" }]
                : []);

        _sut = new AdvancedPreviewAccessEvaluator(
            _previewService,
            _userService,
            _entityService,
            new AppCaches(NoAppCache.Instance, new DictionaryAppCache(), new IsolatedCaches(_ => NoAppCache.Instance)),
            _permissionService,
            _elementPermissionService);
    }

    /// <summary>
    /// Without a verified preview session the draft was asked for by server-side code, not by a previewing user,
    /// so it is allowed — exactly as in Umbraco's own evaluator.
    /// </summary>
    [Fact]
    public void CanPreviewDocument_NoPreviewUser_IsTrue()
    {
        _previewService.TryGetPreviewClaimsIdentityAsync().Returns(Attempt<ClaimsIdentity>.Fail());

        Assert.True(_sut.CanPreviewDocument(Content("-1,1050")));
    }

    /// <summary>A preview user without access to the Content section sees no drafts.</summary>
    [Fact]
    public void CanPreviewDocument_NoContentSection_IsFalse()
    {
        SignInPreviewUser(contentSection: false);

        Assert.False(_sut.CanPreviewDocument(Content("-1,1050")));
    }

    /// <summary>A draft outside the preview user's start nodes is not shown.</summary>
    [Fact]
    public void CanPreviewDocument_OutsideStartNode_IsFalse()
    {
        SignInPreviewUser(startContentId: 2000);
        AdvancedPermissionsRead(isAllowed: true);

        Assert.False(_sut.CanPreviewDocument(Content("-1,1050")));
    }

    /// <summary>
    /// The heart of the fix: when Advanced Permissions denies Read, the draft is not shown, whatever Umbraco's
    /// own group permissions say.
    /// </summary>
    [Fact]
    public void CanPreviewDocument_ReadDeniedByAdvancedPermissions_IsFalse()
    {
        SignInPreviewUser();
        AdvancedPermissionsRead(isAllowed: false);

        Assert.False(_sut.CanPreviewDocument(Content("-1,1050")));
    }

    /// <summary>When Advanced Permissions allows Read, the draft is shown.</summary>
    [Fact]
    public void CanPreviewDocument_ReadAllowedByAdvancedPermissions_IsTrue()
    {
        SignInPreviewUser();
        AdvancedPermissionsRead(isAllowed: true);

        Assert.True(_sut.CanPreviewDocument(Content("-1,1050")));
    }

    /// <summary>A document without a path cannot be placed in the tree, so it is not shown.</summary>
    [Fact]
    public void CanPreviewDocument_NoPath_IsFalse()
    {
        SignInPreviewUser();
        AdvancedPermissionsRead(isAllowed: true);

        Assert.False(_sut.CanPreviewDocument(Content(string.Empty)));
    }

    // ─── Library elements ─────────────────────────────────────────────────────

    /// <summary>Without a verified preview session an element draft is allowed, as in Umbraco's own evaluator.</summary>
    [Fact]
    public void CanPreviewElement_NoPreviewUser_IsTrue()
    {
        _previewService.TryGetPreviewClaimsIdentityAsync().Returns(Attempt<ClaimsIdentity>.Fail());

        Assert.True(_sut.CanPreviewElement(Element(ElementKey)));
    }

    /// <summary>A preview user without access to the Library section sees no element drafts.</summary>
    [Fact]
    public void CanPreviewElement_NoLibrarySection_IsFalse()
    {
        SignInPreviewUser(librarySection: false);
        AdvancedPermissionsElementRead(isAllowed: true);

        Assert.False(_sut.CanPreviewElement(Element(ElementKey)));
    }

    /// <summary>An element draft outside the preview user's Library start nodes is not shown.</summary>
    [Fact]
    public void CanPreviewElement_OutsideLibraryStartNode_IsFalse()
    {
        SignInPreviewUser(startElementId: 4000);
        AdvancedPermissionsElementRead(isAllowed: true);

        Assert.False(_sut.CanPreviewElement(Element(ElementKey)));
    }

    /// <summary>
    /// When Advanced Permissions denies Read on the element, its draft is not shown, whatever Umbraco's own
    /// group permissions say.
    /// </summary>
    [Fact]
    public void CanPreviewElement_ReadDeniedByAdvancedPermissions_IsFalse()
    {
        SignInPreviewUser();
        AdvancedPermissionsElementRead(isAllowed: false);

        Assert.False(_sut.CanPreviewElement(Element(ElementKey)));
    }

    /// <summary>When Advanced Permissions allows Read on the element, its draft is shown.</summary>
    [Fact]
    public void CanPreviewElement_ReadAllowedByAdvancedPermissions_IsTrue()
    {
        SignInPreviewUser();
        AdvancedPermissionsElementRead(isAllowed: true);

        Assert.True(_sut.CanPreviewElement(Element(ElementKey)));
    }

    /// <summary>An element that cannot be placed in the Library tree is not shown.</summary>
    [Fact]
    public void CanPreviewElement_NotInTheLibraryTree_IsFalse()
    {
        SignInPreviewUser();
        AdvancedPermissionsElementRead(isAllowed: true);

        Assert.False(_sut.CanPreviewElement(Element(Guid.NewGuid())));
    }

    // ─── Wiring into Umbraco ──────────────────────────────────────────────────

    /// <summary>
    /// On Umbraco versions without the hook nothing is registered, so the package still runs on 17.4.0.
    /// </summary>
    [Fact]
    public void Register_WithoutTheHook_RegistersNothing()
    {
        var services = new ServiceCollection();

        var registered = PreviewAccessHook.Register(services, hookInterface: null);

        Assert.False(registered);
        Assert.Empty(services);
    }

    /// <summary>
    /// When Umbraco has the hook, the package's evaluator replaces Umbraco's own registration — not adds a
    /// second one next to it, which Umbraco would ignore.
    /// </summary>
    [Fact]
    public void Register_WithTheHook_ReplacesUmbracosEvaluator()
    {
        var services = new ServiceCollection();
        services.AddSingleton<IStandInPreviewAccessEvaluator, NativeStandIn>();

        var registered = PreviewAccessHook.Register(services, typeof(IStandInPreviewAccessEvaluator));

        Assert.True(registered);
        var descriptor = Assert.Single(services, d => d.ServiceType == typeof(IStandInPreviewAccessEvaluator));
        Assert.Null(descriptor.ImplementationType);
        Assert.NotNull(descriptor.ImplementationFactory);
    }

    /// <summary>
    /// The registered hook answers with the package's evaluator: a user the package denies Read gets
    /// <see langword="false"/> from the hook Umbraco calls.
    /// </summary>
    [Fact]
    public void Register_WithTheHook_ForwardsToThePackagesEvaluator()
    {
        SignInPreviewUser();
        AdvancedPermissionsRead(isAllowed: false);
        var services = new ServiceCollection();
        services.AddSingleton(_sut);
        services.AddSingleton<IStandInPreviewAccessEvaluator, NativeStandIn>();
        PreviewAccessHook.Register(services, typeof(IStandInPreviewAccessEvaluator));

        using var provider = services.BuildServiceProvider();
        var hook = provider.GetRequiredService<IStandInPreviewAccessEvaluator>();

        Assert.False(hook.CanPreviewDocument(Content("-1,1050")));
    }

    /// <summary>
    /// The hook's element method is forwarded too: Umbraco 18.3+ calls it for Library drafts, and an
    /// unanswered method would fail every element preview.
    /// </summary>
    [Fact]
    public void Register_WithTheHook_ForwardsElementsToThePackagesEvaluator()
    {
        SignInPreviewUser();
        AdvancedPermissionsElementRead(isAllowed: false);
        var services = new ServiceCollection();
        services.AddSingleton(_sut);
        services.AddSingleton<IStandInPreviewAccessEvaluator, NativeStandIn>();
        PreviewAccessHook.Register(services, typeof(IStandInPreviewAccessEvaluator));

        using var provider = services.BuildServiceProvider();
        var hook = provider.GetRequiredService<IStandInPreviewAccessEvaluator>();

        Assert.False(hook.CanPreviewElement(Element(ElementKey)));
    }

    /// <summary>
    /// A stand-in with the exact shape of Umbraco's <c>IPreviewAccessEvaluator</c>, which these tests cannot
    /// reference because they run against Umbraco 18.0.0.
    /// </summary>
    public interface IStandInPreviewAccessEvaluator
    {
        /// <summary>Whether the current preview user may see the document draft.</summary>
        /// <param name="content">The draft.</param>
        /// <returns><see langword="true"/> when the draft may be shown.</returns>
        bool CanPreviewDocument(IPublishedContent content);

        /// <summary>Whether the current preview user may see the element draft.</summary>
        /// <param name="element">The draft.</param>
        /// <returns><see langword="true"/> when the draft may be shown.</returns>
        bool CanPreviewElement(IPublishedElement element);
    }

    /// <summary>Plays Umbraco's own evaluator, which allows everything here.</summary>
    private sealed class NativeStandIn : IStandInPreviewAccessEvaluator
    {
        /// <inheritdoc />
        public bool CanPreviewDocument(IPublishedContent content) => true;

        /// <inheritdoc />
        public bool CanPreviewElement(IPublishedElement element) => true;
    }

    // ─── Helpers ──────────────────────────────────────────────────────────────

    /// <summary>
    /// Starts a verified preview session for a user with one group.
    /// </summary>
    /// <param name="contentSection">Whether the user has access to the Content section.</param>
    /// <param name="startContentId">The group's content start node; <c>-1</c> is the content root.</param>
    /// <param name="librarySection">Whether the user has access to the Library section.</param>
    /// <param name="startElementId">The group's Library start node; <c>-1</c> is the Library root.</param>
    private void SignInPreviewUser(
        bool contentSection = true,
        int startContentId = UmbracoConstants.System.Root,
        bool librarySection = true,
        int startElementId = UmbracoConstants.System.Root)
    {
        var userKey = Guid.NewGuid();
        var group = Substitute.For<IReadOnlyUserGroup>();
        group.StartContentId.Returns(startContentId);
        group.StartElementId.Returns(startElementId);
        var user = Substitute.For<IUser>();
        user.Key.Returns(userKey);
        user.Id.Returns(Math.Abs(userKey.GetHashCode()));
        user.Groups.Returns([group]);
        user.StartContentIds.Returns([]);
        user.StartElementIds.Returns([]);
        var sections = new List<string>();
        if (contentSection)
        {
            sections.Add(UmbracoConstants.Applications.Content);
        }

        if (librarySection)
        {
            sections.Add(UmbracoConstants.Applications.Library);
        }

        user.AllowedSections.Returns(sections);
        _userService.GetAsync(userKey).Returns(user);

        var identity = new ClaimsIdentity([new Claim(UmbracoConstants.Security.OpenIdDictSubClaimType, userKey.ToString())]);
        _previewService.TryGetPreviewClaimsIdentityAsync().Returns(Attempt<ClaimsIdentity>.Succeed(identity));
    }

    /// <summary>Makes Advanced Permissions allow or deny Read on the node.</summary>
    /// <param name="isAllowed">Whether Read is allowed.</param>
    private void AdvancedPermissionsRead(bool isAllowed) =>
        _permissionService
            .ResolveAllAsync(Arg.Any<Guid>(), NodeKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>
            {
                [AdvancedPermissionsConstants.VerbRead] = new(AdvancedPermissionsConstants.VerbRead, isAllowed, IsExplicit: true, Reasoning: []),
            });

    /// <summary>Makes Advanced Permissions allow or deny Read on the Library element.</summary>
    /// <param name="isAllowed">Whether Read is allowed.</param>
    private void AdvancedPermissionsElementRead(bool isAllowed) =>
        _elementPermissionService
            .ResolveAllAsync(Arg.Any<Guid>(), ElementKey, Arg.Any<IReadOnlyList<Guid>>(), Arg.Any<IEnumerable<string>?>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<string, EffectivePermission>
            {
                [AdvancedPermissionsConstants.VerbElementRead] = new(AdvancedPermissionsConstants.VerbElementRead, isAllowed, IsExplicit: true, Reasoning: []),
            });

    /// <summary>Creates an element draft with the given key.</summary>
    /// <param name="key">The element key.</param>
    /// <returns>The published element substitute.</returns>
    private static IPublishedElement Element(Guid key)
    {
        var element = Substitute.For<IPublishedElement>();
        element.Key.Returns(key);
        return element;
    }

    /// <summary>Creates a draft at the given path.</summary>
    /// <param name="path">The materialised path.</param>
    /// <returns>The published content substitute.</returns>
    private static IPublishedContent Content(string path)
    {
        var content = Substitute.For<IPublishedContent>();
        content.Key.Returns(NodeKey);
        content.Id.Returns(NodeId);
        content.Path.Returns(path);
        return content;
    }
}
