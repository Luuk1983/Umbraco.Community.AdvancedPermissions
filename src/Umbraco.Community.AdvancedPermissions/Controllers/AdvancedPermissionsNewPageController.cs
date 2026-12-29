using Asp.Versioning;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Umbraco.Cms.Core.Security;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Services;

namespace Umbraco.Community.AdvancedPermissions.Controllers;

/// <summary>
/// Tells the backoffice what the current user may do with a page that is still being created, so that it only
/// offers what the server accepts.
/// </summary>
/// <remarks>
/// For everybody who edits content, so not behind the Users section like the management endpoints. It only answers
/// for the current user.
/// </remarks>
/// <param name="permissionService">The permission service.</param>
/// <param name="entityService">Umbraco's entity service.</param>
/// <param name="backOfficeSecurityAccessor">Knows the current user.</param>
[ApiVersion("1.0")]
public sealed class AdvancedPermissionsNewPageController(
    IAdvancedPermissionService permissionService,
    IEntityService entityService,
    IBackOfficeSecurityAccessor backOfficeSecurityAccessor)
    : AdvancedPermissionsControllerBase
{
    /// <summary>Gets what a rule for a document type says about a new page, for the current user.</summary>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <param name="contentTypeKey">The document type of the new page.</param>
    /// <param name="parentKey">The page above it, or nothing at the top of the tree.</param>
    /// <returns>What such a rule forbids.</returns>
    [HttpGet("current-user/new-page", Name = "GetNewPagePermissions")]
    [MapToApiVersion("1.0")]
    [ProducesResponseType<NewPagePermissionsResponseModel>(StatusCodes.Status200OK)]
    [EndpointSummary("Gets what a rule for a document type forbids the current user on a new page.")]
    public async Task<IActionResult> GetNewPagePermissions(
        CancellationToken cancellationToken,
        Guid contentTypeKey,
        Guid? parentKey = null)
    {
        var userKey = CurrentUserKey(backOfficeSecurityAccessor);

        return Ok(new NewPagePermissionsResponseModel(
            await new NewPagePermissions(permissionService, entityService)
                .IsPublishDeniedAsync(userKey, parentKey, contentTypeKey, cancellationToken)));
    }
}
