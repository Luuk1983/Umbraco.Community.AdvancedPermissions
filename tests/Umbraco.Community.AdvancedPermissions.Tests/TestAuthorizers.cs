using NSubstitute;
using Umbraco.Community.AdvancedPermissions.Security;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Ready-made <see cref="IPermissionManagementAuthorizer"/> stand-ins for controller tests whose subject is
/// not authorization.
/// </summary>
internal static class TestAuthorizers
{
    /// <summary>
    /// Creates an authorizer that permits everything, so a test exercises the endpoint's own behaviour. A test
    /// can still narrow a single answer with NSubstitute's <c>Returns</c>.
    /// </summary>
    /// <returns>The permissive authorizer.</returns>
    public static IPermissionManagementAuthorizer AllowAll()
    {
        var authorizer = Substitute.For<IPermissionManagementAuthorizer>();
        authorizer.CanManageRole(Arg.Any<string>()).Returns(true);
        authorizer.CanManageNode(Arg.Any<Guid>()).Returns(true);
        authorizer.CanManageLibraryNode(Arg.Any<Guid>()).Returns(true);
        authorizer.CanSeeNode(Arg.Any<string>()).Returns(true);
        authorizer.CanSeeLibraryNode(Arg.Any<string>()).Returns(true);
        authorizer.CanViewUserAsync(Arg.Any<Guid>()).Returns(true);
        return authorizer;
    }
}
