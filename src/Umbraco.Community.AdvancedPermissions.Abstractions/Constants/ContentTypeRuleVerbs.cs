namespace Umbraco.Community.AdvancedPermissions.Abstractions.Constants;

/// <summary>
/// The verbs that rules for one document type are stored under in the document type permission table, and the
/// ordinary permission verb each of them stands for.
/// </summary>
/// <remarks>
/// <para>
/// A rule for one document type says what a user group may do with the pages of that type below a page, or on
/// the whole site. It is stored next to the create rules (<see cref="AdvancedPermissionsConstants.VerbCreateOfType"/>),
/// which say something else: which types the Create menu of a page offers. Verbs of their own keep the two
/// apart, and make sure that rows another package stored under an ordinary verb never start to count.
/// </para>
/// <para>
/// Creating is stored as <c>Umb.Document.CreateBelowType</c>, because Umbraco checks it on the page above the
/// new one: the rule is about creating pages below a page of the type.
/// </para>
/// <para>
/// Sorting has no stored verb. Umbraco checks it on the parent and on every page being sorted, so a rule for
/// one type would fail as soon as another type is among them.
/// </para>
/// </remarks>
public static class ContentTypeRuleVerbs
{
    private static readonly IReadOnlyList<(string Verb, string StoredVerb)> Pairs =
    [
        (AdvancedPermissionsConstants.VerbRead, "Umb.Document.ReadOfType"),
        (AdvancedPermissionsConstants.VerbCreate, "Umb.Document.CreateBelowType"),
        (AdvancedPermissionsConstants.VerbUpdate, "Umb.Document.UpdateOfType"),
        (AdvancedPermissionsConstants.VerbDelete, "Umb.Document.DeleteOfType"),
        (AdvancedPermissionsConstants.VerbPublish, "Umb.Document.PublishOfType"),
        (AdvancedPermissionsConstants.VerbUnpublish, "Umb.Document.UnpublishOfType"),
        (AdvancedPermissionsConstants.VerbDuplicate, "Umb.Document.DuplicateOfType"),
        (AdvancedPermissionsConstants.VerbMove, "Umb.Document.MoveOfType"),
        (AdvancedPermissionsConstants.VerbCreateBlueprint, "Umb.Document.CreateBlueprintOfType"),
        (AdvancedPermissionsConstants.VerbNotifications, "Umb.Document.NotificationsOfType"),
        (AdvancedPermissionsConstants.VerbCultureAndHostnames, "Umb.Document.CultureAndHostnamesOfType"),
        (AdvancedPermissionsConstants.VerbPublicAccess, "Umb.Document.PublicAccessOfType"),
        (AdvancedPermissionsConstants.VerbRollback, "Umb.Document.RollbackOfType"),
    ];

    private static readonly IReadOnlyDictionary<string, string> StoredVerbByVerb =
        Pairs.ToDictionary(pair => pair.Verb, pair => pair.StoredVerb, StringComparer.Ordinal);

    private static readonly IReadOnlyDictionary<string, string> VerbByStoredVerb =
        Pairs.ToDictionary(pair => pair.StoredVerb, pair => pair.Verb, StringComparer.Ordinal);

    /// <summary>
    /// The stored verbs, e.g. <c>Umb.Document.UpdateOfType</c>, in the order the permissions are shown in.
    /// </summary>
    public static IReadOnlyList<string> All { get; } = [.. Pairs.Select(pair => pair.StoredVerb)];

    /// <summary>
    /// Finds the verb that a rule for one document type is stored under.
    /// </summary>
    /// <param name="verb">The ordinary permission verb, e.g. <c>Umb.Document.Update</c>.</param>
    /// <param name="storedVerb">The stored verb, or an empty string when there is none.</param>
    /// <returns>Whether the permission can be limited to a document type.</returns>
    public static bool TryGetStoredVerb(string verb, out string storedVerb) =>
        TryGet(StoredVerbByVerb, verb, out storedVerb);

    /// <summary>
    /// Finds the ordinary permission verb that a stored verb stands for.
    /// </summary>
    /// <param name="storedVerb">The stored verb, e.g. <c>Umb.Document.UpdateOfType</c>.</param>
    /// <param name="verb">The ordinary permission verb, or an empty string when there is none.</param>
    /// <returns>
    /// Whether the stored verb belongs to a rule for one document type. A create rule, or a verb of another
    /// package, does not.
    /// </returns>
    public static bool TryGetVerb(string storedVerb, out string verb) =>
        TryGet(VerbByStoredVerb, storedVerb, out verb);

    private static bool TryGet(IReadOnlyDictionary<string, string> lookup, string key, out string value)
    {
        var found = lookup.TryGetValue(key, out var match);
        value = match ?? string.Empty;
        return found;
    }
}
