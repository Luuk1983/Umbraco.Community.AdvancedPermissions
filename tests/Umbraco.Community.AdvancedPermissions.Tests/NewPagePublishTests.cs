using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.ApplicationModels;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Routing;
using NSubstitute;
using System.Reflection;
using Umbraco.Cms.Api.Management.Controllers.Document;
using Umbraco.Cms.Api.Management.ViewModels;
using Umbraco.Cms.Api.Management.ViewModels.Document;
using Umbraco.Cms.Core.Security;
using Umbraco.Community.AdvancedPermissions.Core.Interfaces;
using Umbraco.Community.AdvancedPermissions.Core.Models;
using Umbraco.Community.AdvancedPermissions.Controllers;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Filters;
using Umbraco.Community.AdvancedPermissions.Services;
using static Umbraco.Community.AdvancedPermissions.Core.Constants.AdvancedPermissionsConstants;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// "Save and publish" on a page that was never saved. Umbraco then asks for Publish on the page above, because the
/// new one doesn't exist yet. The answer is right, but says nothing about the type of the new page.
/// </summary>
public sealed class NewPagePublishTests
{
    private const string PublishOfType = "Umb.Document.PublishOfType";

    private readonly ContentTypeRuleSite _site = new();

    /// <summary>The rule counts for a new page as it does for the ones that are there.</summary>
    /// <param name="onSite">Whether the rule is for the whole site, or on the page above.</param>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task DenyForTheType_IsDenied(bool onSite)
    {
        _site.AddGeneralRule(VirtualRootNodeKey, PermissionState.Allow, VerbPublish);
        _site.AddTypeRule(onSite ? VirtualRootNodeKey : _site.Newsroom, PermissionState.Deny, PublishOfType);

        Assert.True(await IsDenied(_site.Newsroom, _site.NewsItemType));
    }

    /// <summary>At the top of the tree there is no page above, only the whole site.</summary>
    [Fact]
    public async Task DenyForTheType_AtTheTopOfTheTree_IsDenied()
    {
        _site.AddGeneralRule(VirtualRootNodeKey, PermissionState.Allow, VerbPublish);
        _site.AddTypeRule(VirtualRootNodeKey, PermissionState.Deny, PublishOfType);

        Assert.True(await IsDenied(null, _site.NewsItemType));
    }

    /// <summary>Another type, or a rule about something else, has nothing to do with it.</summary>
    [Fact]
    public async Task RuleForAnotherTypeOrPermission_IsNotDenied()
    {
        _site.AddTypeRule(VirtualRootNodeKey, PermissionState.Deny);

        Assert.False(await IsDenied(_site.Newsroom, _site.NewsItemType));

        _site.TypeRules.Clear();
        _site.AddTypeRule(VirtualRootNodeKey, PermissionState.Deny, PublishOfType);

        Assert.False(await IsDenied(_site.Newsroom, _site.NewsroomType));
    }

    /// <summary>The usual order applies: a closer general rule goes before one for the type on the whole site.</summary>
    [Fact]
    public async Task CloserGeneralAllow_IsNotDenied()
    {
        _site.AddTypeRule(VirtualRootNodeKey, PermissionState.Deny, PublishOfType);
        _site.AddGeneralRule(_site.Newsroom, PermissionState.Allow, VerbPublish);

        Assert.False(await IsDenied(_site.Newsroom, _site.NewsItemType));
    }

    /// <summary>
    /// Without a rule for the type this stays out of it, also where the page below would be denied: until somebody
    /// makes such a rule, everything is as it was.
    /// </summary>
    [Fact]
    public async Task WithoutRulesForAType_IsNotDenied()
    {
        _site.GeneralRules.Add(new AdvancedPermissionEntry(
            Guid.NewGuid(), _site.Newsroom, ContentTypeRuleSite.Writers, VerbPublish, PermissionState.Deny, PermissionScope.DescendantsOnly));

        Assert.False(await IsDenied(_site.Newsroom, _site.NewsItemType));
    }

    /// <summary>A replaced permission service knows nothing about these rules.</summary>
    [Fact]
    public async Task ReplacedService_IsNotDenied() =>
        Assert.False(await new NewPagePermissions(Substitute.For<IAdvancedPermissionService>(), _site.Entities)
            .IsPublishDeniedAsync(_site.User.Key, _site.Newsroom, _site.NewsItemType));

    /// <summary>The page is refused before Umbraco creates it.</summary>
    [Fact]
    public async Task Filter_WhenDenied_RefusesAndCreatesNothing()
    {
        _site.AddTypeRule(VirtualRootNodeKey, PermissionState.Deny, PublishOfType);

        var (result, continued) = await RunFilter();

        Assert.False(continued);
        Assert.Equal(StatusCodes.Status403Forbidden, Assert.IsType<ObjectResult>(result).StatusCode);
    }

    /// <summary>Otherwise Umbraco does what it always did, its own check included.</summary>
    [Fact]
    public async Task Filter_WhenNotDenied_LeavesItToUmbraco()
    {
        var (result, continued) = await RunFilter();

        Assert.True(continued);
        Assert.Null(result);
    }

    /// <summary>
    /// The filter is on Umbraco's create-and-publish endpoint, and on nothing else. That endpoint is newer than the
    /// oldest Umbraco this package supports, so a stand-in with its full name takes its place here.
    /// </summary>
    /// <param name="controller">The controller.</param>
    /// <param name="expected">Whether it gets the filter.</param>
    [Theory]
    [InlineData(typeof(CreateAndPublishDocumentController), true)]
    [InlineData(typeof(DerivedCreateAndPublishDocumentController), true)]
    [InlineData(typeof(UpdateDocumentController), false)]
    [InlineData(typeof(CreateDocumentController), false)]
    public void Convention_AddsTheFilterToOneEndpoint(Type controller, bool expected)
    {
        var model = new ControllerModel(controller.GetTypeInfo(), []);

        new NewPagePublishConvention().Apply(model);

        Assert.Equal(expected, model.Filters.OfType<TypeFilterAttribute>().Any(filter => filter.ImplementationType == typeof(NewPagePublishFilter)));
    }

    /// <summary>The backoffice asks the same, to know whether to offer the button.</summary>
    [Fact]
    public async Task Endpoint_GivesTheSameAnswer()
    {
        _site.AddTypeRule(VirtualRootNodeKey, PermissionState.Deny, PublishOfType);
        var controller = new AdvancedPermissionsNewPageController(_site.Service, _site.Entities, Security());

        var denied = await controller.GetNewPagePermissions(default, _site.NewsItemType, _site.Newsroom);
        var other = await controller.GetNewPagePermissions(default, _site.NewsroomType, _site.Newsroom);

        Assert.True(Assert.IsType<NewPagePermissionsResponseModel>(Assert.IsType<OkObjectResult>(denied).Value).IsPublishDenied);
        Assert.False(Assert.IsType<NewPagePermissionsResponseModel>(Assert.IsType<OkObjectResult>(other).Value).IsPublishDenied);
    }

    private Task<bool> IsDenied(Guid? parent, Guid contentType) =>
        new NewPagePermissions(_site.Service, _site.Entities).IsPublishDeniedAsync(_site.User.Key, parent, contentType);

    private IBackOfficeSecurityAccessor Security()
    {
        var security = Substitute.For<IBackOfficeSecurityAccessor>();
        security.BackOfficeSecurity!.CurrentUser.Returns(_site.User);
        return security;
    }

    private async Task<(IActionResult? Result, bool Continued)> RunFilter()
    {
        var request = new StandInCreateAndPublishRequestModel
        {
            DocumentType = new ReferenceByIdModel(_site.NewsItemType),
            Parent = new ReferenceByIdModel(_site.Newsroom),
            Template = null,
        };
        var action = new ActionContext(new DefaultHttpContext(), new RouteData(), new ActionDescriptor());
        var context = new ActionExecutingContext(action, [], new Dictionary<string, object?> { ["requestModel"] = request }, new object());
        var continued = false;

        await new NewPagePublishFilter(_site.Service, _site.Entities, Security()).OnActionExecutionAsync(context, () =>
        {
            continued = true;
            return Task.FromResult(new ActionExecutedContext(action, [], new object()));
        });

        return (context.Result, continued);
    }

    /// <summary>A site's own version of Umbraco's controller keeps the filter.</summary>
    private sealed class DerivedCreateAndPublishDocumentController : CreateAndPublishDocumentController;

    /// <summary>Umbraco's request model for this endpoint derives from the one to create a page, as this does.</summary>
    private sealed class StandInCreateAndPublishRequestModel : CreateDocumentRequestModel;
}
