# Content Permissions Editor

Manage all of a user group's permission entries across the content tree in one place.

## What it's for

Decide exactly what each user group may do on each content node — and how far each rule reaches — without the all-or-nothing limitation of Umbraco's built-in permissions.

## How to use it

1. **Pick a user group** from the toolbar.
2. **Look at the two boxes.** The **Default permissions** set a baseline for all content. The **Granular permissions** show the content tree, with what is set on each page.
3. **Click a page** to open all its permissions in a sidebar. Click a cell instead to go straight to that permission.
4. **Choose Allow, Deny or Not set** for each permission under "This page". "Pages below" stands at "Same as this page"; only choose something there if it has to differ. The flag next to a choice makes it a Priority Override.
5. **Check the result.** Every permission shows the block the table will show, and a sentence that says what your choice does.
6. **Apply**, and **Save** when you are done with all pages.

## Good to know

- **The question mark** next to a permission explains what it lets somebody do.
- **A dash** means nothing is set there. The page follows the pages above it, and finally the Default permissions. Click it to set the permission on this page.
- **Only pages with rules** narrows the tree down to the pages where something is set. The grey pages only show where they are; click one to give it permissions too. **Add rule** lets you pick any other page.
- **Remove all permissions of this page**, at the bottom of the sidebar, takes everything away that is set on that page. The page then follows the pages above it again. The Default permissions don't have this button: set a permission there to "Not set" instead.

See the **Concepts** tab for Allow/Deny, scope, the Default permissions, the All Users Group, and Priority Override.

## Examples

**Lock a node against deletion.** Pick the All Users Group, open the page, and set Delete to Deny under "This page" and to Not set under "Pages below". The Deny wins for everyone, whatever groups they belong to. Only a Priority Override on the same page can lift it.

**Carve out an exception to a broad Allow.** Editors have Allow for Publish on Home, and the pages below it have the same. To stop publishing in the Press Releases branch while keeping every other permission, set only Publish to Deny on Press Releases.

## Real-time updates

While you're editing, changes saved elsewhere are pushed to this screen live.

- A cell gets an **outline** when it's been changed by someone else since you loaded it. A banner names how many cells collided.
- **Load stored values** replaces only the outlined cells with what's stored now — everything else you've changed is left alone.
- **Keep my changes** dismisses the banner and keeps your edits on screen, but it doesn't mean your changes have won: the stored values are unchanged, and saving will still ask you to confirm before overwriting them.
