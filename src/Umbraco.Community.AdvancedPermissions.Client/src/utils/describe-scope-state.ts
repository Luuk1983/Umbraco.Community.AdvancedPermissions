import { isSingleChoice, type ScopeLayout, type ScopeState, type TriState } from './scope-dialog-state.js';

/** A caller's own wording for the single choice of the default row. */
export interface ScopeWording {
  /** Describes Allow or Deny, given the localized word for it. */
  singleSet?: ((action: string) => string) | undefined;
  /** Describes the absence of a rule. Empty for the standard text. */
  singleInherit?: string | undefined;
}

/**
 * Says in a sentence what a permission cell does, so that every surface describes a cell the same way.
 * @param state The choice, or the stored value read with `scopeStateFromEntries`.
 * @param layout Which sides the cell has.
 * @param term Looks up a localized text, such as `UmbLocalizationController.term`.
 * @param wording The caller's own wording, only used for the default row.
 * @returns The localized sentence.
 */
export function describeScopeState(
  state: ScopeState,
  layout: ScopeLayout,
  term: (key: string, ...args: unknown[]) => string,
  wording: ScopeWording = {},
): string {
  const { nodeState, descState, sameAsNode } = state;
  const { isVirtualRoot, nodeApplicable, descApplicable } = layout;
  const label = (s: TriState): string => term(s === 'allow' ? 'uap_allow' : 'uap_deny');
  const nodeOverride = nodeState !== 'inherit' && state.nodeOverride;

  const withNote = (base: string, onNode: boolean, onDesc: boolean): string => {
    if (onNode && onDesc) return `${base} ${term('uap_previewPriorityBoth')}`;
    if (onNode) return `${base} ${term('uap_previewPriorityNode')}`;
    if (onDesc) return `${base} ${term('uap_previewPriorityDesc')}`;
    return base;
  };

  if (isSingleChoice(layout)) {
    // A verb that means nothing on a folder itself, only on the items inside it.
    const insideFolder = !isVirtualRoot && !nodeApplicable && descApplicable;

    if (nodeState === 'inherit') {
      if (insideFolder) return term('uap_previewElementFolderInherit');
      if (isVirtualRoot) return wording.singleInherit || term('uap_previewVirtualInherit');
      return term('uap_previewBothInherit');
    }

    const action = label(nodeState);
    let base: string;
    if (isVirtualRoot) base = wording.singleSet ? wording.singleSet(action) : term('uap_previewVirtualSet', action);
    else if (insideFolder) base = term('uap_previewElementFolderSet', action);
    else base = term('uap_previewNodeOnly', action);
    return withNote(base, nodeOverride, nodeOverride);
  }

  const desc = sameAsNode ? nodeState : descState;
  const descOverride = sameAsNode ? nodeOverride : descState !== 'inherit' && state.descOverride;

  if (nodeState === 'inherit' && desc === 'inherit') return term('uap_previewBothInherit');

  let base: string;
  // Uniform only when the state and the override both match; otherwise they are two rules.
  if (nodeState === desc && nodeOverride === descOverride) base = term('uap_previewUniform', label(nodeState));
  else if (desc === 'inherit') base = term('uap_previewNodeOnly', label(nodeState));
  else if (nodeState === 'inherit') base = term('uap_previewDescOnly', label(desc));
  else base = term('uap_previewSplit', label(nodeState), label(desc));

  return withNote(base, nodeOverride, descOverride);
}
