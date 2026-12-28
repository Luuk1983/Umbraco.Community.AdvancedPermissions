using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;

namespace Umbraco.Community.AdvancedPermissions.Core.Tests;

/// <summary>
/// Guards the verbs that rules for one document type are stored under. They are in databases once released, so
/// they can never change, and they must never be mistaken for a create rule or an ordinary verb.
/// </summary>
public class ContentTypeRuleVerbsTests
{
    /// <summary>Every permission of the editor that can be limited to a document type, and how it is stored.</summary>
    public static readonly TheoryData<string, string> Pairs = new()
    {
        { AdvancedPermissionsConstants.VerbRead, "Umb.Document.ReadOfType" },
        { AdvancedPermissionsConstants.VerbCreate, "Umb.Document.CreateBelowType" },
        { AdvancedPermissionsConstants.VerbUpdate, "Umb.Document.UpdateOfType" },
        { AdvancedPermissionsConstants.VerbDelete, "Umb.Document.DeleteOfType" },
        { AdvancedPermissionsConstants.VerbPublish, "Umb.Document.PublishOfType" },
        { AdvancedPermissionsConstants.VerbUnpublish, "Umb.Document.UnpublishOfType" },
        { AdvancedPermissionsConstants.VerbDuplicate, "Umb.Document.DuplicateOfType" },
        { AdvancedPermissionsConstants.VerbMove, "Umb.Document.MoveOfType" },
        { AdvancedPermissionsConstants.VerbCreateBlueprint, "Umb.Document.CreateBlueprintOfType" },
        { AdvancedPermissionsConstants.VerbNotifications, "Umb.Document.NotificationsOfType" },
        { AdvancedPermissionsConstants.VerbCultureAndHostnames, "Umb.Document.CultureAndHostnamesOfType" },
        { AdvancedPermissionsConstants.VerbPublicAccess, "Umb.Document.PublicAccessOfType" },
        { AdvancedPermissionsConstants.VerbRollback, "Umb.Document.RollbackOfType" },
    };

    /// <summary>A verb and its stored verb lead to each other.</summary>
    /// <param name="verb">The ordinary verb.</param>
    /// <param name="stored">The verb it is stored under.</param>
    [Theory]
    [MemberData(nameof(Pairs))]
    public void VerbAndStoredVerb_LeadToEachOther(string verb, string stored)
    {
        Assert.True(ContentTypeRuleVerbs.TryGetStoredVerb(verb, out var actualStored));
        Assert.Equal(stored, actualStored);
        Assert.True(ContentTypeRuleVerbs.TryGetVerb(stored, out var actualVerb));
        Assert.Equal(verb, actualVerb);
    }

    /// <summary>
    /// Exactly the permissions the editor shows, without Sort: Umbraco checks that on the parent and on every
    /// page being sorted, so a rule for one type would fail as soon as another type is among them.
    /// </summary>
    [Fact]
    public void All_IsEveryVerbOfTheEditorExceptSort()
    {
        var expected = AdvancedPermissionsConstants.AllVerbs
            .Except([AdvancedPermissionsConstants.VerbSort, AdvancedPermissionsConstants.VerbManagePermissions])
            .ToList();

        var actual = ContentTypeRuleVerbs.All
            .Select(stored => ContentTypeRuleVerbs.TryGetVerb(stored, out var verb) ? verb : stored)
            .ToList();

        Assert.Equal(expected, actual);
        Assert.Equal(Pairs.Count, actual.Count);
    }

    /// <summary>These can't be limited to a document type, or already mean something else.</summary>
    /// <param name="verb">The verb.</param>
    [Theory]
    [InlineData(AdvancedPermissionsConstants.VerbSort)]
    [InlineData(AdvancedPermissionsConstants.VerbManagePermissions)]
    [InlineData(AdvancedPermissionsConstants.VerbCreateOfType)]
    [InlineData(AdvancedPermissionsConstants.VerbElementCreateOfType)]
    [InlineData(AdvancedPermissionsConstants.VerbElementUpdate)]
    [InlineData("umb.document.update")]
    [InlineData("")]
    public void OtherVerbs_HaveNoStoredVerb(string verb)
    {
        Assert.False(ContentTypeRuleVerbs.TryGetStoredVerb(verb, out var stored));
        Assert.Equal(string.Empty, stored);
    }

    /// <summary>
    /// Rows other parts of the package, or other packages, store in the same table are not rules of this kind.
    /// </summary>
    /// <param name="stored">The stored verb.</param>
    [Theory]
    [InlineData(AdvancedPermissionsConstants.VerbCreateOfType)]
    [InlineData(AdvancedPermissionsConstants.VerbElementCreateOfType)]
    [InlineData(AdvancedPermissionsConstants.VerbUpdate)]
    [InlineData("Umb.Document.SortOfType")]
    [InlineData("My.Package.OfType")]
    [InlineData("")]
    public void OtherStoredVerbs_AreNotRulesOfThisKind(string stored)
    {
        Assert.DoesNotContain(stored, ContentTypeRuleVerbs.All);
        Assert.False(ContentTypeRuleVerbs.TryGetVerb(stored, out var verb));
        Assert.Equal(string.Empty, verb);
    }

    /// <summary>The lists that existed before keep their content: other packages compile against them.</summary>
    [Fact]
    public void ExistingVerbLists_AreUnchanged()
    {
        Assert.Equal(["Umb.Document.CreateOfType"], AdvancedPermissionsConstants.DocTypeVerbs);
        Assert.Equal(["Umb.Element.CreateOfType"], AdvancedPermissionsConstants.ElementTypeVerbs);
        Assert.Equal(
            [
                "Umb.Document.Read", "Umb.Document.Create", "Umb.Document.Update", "Umb.Document.Delete",
                "Umb.Document.Publish", "Umb.Document.Unpublish", "Umb.Document.Duplicate", "Umb.Document.Move",
                "Umb.Document.Sort", "Umb.Document.CreateBlueprint", "Umb.Document.Notifications",
                "Umb.Document.CultureAndHostnames", "Umb.Document.PublicAccess", "Umb.Document.Rollback",
                "Umb.Document.Permissions",
            ],
            AdvancedPermissionsConstants.AllVerbs);
    }
}
