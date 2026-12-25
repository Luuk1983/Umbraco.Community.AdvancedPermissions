import type { CellEntry } from './conflict.js';
import { cellsEqual } from './conflict.js';

/**
 * Where the open dialog stands towards the value stored for its cell.
 *
 * - `current`: the dialog was opened on, or has since taken over, what is stored.
 * - `changed`: somebody changed the cell while the dialog was open, and the user has not yet said
 *   what to do about it. Nothing may be applied.
 * - `keeping`: the user knows, and chose to replace the stored value with their own.
 */
export type OpenCellStatus = 'current' | 'changed' | 'keeping';

/** The cell the scope dialog is open on, as far as other people's changes are concerned. */
export interface OpenCell {
  /**
   * What is stored for the cell, as last read. Undefined while that is not known: a cell flagged
   * before the dialog opened has a frozen baseline, which is precisely *not* what is stored now.
   */
  stored: ReadonlyArray<CellEntry> | undefined;
  /** See {@link OpenCellStatus}. */
  status: OpenCellStatus;
}

/**
 * The state of a cell whose dialog has just opened.
 * @param stored What is stored for it, or undefined when that is not known.
 * @returns The state.
 */
export function openCell(stored: ReadonlyArray<CellEntry> | undefined): OpenCell {
  return { stored, status: 'current' };
}

/**
 * Takes in a fresh read of the open cell.
 *
 * Any move asks for a decision, including one back to the value the dialog opened on and one that
 * follows an earlier decision: that decision was about a value that is no longer stored. As with the
 * grid's flags, news about somebody else's write never goes away by itself.
 * @param cell The state so far.
 * @param theirs What is stored now.
 * @returns The new state, or the same object when the read brought nothing new.
 */
export function observeStored(cell: OpenCell, theirs: ReadonlyArray<CellEntry>): OpenCell {
  // The first read of a cell whose stored value was unknown says nothing about when it changed.
  if (cell.stored === undefined) return { ...cell, stored: theirs };
  if (cellsEqual(cell.stored, theirs)) return cell;
  return { stored: theirs, status: 'changed' };
}

/**
 * The user takes over the stored value.
 * @param cell The state so far.
 * @returns The new state.
 */
export function acceptStored(cell: OpenCell): OpenCell {
  return { ...cell, status: 'current' };
}

/**
 * The user keeps their own choice, knowing what it replaces.
 * @param cell The state so far.
 * @returns The new state.
 */
export function keepMine(cell: OpenCell): OpenCell {
  return { ...cell, status: 'keeping' };
}

/**
 * Whether the dialog may be applied: always, unless a change is still waiting for a decision.
 * @param cell The state.
 * @returns `true` when it may.
 */
export function canApply(cell: OpenCell): boolean {
  return cell.status !== 'changed';
}

/**
 * What applying a value to a cell comes down to.
 *
 * - `record`: it is an edit; keep it as pending.
 * - `drop`: it is what is already stored, so it is not an edit. An earlier edit goes too.
 * - `resolve`: as `drop`, on a flagged cell. The user has settled on the stored value, so the flag
 *   goes as well, and the server has to be re-read because the cell's baseline and its node's stamp
 *   were held back.
 */
export type ApplyVerdict = 'record' | 'drop' | 'resolve';

/** What {@link judgeApply} decides from. */
export interface ApplyInput {
  /** The value the user applied. */
  applied: ReadonlyArray<CellEntry>;
  /** What the editor holds as stored for the cell. Frozen while the cell is flagged. */
  baseline: ReadonlyArray<CellEntry>;
  /** What the dialog last knew to be stored, or undefined when it did not know. */
  stored: ReadonlyArray<CellEntry> | undefined;
  /** Whether the cell is flagged as a conflict. */
  flagged: boolean;
}

/**
 * Decides whether an applied value is an edit.
 *
 * The dialog's Apply does not check whether anything changed, so a user can apply the value a cell
 * already holds, or change a cell and change it back. Recorded, such a no-op is dangerous: it looks
 * like nothing until a colleague changes the cell, and then it goes out on the next save under their
 * fresh stamp and deletes their change with no flag and no dialog.
 *
 * On a flagged cell the baseline is the value from *before* the other person's write. Applying that
 * value is therefore a real edit: it means overwriting their change.
 * @param input The values to compare; see {@link ApplyInput}.
 * @returns The verdict.
 */
export function judgeApply({ applied, baseline, stored, flagged }: ApplyInput): ApplyVerdict {
  if (flagged) return stored !== undefined && cellsEqual(applied, stored) ? 'resolve' : 'record';
  return cellsEqual(applied, baseline) ? 'drop' : 'record';
}
