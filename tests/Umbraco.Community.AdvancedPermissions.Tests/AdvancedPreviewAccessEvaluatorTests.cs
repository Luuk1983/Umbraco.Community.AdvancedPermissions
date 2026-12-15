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
/// Since Umbraco 17.7.2 the website preview only shows a draft to a previewing user who may browse it. Umbraco
/// decides that with its own group permissions, not through <c>IContentPermissionService</c>. Those native
/// permissions are no longer the authority once this package is installed, so an editor the package denies
/// Read could still read the draft through preview. The package's evaluator makes the same decision with the
/// package's Read verdict.
/// </para>
/// <para>
/// The hook (<c>IPreviewAccessEvaluator</c>) does not exist before Umbraco 17.7.2, and the package still
/// supports 17.4.0, so it is wired up at runtime when present. These tests run against 17.4.0, so the wiring is
/// tested with a stand-in interface of the same shape.
/// </para>
/// </remarks>
public sealed class AdvancedPreviewAccessEvaluatorTests
{
    private const int NodeId = 1050;
    private static readonly Guid NodeKey = Guid.Parse("10500000-0000-0000-0000-000000000000");

    private readonly IPreviewService _previewService = Substitute.For<IPreviewService>();
    private readonly IUserService _userService = Substitute.For<IUserService>();
    private readonly IEntityService _entityService = Substitute.For<IEntityService>();
    private readonly IAdvancedPermissionService _permissionService = Substitute.For<IAdvancedPermissionService>();
    private readonly AdvancedPreviewAccessEvaluator _sut;

    /// <summary>Initializes a new instance of the <see cref="AdvancedPreviewAccessEvaluatorTests"/> class.</summary>
    public AdvancedPreviewAccessEvaluatorTests()
    {
        var entity = Substitute.For<IEntitySlim>();
        entity.Id.Returns(NodeId);
        entity.Key.Returns(NodeKey);
        _entityService.GetAll(UmbracoObjectTypes.Document, Arg.Any<int[]>()).Returns([entity]);

        _sut = new AdvancedPreviewAccessEvaluator(
            _previewService,
            _userService,
            _entityService,
            new AppCaches(NoAppCache.Instance, new DictionaryAppCache(), new IsolatedCaches(_ => NoAppCache.Instance)),
            _permissionService);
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
    /// A stand-in with the exact shape of Umbraco's <c>IPreviewAccessEvaluator</c>, which these tests cannot
    /// reference because they run against Umbraco 17.4.0.
    /// </summary>
    public interface IStandInPreviewAccessEvaluator
    {
        /// <summary>Whether the current preview user may see the draft.</summary>
        /// <param name="content">The draft.</param>
        /// <returns><see langword="true"/> when the draft may be shown.</returns>
        bool CanPreviewDocument(IPublishedContent content);
    }

    /// <summary>Plays Umbraco's own evaluator, which allows everything here.</summary>
    private sealed class NativeStandIn : IStandInPreviewAccessEvaluator
    {
        /// <inheritdoc />
        public bool CanPreviewDocument(IPublishedContent content) => true;
    }

    // ─── Helpers ──────────────────────────────────────────────────────────────

    /// <summary>
    /// Starts a verified preview session for a user with one group.
    /// </summary>
    /// <param name="contentSection">Whether the user has access to the Content section.</param>
    /// <param name="startContentId">The group's content start node; <c>-1</c> is the content root.</param>
    private void SignInPreviewUser(bool contentSection = true, int startContentId = UmbracoConstants.System.Root)
    {
        var userKey = Guid.NewGuid();
        var group = Substitute.For<IReadOnlyUserGroup>();
        group.StartContentId.Returns(startContentId);
        var user = Substitute.For<IUser>();
        user.Key.Returns(userKey);
        user.Groups.Returns([group]);
        user.StartContentIds.Returns([]);
        user.AllowedSections.Returns(contentSection ? [UmbracoConstants.Applications.Content] : []);
        _userService.GetAsync(userKey).Returns(user);

        var identity = new ClaimsIdentity([new Claim(UmbracoConstants.Security.OpenIdDictSubClaimType, userKey.ToString())]);
        _previewService.TryGetPreviewClaimsIdentityAsync().Returns(Attempt.Succeed(identity));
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
