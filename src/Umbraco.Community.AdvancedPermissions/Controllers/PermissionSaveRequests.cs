using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Umbraco.Community.AdvancedPermissions.Controllers.Models;
using Umbraco.Community.AdvancedPermissions.Core.Models;

namespace Umbraco.Community.AdvancedPermissions.Controllers;

/// <summary>
/// Validates and maps the entries of a save request, for the endpoints that save content permissions.
/// </summary>
internal static class PermissionSaveRequests
{
    /// <summary>
    /// Validates and maps the entries of one save, or produces the problem describing why they cannot
    /// be mapped.
    /// </summary>
    /// <param name="items">The raw entries from the request.</param>
    /// <param name="validVerbs">The verbs this endpoint accepts.</param>
    /// <param name="verbDescription">
    /// What to call the verb set in the error message, e.g. <c>permission verb</c>.
    /// </param>
    /// <param name="mapped">The mapped entries, when validation succeeds.</param>
    /// <param name="problem">The problem to return, when it does not.</param>
    /// <returns><see langword="true"/> when every entry is valid.</returns>
    internal static bool TryMapEntries(
        IReadOnlyList<SavePermissionEntryItem> items,
        IReadOnlyList<string> validVerbs,
        string verbDescription,
        out List<(string Verb, PermissionState State, PermissionScope Scope, bool IsPriorityOverride)> mapped,
        out ProblemDetails? problem)
    {
        mapped = [];
        problem = null;

        foreach (var entry in items)
        {
            if (!Enum.TryParse<PermissionState>(entry.State, ignoreCase: true, out var state))
            {
                problem = new ProblemDetails
                {
                    Title = "Invalid state",
                    Detail = $"'{entry.State}' is not a valid permission state. Use 'Allow' or 'Deny'.",
                    Status = StatusCodes.Status400BadRequest,
                };
                return false;
            }

            if (!Enum.TryParse<PermissionScope>(entry.Scope, ignoreCase: true, out var scope))
            {
                problem = new ProblemDetails
                {
                    Title = "Invalid scope",
                    Detail = $"'{entry.Scope}' is not a valid permission scope. Use 'ThisNodeOnly', 'ThisNodeAndDescendants', or 'DescendantsOnly'.",
                    Status = StatusCodes.Status400BadRequest,
                };
                return false;
            }

            if (!validVerbs.Contains(entry.Verb, StringComparer.Ordinal))
            {
                problem = new ProblemDetails
                {
                    Title = "Invalid verb",
                    Detail = $"'{entry.Verb}' is not a recognized {verbDescription}.",
                    Status = StatusCodes.Status400BadRequest,
                };
                return false;
            }

            mapped.Add((entry.Verb, state, scope, entry.IsPriorityOverride));
        }

        return true;
    }
}
