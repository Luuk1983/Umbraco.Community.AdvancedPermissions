# Create Menu Filter Editor

Filter which page types a user group finds in Umbraco's Create menu, and where.

## What it's for

Umbraco decides which document types can be created below a page. That list is the same for everyone. Here you filter it for a user group: **Deny** takes a type out, **Allow** keeps it in. A page type is what Umbraco calls a **document type**.

It is a **filter, not a permission**:

- Without rules, everything Umbraco allows is in the Create menu.
- A filter never adds a type that Umbraco doesn't allow on that page.
- A filter doesn't give the Create permission. That is set in the Content Permissions Editor. Without it there is no Create menu at all.

## The default behaviour

The **default behaviour** decides about every page type without a rule of its own, also types that are added to the site later. Nothing set means Allow.

For example, **only News items below Newsroom**:

1. Open Newsroom and set the default behaviour to **Deny**.
2. Click **Add page type**, pick News item, and set it to **Allow**.

There is no need to deny every other type one by one, and a new type stays out of the menu by itself.

## How to use it

1. **Pick a user group** from the toolbar.
2. **Look at the two boxes.** **Whole site** has the rules for the Create menu of every page and of the top level. **Per page** shows the content tree, with what is set on each page.
3. **Click a page** to open its rules in a sidebar. Click a rule to go straight to it.
4. **Choose Allow, Deny or Not set** for the default behaviour and for each page type. **This node** is the Create menu of the page itself, **Descendants** the menus of the pages below it.
5. **Apply**, and **Save** when you are done with all pages.

## Which rule counts

**Within one user group** the closest rule counts: first the page itself, then the pages above it, and finally the whole site. On one page, a rule for the page type goes before the default behaviour. So a default behaviour of Deny on a page also hides a type that was allowed higher up.

**Between the groups of a user:**

- A rule on the page itself goes before inherited ones.
- On the same page or closer to it, a rule for one page type goes before the default behaviour of another group. Two groups that each have their own list on Newsroom therefore add up: who is in both gets both lists.
- Otherwise Deny goes before Allow.
- A group without rules brings nothing back that another group denies.

**All Users** counts for everybody. Set its default behaviour for the whole site to Deny, and give each group the types it needs.

## What to keep in mind

- **Moving, copying and restoring are filtered too.** Umbraco checks the same list when somebody moves or copies a page to another place, or restores one from the recycle bin. A default behaviour of Deny on Newsroom therefore also stops moving other types there. Pages that are there already can still be edited and sorted.
- **An older version of this package** doesn't know the default behaviour. Everything it hides can be created again there.

## Good to know

- **A dash** means nothing is set on that page: it follows the pages above it, and finally the rules for the whole site.
- **You can deny a type on a page where it isn't possible.** Rules go for the descendants too, and it may be possible there. The **Create Menu Filter Viewer** shows what is in the menu of each page.
- **Add page type** offers the types that can be created somewhere on the site.
- **Only nodes with rules** narrows the tree down to the pages where something is set. **Add rule** lets you pick any other page.
- **Remove all rules here**, at the bottom of the sidebar, takes away everything that is set on that page.

See the **Concepts** tab for Allow/Deny, the default behaviour, the All Users Group, and Priority Override.
