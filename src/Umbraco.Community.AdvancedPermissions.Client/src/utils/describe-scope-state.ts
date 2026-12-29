import { isSingleChoice, type ScopeLayout, type ScopeState, type TriState } from './scope-dialog-state.js';

/**
 * Says in a sentence what a permission cell does, so that every surface describes a cell the same way.
 * @param state The choice, or the stored value read with `scopeStateFromEntries`.
 * @param layout Which sides the cell has.
 * @param term Looks up a localized text, such as `UmbLocalizationController.term`.
 * @returns The localized sentence.
 */
export function describeScopeState(
  state: ScopeState,
  layout: ScopeLayout,
  term: (key: string, ...args: unknown[]) => string,
): string {
  const { nodeState, descState, sameAsNode } = state;
  const { isVirtualRoot, nodeApplicable } = layout;
  const label = (s: TriState): string => term(s === 'allow' ? 'uap_allow' : 'uap_deny');
  const nodeOverride = nodeState !== 'inherit' && state.nodeOverride;

  const withNote = (base: string, onNode: boolean, onDesc: boolean): string => {
    if (onNode && onDesc) return `${base} ${term('uap_previewPriorityBoth')}`;
    if (onNode) return `${base} ${term('uap_previewPriorityNode')}`;
    if (onDesc) return `${base} ${term('uap_previewPriorityDesc')}`;
    return base;
  };

  if (isSingleChoice(layout)) {
    if (nodeState === 'inherit') return term(isVirtualRoot ? 'uap_previewVirtualInherit' : 'uap_previewBothInherit');
    // The one choice there is counts below the node when it can't be about the node itself.
    const set = nodeApplicable ? 'uap_previewNodeOnly' : 'uap_previewDescOnly';
    const base = term(isVirtualRoot ? 'uap_previewVirtualSet' : set, label(nodeState));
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
