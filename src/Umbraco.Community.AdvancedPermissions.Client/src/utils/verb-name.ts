/** The localization keys of the names Umbraco's own user group screen gives the permissions. */
const TERMS: Readonly<Record<string, string>> = {
  'Umb.Document.Read': 'actions_read',
  'Umb.Document.Create': 'actions_create',
  'Umb.Document.Update': 'actions_update',
  'Umb.Document.Delete': 'actions_delete',
  'Umb.Document.Publish': 'actions_publish',
  'Umb.Document.Unpublish': 'actions_unpublish',
  'Umb.Document.Duplicate': 'actions_copy',
  'Umb.Document.Move': 'actions_move',
  'Umb.Document.Sort': 'actions_sort',
  'Umb.Document.CreateBlueprint': 'actions_createblueprint',
  'Umb.Document.Notifications': 'actions_notify',
  'Umb.Document.CultureAndHostnames': 'actions_assigndomain',
  'Umb.Document.PublicAccess': 'actions_protect',
  'Umb.Document.Rollback': 'actions_rollback',
  'Umb.Element.Read': 'userPermissions_read',
  'Umb.Element.Create': 'userPermissions_create',
  'Umb.Element.Update': 'userPermissions_update',
  'Umb.Element.Delete': 'userPermissions_delete',
  'Umb.Element.Publish': 'userPermissions_publish',
  'Umb.Element.Unpublish': 'userPermissions_unpublish',
  'Umb.Element.Duplicate': 'userPermissions_duplicate',
  'Umb.Element.Move': 'userPermissions_move',
  'Umb.Element.Rollback': 'userPermissions_rollback',
};

/**
 * The full name of a permission in the user's language, as Umbraco calls it.
 * @param localize Looks up a localized text, such as `UmbLocalizationController`.
 * @param verb The permission.
 * @param fallback The name to use when Umbraco has none.
 * @returns The name.
 */
export function verbName(
  localize: { termOrDefault(key: string, fallback: string): string },
  verb: string,
  fallback: string,
): string {
  const term = TERMS[verb];
  return term ? localize.termOrDefault(term, fallback) : fallback;
}

/**
 * The key of the text that explains what a permission lets somebody do.
 * @param verb The permission.
 * @returns The localization key, or null for a permission that is not one of Umbraco's.
 */
export function verbHelpKey(verb: string): string | null {
  if (!(verb in TERMS)) return null;
  const [, kind, action] = verb.split('.');
  return `uap_${kind === 'Element' ? 'library_' : ''}verbHelp_${action}`;
}
