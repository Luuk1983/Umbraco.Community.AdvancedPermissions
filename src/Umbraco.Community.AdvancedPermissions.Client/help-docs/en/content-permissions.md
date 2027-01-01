# Content Permissions Editor

Manage all of a user group's permission entries across the content tree in one place.

## What it's for

Decide exactly what each user group may do on each content node — and how far each rule reaches — without the all-or-nothing limitation of Umbraco's built-in permissions.

## How to use it

1. **Pick a user group** from the toolbar.
2. **Look at the two boxes.** The **Default permissions** set a baseline for all content. The **Granular permissions** show the content tree, with what is set on each node.
3. **Click a node** to open all its permissions in a sidebar. Click a cell instead to go straight to that permission.
4. **Choose Allow, Deny or Not set** for each permission under "This node". "Descendants" covers everything beneath it, and stands at "Same as this node"; only choose something there if it has to differ. The **Priority Override** button below a choice lets it go before the user's other groups.
5. **Check the result** in the list at the top of the sidebar. It shows the same blocks as the table, and changes along with your choices.
6. **Apply**, and **Save** when you are done with all nodes.

## Rules for one page type

A rule normally counts for all page types. You can also make a rule for one type: "the news team may update the News items below Newsroom, but not the other pages there". A page type is what Umbraco calls a **document type**.

1. **Open the page above the pages you mean**, or the Default permissions to cover the whole site.
2. **Click "Add page type"** and pick the type. The rule gets its own row in the list at the top of the sidebar.
3. **Choose Allow, Deny or Not set** for each permission, and Apply.

In the table the rule has its own row below the node. The column **Applies to** says which rule is for "All page types" and which is for "Only News item". The left half of its cells shows N/A, because the rule doesn't count for the node itself.

- **It is about the descendants.** A type rule on Newsroom counts for every News item beneath it, however deep, and for new ones. It never counts for Newsroom itself, even if that is a News item too. In the Default permissions it covers every page of that type.
- **Within one user group the closest rule goes first,** as always. If one node has both kinds, the rule for the page type goes before the one for all page types. So a rule for all page types on a node in between goes before a type rule higher up.
- **Between user groups the type rule goes first too,** but not from further away. On the same node or closer to the page, a rule for one page type goes before a rule for all page types, also one of another user group. For example: nobody may delete on Home, and one group may delete News items there. Then that group can delete the News items below Home, and nothing else.
- **A rule on a node itself always goes before a type rule,** also when the type rule has Priority Override. See the Homepage example below.
- **"Not set" in a type rule** means there is no rule for that type here: those pages follow the rule for all page types.
- **Create** means: create new pages *below* a page of that type. Which types somebody may create is set in the Document Type Permissions Editor.
- **Sort** can't be limited to a page type. Umbraco checks it for all pages being sorted and for the page above them.
- **An Allow for a type adds nothing** if the group already has that permission for all page types. The exception is a Deny for all page types of another group of the user: the Allow for the type goes before it when it is on the same node or closer to the page.
- **To remove a type rule,** open it and use the button at the bottom of the sidebar, such as "Remove the rule for News item". On a node with type rules, "Remove the rule for all page types" only removes the general rule.

What to keep in mind, because of how Umbraco checks permissions:

- **Save and publish on a new page** checks Publish on the page *above* it. Somebody who may only publish News items has to save first, and then publish. A Deny on Publish for a page type does count for new pages: "Save and publish" is greyed out.
- **Deleting a page also deletes the pages below it.** Umbraco only checks the page being deleted. A Deny on Delete for Homepage doesn't protect a homepage when somebody deletes the page above it.
- **Read for one page type** doesn't help when a page above it is hidden: the user can't browse to it.

**Before you upgrade to Umbraco 18 or 19,** make sure you install version 18.4.0, 19.1.0 or later of this package there. Older versions keep the rules for a page type but ignore them, so somebody who was denied something by such a rule may then be allowed to do it. The same goes for going back to an older version on Umbraco 17.

## Good to know

- **The question mark** next to a permission explains what it lets somebody do.
- **A dash** means nothing is set there. The node follows the nodes above it, and finally the Default permissions. Click it to set the permission on this node.
- **Only nodes with rules** narrows the tree down to the nodes where something is set. The grey nodes only show where they are; click one to give it permissions too. **Add rule** lets you pick any other node.
- **Remove all permissions of this node**, at the bottom of the sidebar, takes everything away that is set on that node. The node then follows the nodes above it again. The Default permissions don't have this button: set a permission there to "Not set" instead.

See the **Concepts** tab for Allow/Deny, scope, the Default permissions, the All Users Group, and Priority Override.

## Examples

**Nobody deletes a homepage.** Pick the All Users Group, open the Default permissions, click "Add page type" and pick Homepage. Set Delete to Deny. This also covers homepages you make later, and it goes before every Allow that another group inherits, unless that one has Priority Override.

It gives way to an Allow for Delete that a group has on a homepage itself, which is common on sites with several homepages. There are two ways to close that gap:

- On that homepage, set the group's Allow to "Descendants" only: "This node" to Not set, "Descendants" to Allow.
- Or set Delete to Deny with Priority Override on that homepage itself, for the All Users Group. You have to do this on each homepage.

**Lock a node against deletion.** Pick the All Users Group, open the node, and set Delete to Deny under "This node" and to Not set under "Descendants". The Deny wins for everyone, whatever groups they belong to. Only a Priority Override on the same node can lift it.

**Carve out an exception to a broad Allow.** Editors have Allow for Publish on Home, and its descendants have the same. To stop publishing in the Press Releases branch while keeping every other permission, set only Publish to Deny on Press Releases.

## Real-time updates

While you're editing, changes saved elsewhere are pushed to this screen live.

- A cell gets an **outline** when it's been changed by someone else since you loaded it. A banner names how many cells collided.
- **Load stored values** replaces only the outlined cells with what's stored now — everything else you've changed is left alone.
- **Keep my changes** dismisses the banner and keeps your edits on screen, but it doesn't mean your changes have won: the stored values are unchanged, and saving will still ask you to confirm before overwriting them.
