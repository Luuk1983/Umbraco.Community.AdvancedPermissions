import type { PermissionCheckConfig } from './workspace-permission-phase.js';

/** The permission "Save and publish" needs besides Update. */
const PUBLISH_VERB = 'Umb.Document.Publish';

/**
 * Whether a check involves Publish. Only then does it matter, for a page that is still being created, whether a
 * rule for its page type forbids that.
 * @param config The verbs the check was configured with.
 * @returns True when Publish is among them.
 */
export function asksForPublish(config: PermissionCheckConfig): boolean {
  return [...(config.allOf ?? []), ...(config.oneOf ?? [])].includes(PUBLISH_VERB);
}

/**
 * Whether a check fails without Publish, whatever else is allowed.
 * @param config The verbs the check was configured with.
 * @returns True when Publish is required, or the only one of the alternatives.
 */
export function needsPublish(config: PermissionCheckConfig): boolean {
  if (config.allOf?.includes(PUBLISH_VERB)) return true;
  return !!config.oneOf?.length && config.oneOf.every((verb) => verb === PUBLISH_VERB);
}
