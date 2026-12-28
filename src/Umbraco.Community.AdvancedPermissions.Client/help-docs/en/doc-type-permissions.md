# Document Type Permissions Editor

Decide which document types a user group is allowed to create, and where in the content tree.

## What it's for

Umbraco lets you set the allowed child types of a document type, but that choice is the same for everyone. This editor goes further: it controls *per user group* whether a document type can be created under a node. So you can let one group add "News Article" pages under a section while another group can't — without changing the document type itself.

Creating is allowed by default (wherever Umbraco's own allowed-child-types permit it). You use this editor to add **Allow** or **Deny** rules that narrow or widen that for a specific group.

## How to use it

1. **Pick a user group** and **pick a document type** from the toolbar. Both are required before the table loads.
2. **Look at the two boxes.** The **Default permissions** set a baseline for the whole site. The **Granular permissions** show the content tree, with what is set on each page.
3. **Click a cell** in the Insert column to open the scope dialog.
4. **Choose Allow, Deny, or Not set** for this node — and, if descendants should differ, set a separate state for them. Optionally flag Priority Override.
5. **Save** your changes.

## Good to know

- **A dash** means nothing is set on that page: it follows the pages above it, and finally the Default permissions.
- This editor doesn't show whether Umbraco itself allows the document type below a page. The **Insert Options Viewer** does.
- Because creating is allowed by default, you usually add **Deny** to lock specific types down. An **Allow** only ever keeps (or, with Priority Override, wins back) a type Umbraco already allows there — it can't add a type that isn't a valid child in the first place.

See the **Concepts** tab for Allow/Deny, scope, the Default permissions, the All Users Group, and Priority Override.

## Real-time updates

While you're editing, changes saved elsewhere are pushed to this screen live.

- A cell gets an **outline** when it's been changed by someone else since you loaded it. A banner names how many cells collided.
- **Load stored values** replaces only the outlined cells with what's stored now — everything else you've changed is left alone.
- **Keep my changes** dismisses the banner and keeps your edits on screen, but it doesn't mean your changes have won: the stored values are unchanged, and saving will still ask you to confirm before overwriting them.
