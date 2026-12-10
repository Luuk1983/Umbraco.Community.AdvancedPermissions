import type { StartNodeSubjectState } from '../models/permission.models.js';

/**
 * The Create Document Blueprint verb. In Umbraco 19, creating a blueprint from a document also needs
 * Document Blueprint access (a Document Blueprint start node), which our entries don't control.
 */
export const CREATE_BLUEPRINT_VERB = 'Umb.Document.CreateBlueprint';

/** A note for the reasoning dialog about the subject's Document Blueprint access. */
export interface BlueprintAccessNote {
  /** The localization term; it takes the subject's name. */
  key: string;
  /** True when the permission is allowed but cannot be used: the dialog shows it as a warning. */
  warning: boolean;
}

/**
 * Picks the Document Blueprint access note for a reasoning dialog. Only the Create Document Blueprint
 * verb gets one, and only when the subject's blueprint access is known and applies (the All Users group
 * has no start nodes of its own, so nothing is said for it).
 * @param verb The verb the dialog is for.
 * @param isAllowed Whether the verb is allowed at the node.
 * @param access The subject's Document Blueprint access, as the effective endpoint reports it.
 * @returns The note, or null when none applies.
 */
export function blueprintAccessNote(
  verb: string,
  isAllowed: boolean,
  access: StartNodeSubjectState | null | undefined,
): BlueprintAccessNote | null {
  if (verb !== CREATE_BLUEPRINT_VERB || !access || access === 'NotApplicable') return null;
  if (access === 'NoAccess') {
    return isAllowed
      ? { key: 'uap_startNodes_blueprintNoAccessAllowed', warning: true }
      : { key: 'uap_startNodes_blueprintNoAccess', warning: false };
  }
  return { key: 'uap_startNodes_blueprintAccess', warning: false };
}

/**
 * Whether a grid cell shows Create Document Blueprint as allowed while the subject has no Document
 * Blueprint access, so the action is missing in the backoffice.
 * @param verb The cell's verb.
 * @param isAllowed Whether the verb is allowed at the node.
 * @param access The subject's Document Blueprint access.
 * @returns True when the cell should be shown dimmed (outside-allowed).
 */
export function lacksBlueprintAccess(
  verb: string,
  isAllowed: boolean,
  access: StartNodeSubjectState | null | undefined,
): boolean {
  return blueprintAccessNote(verb, isAllowed, access)?.warning === true;
}
