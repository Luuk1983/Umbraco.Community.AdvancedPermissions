# Library Permissions Editor

Manage Allow/Deny permissions per user group across the Library tree.

## What it's for

The Library holds reusable items (folders and elements) that live outside the main content tree. This editor controls, per user group, what each group may do to those items — Read, Create, Update, Delete, Publish, Unpublish, Duplicate, Move and Rollback — node by node.

It works exactly like the content Permissions Editor: the same Allow/Deny states, the same inheritance down the tree, and the same scope options.

## How to use it

1. **Pick a user group** from the toolbar.
2. **Browse the Library tree.** The Default permissions have their own block above the tree and set a baseline for everything; the tree shows your folders and items.
3. **Click a folder or an item** to open all its permissions in a sidebar. Click a cell instead to go straight to that permission.
4. **Choose Allow, Deny or Not set** for each permission. For a folder, "Items inside" follows "This item" until you choose something else there. The flag next to a choice makes it a Priority Override.
5. **Apply**, and **Save** when you are done with all items.

## Good to know

- **A row without cells** is an item without permissions of its own. It follows the folders above it. Point at the row to see the cells faintly, or click it to add permissions.
- **Only items with rules** narrows the tree down to the items where something is set. The grey folders only show where they are; click one to give it permissions too. **Add rule** lets you pick any other folder or item.
- A hatched **N/A** cell means the permission doesn't apply to that kind of item. "Create" has no meaning on a single item (it can't contain other items), and item-only actions (Publish, Unpublish, Duplicate, Rollback) don't apply to a folder itself — only to the items inside it.
- **Transfer to Library** (moving a block from a document into the Library) needs both **Create** and **Publish** on the folder it goes to, or in the Default permissions for the Library root. A folder that allows only one of the two can't be chosen. A block with fields shared across languages also needs the user group setting **Allow editing shared content** (see **Concepts**).

See the **Concepts** tab for Allow/Deny, scope, the Default permissions, the All Users Group, and Priority Override.
