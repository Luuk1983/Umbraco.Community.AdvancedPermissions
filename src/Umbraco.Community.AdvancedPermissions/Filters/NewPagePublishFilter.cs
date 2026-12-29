using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ApplicationModels;
using Microsoft.AspNetCore.Mvc.Filters;
using Umbraco.Cms.Api.Management.ViewModels.Document;
using Umbraco.Cms.Core.Security;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Core.Interfaces;
using Umbraco.Community.AdvancedPermissions.Services;

namespace Umbraco.Community.AdvancedPermissions.Filters;

/// <summary>
/// Refuses to create and publish a page in one go when a rule for its document type forbids publishing it. See
/// <see cref="NewPagePermissions"/>.
/// </summary>
/// <remarks>
/// On the endpoint, and not on publishing as such: scheduled publishing and code publish without asking for
/// permission, and that stays so. Every other endpoint that publishes asks for a page that exists.
/// </remarks>
/// <param name="permissionService">The permission service.</param>
/// <param name="entityService">Umbraco's entity service.</param>
/// <param name="backOfficeSecurityAccessor">Knows the current user.</param>
internal sealed class NewPagePublishFilter(
    IAdvancedPermissionService permissionService,
    IEntityService entityService,
    IBackOfficeSecurityAccessor backOfficeSecurityAccessor)
    : IAsyncActionFilter
{
    /// <inheritdoc />
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        // Without a user or a document type, Umbraco refuses the request itself. The model of this endpoint derives
        // from the one to create a page; only the latter exists in every supported Umbraco version.
        if (context.ActionArguments.Values.OfType<CreateDocumentRequestModel>().FirstOrDefault() is { DocumentType: { } documentType } request
            && backOfficeSecurityAccessor.BackOfficeSecurity?.CurrentUser is { } user
            && await new NewPagePermissions(permissionService, entityService)
                .IsPublishDeniedAsync(user.Key, request.Parent?.Id, documentType.Id, context.HttpContext.RequestAborted))
        {
            context.Result = new ObjectResult(new ProblemDetails
            {
                Title = "Not allowed",
                Detail = "You may not publish pages of this type here. You can still save the page.",
                Status = StatusCodes.Status403Forbidden,
            })
            {
                StatusCode = StatusCodes.Status403Forbidden,
            };
            return;
        }

        await next();
    }
}

/// <summary>Puts <see cref="NewPagePublishFilter"/> on the endpoint it is for, so that no other request runs it.</summary>
/// <remarks>
/// Umbraco added the endpoint in 18.1.0. The package still supports 18.0.0, where the controller does not exist, so
/// it is found by name. Without it there is nothing to guard: the backoffice then saves the page first and publishes
/// it after that, and Umbraco asks about the page itself.
/// </remarks>
internal sealed class NewPagePublishConvention : IControllerModelConvention
{
    /// <summary>The full name of Umbraco's controller.</summary>
    private const string UmbracoControllerName = "Umbraco.Cms.Api.Management.Controllers.Document.CreateAndPublishDocumentController";

    /// <inheritdoc />
    public void Apply(ControllerModel controller)
    {
        if (IsCreateAndPublish(controller.ControllerType))
        {
            controller.Filters.Add(new TypeFilterAttribute(typeof(NewPagePublishFilter)));
        }
    }

    /// <summary>Whether a controller is Umbraco's create-and-publish endpoint, or derives from it.</summary>
    /// <param name="controllerType">The controller.</param>
    /// <returns><see langword="true"/> when it is.</returns>
    private static bool IsCreateAndPublish(Type controllerType)
    {
        for (var type = controllerType; type is not null; type = type.BaseType)
        {
            if (type.FullName == UmbracoControllerName)
            {
                return true;
            }
        }

        return false;
    }
}
