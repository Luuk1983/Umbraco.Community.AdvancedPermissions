# Create Menu Filter Viewer

See which page types a user or user group finds in the Create menu of each page, and why.

## What it's for

This is the read-only companion to the Create Menu Filter Editor. It shows the result of everything that plays a part: what Umbraco allows on a page, the Create permission, and the filter of every group the user belongs to.

Use it to answer "why can this editor add a News item here but not there?" without changing anything.

## How to use it

1. **Pick a user or a user group** from the toolbar.
2. **Browse the content tree.** For each page you see the page types in its Create menu, and then the ones the filter takes out, crossed out. The first row is the top level, where no page is.
3. **Click a page type** to see why: which group has the deciding rule, on which page, and whether it is a rule for that type or the default behaviour.
4. **Narrow it down** to one or more page types with the button next to the user or user group.

## Good to know

- Page types that Umbraco doesn't allow on a page are left out.
- **No Create permission here** means that the user or group can't create anything below that page, whatever the filter says. Click it to see where that comes from.
- In the explanation, the star marks the rule that decided.
- **With a user group selected, All Users counts as well,** for the page types and for the Create permission, because everybody in the group is one of All Users. The Content Access Viewer leaves All Users out for a user group. So the two can differ about Create. Pick a user to see the real result of all their groups.
- Creating below a page needs access to that page. Rows outside the subject's start nodes show one **blocked** cell; the start-node card under the picker shows which start nodes apply and who set them.

See the **Concepts** tab for how conflicts are resolved.
