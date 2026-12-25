# Conflict warning in the scope dialog (issue #105)

**Status:** approved 2026-12-25. **Lines:** v19 (`main`), v18, v17.

## Intent

If a colleague changes a permission cell while you have the scope dialog open on it, the grid adopts
their value and stamp behind the dialog. Your Apply then overwrites their change with no warning.
The dialog must say so, and must not let you apply until you have decided what to do.

## Behaviour

- When the stored value of the open cell changes, a warning appears at the top of the dialog. It
  shows what is stored now, and Apply is disabled.
- **Use stored value** puts the stored value in the dialog. It can still be adjusted. Apply unlocks.
- **Keep my choice** leaves the selection alone and unlocks Apply. One line stays visible saying what
  applying replaces.
- **Cancel** and Esc always work and leave the stored value in place.
- A further change after a decision brings the warning back and locks Apply again.
- The stored value moving back to what it was still counts as a change: conflict news never clears
  itself (the same rule as the grid's flags).
- Applying what is stored now records no edit. If the cell was flagged, the flag is resolved too.
- After "Keep my choice", saving a cell that had no earlier unsaved edit does not ask again. A cell
  that already had an unsaved edit is flagged in the grid as today, and saving still asks.

This replaces the issue's first two acceptance criteria (flag on apply, ask on save): the question is
asked earlier, in the dialog, so nobody's change is replaced without a decision.

## Approaches

1. **Warn inside the dialog, lock Apply (chosen).** You learn about it while choosing, and the
   decision is made against the value and stamp the grid has already adopted, so nothing has to be
   held back.
2. **Flag the cell after Apply** (the issue's proposal). Late, and the adopted stamp and baseline
   would have to be rolled back to make the save refuse.
3. **A second popup on Apply.** Late, and it stacks two dialogs.

## Two neighbouring gaps closed with it

- The v18/v19 Permissions Editor records a no-op Apply as an edit. The other editors do not.
- The v18/v19 Permissions and Document Type editors answer a live event with a plain reload when
  nothing is pending. An edit applied while that reload is in flight loses its baseline unseen. They
  now always reconcile, as the library editors and v17 already do.

## Non-goals

No server changes. No name of who made the change: the event carries no identity. No change to the
grid banner or the save-time dialog.
