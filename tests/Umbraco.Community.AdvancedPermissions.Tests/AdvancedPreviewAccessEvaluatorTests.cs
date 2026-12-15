using NSubstitute;
using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Models.PublishedContent;
using Umbraco.Cms.Core.Preview;
using Umbraco.Cms.Core.Security;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Abstractions.Models;
using Umbraco.Community.AdvancedPermissions.Preview;
using UmbracoConstants = Umbraco.Cms.Core.Constants;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests <see cref="AdvancedPreviewAccessEvaluator"/>, the package's implementation of Umbraco's
/// <see cref="IPreviewAccessEvaluator"/>.
/// </summary>
/// <remarks>
/// The website preview only shows a draft document or element to a previewing user who may browse it. Umbraco
/// decides that with its own group permissions, not through <c>IContentPermissionService</c> or
/// <c>IElementPermissionService</c>. Those native permissions are no longer the authority once this package is
/// installed, so an editor the package denies Read could still read the draft through preview. The package's
/// evaluator makes the same decision with the package's Read verdicts.
/// </remarks>
public sealed class AdvancedPreviewAccessEvaluatorTests
{
    private const int NodeId = 1050;
    private static readonly Guid NodeKey = Guid.Parse("10500000-0000-0000-0000-000000000000");
    private const int ElementId = 3001;
    private const int ElementFolderId = 3000;
    private static readonly Guid ElementKey = Guid.Parse("30010000-0000-0000-0000-000000000000");
    private static readonly Guid ElementFolderKey = Guid.Parse("30000000-0000-0000-0000-000000000000");

    private readonly IPreviewSessionService _previewSessionService = Substitute.For<IPreviewSessionService>();
    private readonly IBackOfficeSecurity _security = Substitute.For<IBackOfficeSecurity>();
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

        var accessor = Substitute.For<IBackOfficeSecurityAccessor>();
        accessor.BackOfficeSecurity.Returns(_security);

        _sut = new AdvancedPreviewAccessEvaluator(
            _previewSessionService,
            accessor,
            _entityService,
            new AppCaches(NoAppCache.Instance, new DictionaryAppCache(), new IsolatedCaches(_ => NoAppCache.Instance)),
            _permissionService,
            _elementPermissionService);
    }

    /// <summary>The package's evaluator is the one Umbraco asks: it implements Umbraco's interface.</summary>
    [Fact]
    public void ImplementsUmbracosPreviewAccessEvaluator() =>
        Assert.IsAssignableFrom<IPreviewAccessEvaluator>(_sut);

    // ─── Documents ────────────────────────────────────────────────────────────

    /// <summary>
    /// Outside a preview session the draft was asked for by server-side code, not by a previewing user, so it is
    /// allowed — exactly as in Umbraco's own evaluator.
    /// </summary>
    [Fact]
    public void CanPreviewDocument_NoPreviewSession_IsTrue()
    {
        _previewSessionService.IsActive().Returns(false);

        Assert.True(_sut.CanPreviewDocument(Content("-1,1050")));
    }

    /// <summary>A preview session whose user cannot be resolved sees no drafts, as in Umbraco's own evaluator.</summary>
    [Fact]
    public void CanPreviewDocument_SessionWithoutUser_IsFalse()
    {
        _previewSessionService.IsActive().Returns(true);
        _security.CurrentUser.Returns((IUser?)null);

        Assert.False(_sut.CanPreviewDocument(Content("-1,1050")));
    }

    /// <summary>
    /// The preview session rides on the backoffice cookie, which disabling or locking out a user does not end:
    /// such a user sees no drafts, as in Umbraco's own evaluator.
    /// </summary>
    /// <param name="isApproved">Whether the user is approved.</param>
    /// <param name="isLockedOut">Whether the user is locked out.</param>
    [Theory]
    [InlineData(false, false)]
    [InlineData(true, true)]
    public void CanPreviewDocument_DisabledOrLockedOutUser_IsFalse(bool isApproved, bool isLockedOut)
    {
        var user = SignInPreviewUser();
        user.IsApproved.Returns(isApproved);
        user.IsLockedOut.Returns(isLockedOut);
        AdvancedPermissionsRead(isAllowed: true);

        Assert.False(_sut.CanPreviewDocument(Content("-1,1050")));
    }

    /// <summary>A preview user without access to the Content section sees no drafts.</summary>
    [Fact]
    public void CanPreviewDocument_NoContentSection_IsFalse()
    {
        SignInPreviewUser(contentSection: false);
        AdvancedPermissionsRead(isAllowed: true);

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

    /// <summary>Outside a preview session an element draft is allowed, as in Umbraco's own evaluator.</summary>
    [Fact]
    public void CanPreviewElement_NoPreviewSession_IsTrue()
    {
        _previewSessionService.IsActive().Returns(false);

        Assert.True(_sut.CanPreviewElement(Element(ElementKey)));
    }

    /// <summary>A preview session whose user cannot be resolved sees no element drafts.</summary>
    [Fact]
    public void CanPreviewElement_SessionWithoutUser_IsFalse()
    {
        _previewSessionService.IsActive().Returns(true);
        _security.CurrentUser.Returns((IUser?)null);

        Assert.False(_sut.CanPreviewElement(Element(ElementKey)));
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

    // ─── Helpers ──────────────────────────────────────────────────────────────

    /// <summary>
    /// Starts a preview session for an approved, unlocked user with one group.
    /// </summary>
    /// <param name="contentSection">Whether the user has access to the Content section.</param>
    /// <param name="startContentId">The group's content start node; <c>-1</c> is the content root.</param>
    /// <param name="librarySection">Whether the user has access to the Library section.</param>
    /// <param name="startElementId">The group's Library start node; <c>-1</c> is the Library root.</param>
    /// <returns>The preview user, for a test to adjust.</returns>
    private IUser SignInPreviewUser(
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
        user.IsApproved.Returns(true);
        user.IsLockedOut.Returns(false);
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

        _previewSessionService.IsActive().Returns(true);
        _security.CurrentUser.Returns(user);
        return user;
    }

    /// <summary>Makes Advanced Permissions allow or deny Read on the document.</summary>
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
