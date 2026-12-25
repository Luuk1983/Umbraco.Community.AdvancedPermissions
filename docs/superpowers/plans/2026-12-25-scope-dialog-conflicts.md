# Scope Dialog Conflict Warning Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The scope dialog warns when the stored value of the open cell changes, and locks Apply until the user decides.

**Architecture:** Pure helpers under `live/` hold the decisions. The dialog owns the state of the open cell. Each editor passes the stored value on open, reports every fresh read of that cell, and lets a helper judge what Apply means.

**Tech Stack:** TypeScript, Lit (Umbraco backoffice), vitest (node environment, pure modules only).

**Spec:** `docs/superpowers/specs/2026-12-25-scope-dialog-conflicts-design.md`

## Global Constraints

- No commits; everything stays in the working tree.
- Every new term exists in all 28 language files, on every version line.
- Paths below are relative to `src/Umbraco.Community.AdvancedPermissions.Client/src`.

## Review Focus

- Flagged cell opened again: its current stored value is unknown, so the first read is adopted without a false warning.
- Opening a cell while a save is in flight: must not open, or the user's own save looks like a colleague's.
- An edit applied while a background refresh is in flight: must be reconciled, not overwritten.
- "Use stored value" then Apply on a flagged cell: must clear the flag, not leave "stored: Deny, yours: Deny".
- Reapplying the old (frozen) value on a flagged cell: is an edit, and must be recorded.

### Task 1: Pure helpers

**Files:** create `live/open-cell.ts`, `live/open-cell.test.ts`, `utils/scope-dialog-state.ts`, `utils/scope-dialog-state.test.ts`; move `cellsEqual` into `live/conflict.ts` (as on v17) and drop the copies in `doc-type-concurrency.ts` and `pending-cells.ts`, tests included.

**Produces:**

- `interface OpenCell { stored: ReadonlyArray<CellEntry> | undefined; status: 'current' | 'changed' | 'keeping' }`
- `openCell(stored)`, `observeStored(cell, theirs)`, `acceptStored(cell)`, `keepMine(cell)` → `OpenCell`; `canApply(cell): boolean`
- `judgeApply({ applied, baseline, stored, flagged }): 'record' | 'drop' | 'resolve'`
- `scopeStateFromEntries(entries, { isVirtualRoot, nodeApplicable, descApplicable }): ScopeState`

- [x] Write failing tests for the behaviour list in the spec and the Review Focus lines; run `npx vitest run`; implement; run again.

### Task 2: The dialog

**Files:** `shared/components/uap-permission-scope-dialog.element.ts`, all of `localization/*.ts`, new `localization/scope-conflict-terms.test.ts`.

**Produces:** `open(stored?)`, `updateStored(theirs)`, and `uap-scope-apply` detail `{ entries, stored }`.
**Terms:** `scopeConflictTitle`, `scopeConflictStored`, `scopeConflictHint`, `scopeConflictUseStored`, `scopeConflictKeepMine`, `scopeConflictKeeping`.

- [x] Failing test that every language has the six terms, `%0%` in `Stored` and `Keeping`; add the terms.
- [x] Render the warning (`role="alert"`), lock Apply, describe the stored value with the existing preview wording.

### Task 3: The editors

**Files:** the four `*-editor-root.element.ts` files.

- [x] Do not open while `_saving`; pass the stored value on open (`undefined` for a flagged cell).
- [x] Report the fresh value of the open cell from the reconcile pass.
- [x] Apply through `judgeApply`; `resolve` drops the edit and its flag, then re-reads.
- [x] Permissions and Document Type editors: always reconcile on a live event and on discard; guard an empty tree; always clear the loader.
- [x] `npm run build`, `npm test`.

### Task 4: Verify v19 in a running backoffice

- [x] Each editor: open a cell, change it through the API, and check the warning, both choices, a second change, Cancel, and the saved result.

### Task 5: Port to v18, then v17

- [x] v18: apply the v19 patch in a worktree; build, test.
- [x] v17: port by hand (two editors, no library, dialog without `nodeApplicable`/`descApplicable`); build, test, check in a backoffice.
