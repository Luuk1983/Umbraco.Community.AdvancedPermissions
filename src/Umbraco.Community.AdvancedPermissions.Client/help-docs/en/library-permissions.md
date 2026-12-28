# Library Permissions Editor

Manage Allow/Deny permissions per user group across the Library tree.

## What it's for

The Library holds reusable items (folders and elements) that live outside the main content tree. This editor controls, per user group, what each group may do to those items — Read, Create, Update, Delete, Publish, Unpublish, Duplicate, Move and Rollback — node by node.

It works exactly like the Content Permissions Editor: the same Allow/Deny states, the same inheritance down the tree, and the same scope options.

## How to use it

1. **Pick a user group** from the toolbar.
2. **Look at the two boxes.** The **Default permissions** set a baseline for everything. The **Granular permissions** show the Library tree, with what is set on each folder and item.
3. **Click a folder or an item** to open all its permissions in a sidebar. Click a cell instead to go straight to that permission.
4. **Choose Allow, Deny or Not set** for each permission. For a folder, "Descendants" covers everything inside it, and stands at "Same as this node"; only choose something there if it has to differ. The **Priority Override** button below a choice lets it go before the user's other groups.
5. **Check the result** in the list at the top of the sidebar. It shows the same blocks as the table, and changes along with your choices.
6. **Apply**, and **Save** when you are done with all items.

## Good to know

- **The question mark** next to a permission explains what it lets somebody do.
- **A dash** means nothing is set there. The node follows the nodes above it, and finally the Default permissions. Click it to set the permission on this node.
- **Only nodes with rules** narrows the tree down to the folders and items where something is set. The grey folders only show where they are; click one to give it permissions too. **Add rule** lets you pick any other folder or item.
- A hatched **N/A** cell means the permission doesn't apply to that kind of item. "Create" has no meaning on a single item (it can't contain other items), and item-only actions (Publish, Unpublish, Duplicate, Rollback) don't apply to a folder itself — only to the items inside it.
- **Transfer to Library** (moving a block from a document into the Library) needs both **Create** and **Publish** on the folder it goes to, or in the Default permissions for the Library root. A folder that allows only one of the two can't be chosen. A block with fields shared across languages also needs the user group setting **Allow editing shared content** (see **Concepts**).

See the **Concepts** tab for Allow/Deny, scope, the Default permissions, the All Users Group, and Priority Override.
