namespace Umbraco.Community.AdvancedPermissions.Controllers.Models;

/// <summary>
/// What a rule for a document type says about a page the current user is creating.
/// </summary>
/// <param name="IsPublishDenied">
/// Whether such a rule forbids publishing the page. <see langword="false"/> doesn't mean that it is allowed: the
/// permissions on the page above still have to allow it.
/// </param>
public sealed record NewPagePermissionsResponseModel(bool IsPublishDenied);
