# Content Permissions Editor

Manage all of a user group's permission entries across the content tree in one place.

## What it's for

Decide exactly what each user group may do on each content node — and how far each rule reaches — without the all-or-nothing limitation of Umbraco's built-in permissions.

## How to use it

1. **Pick a user group** from the toolbar.
2. **Browse the content tree.** The Default permissions have their own block above the tree and set a baseline for all content; the tree shows which nodes have entries defined.
3. **Click a page** to open all its permissions in a sidebar. Click a cell instead to go straight to that permission.
4. **Choose Allow, Deny or Not set** for each permission. "Pages below" follows "This page" until you choose something else there. The flag next to a choice makes it a Priority Override.
5. **Apply**, and **Save** when you are done with all pages.

## Good to know

- **A row without cells** is a page without permissions of its own. It follows the pages above it. Point at the row to see the cells faintly, or click it to add permissions.
- **Only pages with rules** narrows the tree down to the pages where something is set. The grey pages only show where they are; click one to give it permissions too. **Add rule** lets you pick any other page.
- **Remove all permissions of this page**, at the bottom of the sidebar, takes everything away that is set on that page. The page then follows the pages above it again.

See the **Concepts** tab for Allow/Deny, scope, the Default permissions, the All Users Group, and Priority Override.

## Examples

**Lock a node against deletion.** Add one entry: All Users Group, Deny, Delete, scope "This Node Only". The Deny wins for everyone, whatever groups they belong to.

**Carve out an exception to a broad Allow.** Editors have Allow for Publish on Home with scope "This Node and Descendants". To stop publishing under the Press Releases branch while keeping every other permission, add a single Deny for Publish on Press Releases.
