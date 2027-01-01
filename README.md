![Advanced Permissions for Umbraco](https://raw.githubusercontent.com/Luuk1983/Umbraco.Community.AdvancedPermissions/main/src/Umbraco.Community.AdvancedPermissions/package_logo_128x128.png)

# Advanced Permissions for Umbraco

Fine-grained, explicit permission management for Umbraco user groups. Decide exactly who can do what, and where.

[![NuGet](https://img.shields.io/nuget/v/Umbraco.Community.AdvancedPermissions)](https://www.nuget.org/packages/Umbraco.Community.AdvancedPermissions) [![NuGet Downloads](https://img.shields.io/nuget/dt/Umbraco.Community.AdvancedPermissions)](https://www.nuget.org/packages/Umbraco.Community.AdvancedPermissions) [![License](https://img.shields.io/github/license/Luuk1983/Umbraco.Community.AdvancedPermissions)](https://github.com/Luuk1983/Umbraco.Community.AdvancedPermissions/blob/main/LICENSE)

---

## Features

Umbraco's built-in permissions cover the everyday cases well: you grant a user group a set of permissions, optionally override them per node, and those overrides inherit down the content tree. Advanced Permissions builds on that same model and adds finer-grained control for the situations that call for it. Here is what it adds on top of the defaults.

- **Override one permission, inherit the rest.** This is the big one. In Umbraco, the permissions you set on a node are all-or-nothing: they replace everything that node would otherwise inherit, so to change a single permission you have to restate every other permission you want to keep. Advanced Permissions treats each permission independently, so you can change just the one you care about on a node and let the others keep inheriting from above. You override exactly what you need and leave the rest untouched.

- **Say "no", not just "yes".** Built-in permissions are additive: you grant what a group may do. Advanced Permissions adds an explicit Deny, so you can actively revoke a permission, including one that was inherited from an ancestor.

- **Decide how far a rule reaches.** Every entry carries a scope: this node only, this node and its descendants, or descendants only. That means you can express patterns like "lock the branch root, but leave everything beneath it open" in a single entry.

- **Set a rule for everyone at once.** The All Users Group is a baseline that reaches every backoffice user, whatever groups they belong to. Pair it with a Deny and you can lock a critical node down across the board with one entry.

- **Decide which group wins, on purpose.** When a user belongs to several groups, those groups can disagree, and the normal priority order does not always land where you want. Priority Override is the deliberate escape hatch: flag the entry that should win, and it goes before the entries of the user's other groups at the same level, with no group restructuring required.

- **Control what can be created, and where.** Beyond Umbraco's static "allowed child types", you can decide per group which document types may be created at which nodes. The package filters the insert options users actually see, so editors only get the choices they are meant to have.

- **See exactly why a permission resolved the way it did.** The Access Viewer shows the effective permission for any user or group at any node, with a full reasoning chain: which group contributed, from which node, and whether it was explicit or inherited. Every result is fully explainable.

- **Know the moment something changes.** Every editor and viewer updates live when someone else saves a permission that affects what it's showing. A viewer just refreshes; an editor with unsaved changes is never silently overwritten, and never silently overwrites — see [Real-time updates](#real-time-updates) below.

- **Start exactly where you already are.** On first boot the package imports your existing user-group permissions, and seeds new groups automatically afterwards. Day one matches what you had before, so there is nothing to reconfigure by hand.

## Prerequisites

- Umbraco v17.4.0 or later
- .NET 10

## Installation

```bash
dotnet add package Umbraco.Community.AdvancedPermissions
```

The package auto-registers, so there is no setup code to write. On first boot it imports the permissions from your existing user groups, so your current security setup carries over automatically (see [First-time import](#first-time-import) below).

After installation, the Users section of the backoffice gains two new menu groups in the sidebar:

- **Editors**: Content Permissions Editor and Document Type Permissions Editor
- **Viewers**: Access Viewer and Insert Options Viewer

![Advanced Permissions menu groups in the sidebar of the Users section](https://raw.githubusercontent.com/Luuk1983/Umbraco.Community.AdvancedPermissions/main/docs/screenshots/advanced-permissions_menu.jpg)

You still create and manage your user groups in Umbraco exactly as you do today. The only change is where document permissions are edited: in each user group's editor, the native Documents permissions panel is replaced with a short message pointing you to the Content Permissions Editor, where that editing now lives.

![Native Documents permissions panel in the user group editor, replaced with a link to the Content Permissions Editor](https://raw.githubusercontent.com/Luuk1983/Umbraco.Community.AdvancedPermissions/main/docs/screenshots/replaced_permissions_panel.jpg)

No further configuration is required. The package works out of the box, using the same set of permissions as Umbraco itself.

## How It Works

### First-time import

The first time the package boots, it imports the permissions from your existing user groups so nothing has to be set up from scratch:

- User Group-level defaults become entries in the Default permissions (the virtual root that applies to all content).
- Per-node granular permissions become node-level entries, with matching Deny entries for any defaults that the granular set was overriding.

Your existing permissions carry over, so nothing needs reconfiguring after install. From this point on, document permissions are managed in Advanced Permissions, and any new user group you create in Umbraco is imported into it automatically.

### Content Permissions Editor

Pick a user group, browse the content tree, and manage all of its permission entries in one place. For each node and permission you can set Allow, Deny, or leave it unset (inherit). The Default permissions set a baseline for all content, and the Granular permissions show the content tree, with at a glance what is set on each node. The Default permissions also decide what a group may do at the top of the content tree and in its recycle bin, where there is no node to set an entry on: creating, moving, copying, publishing or sorting at the top level needs that permission in the Default permissions, emptying the bin or deleting from it permanently needs Delete, and restoring needs Move.

![Content Permissions Editor: the default and granular permissions of a user group](https://raw.githubusercontent.com/Luuk1983/Umbraco.Community.AdvancedPermissions/main/docs/screenshots/permissions_editor.jpg)

Clicking a node opens all its permissions in a sidebar; clicking a cell goes straight to that permission. There you choose the state for this node and, if it should differ, a separate state for its descendants. Every permission is explained, and the list at the top of the sidebar shows what the table will show. This is how you express patterns like "deny on the branch root, allow everywhere below" without touching any other permission. A dash means nothing is set on that node, so it follows the nodes above it. The "Only nodes with rules" switch narrows the tree down to the nodes where something is set.

![The sidebar with all permissions of a node: Allow, Deny or Not set for this node and, if different, for its descendants](https://raw.githubusercontent.com/Luuk1983/Umbraco.Community.AdvancedPermissions/main/docs/screenshots/verb_permissions_editor.jpg)

A rule can also be limited to one page type (a document type). For example: the news team may update the News items below Newsroom, but not the other pages there. Or: nobody deletes a Homepage, set once in the Default permissions, also for homepages you make later. Use "Add page type" in the sidebar. Such a rule is about the descendants of the node it is set on, and a rule on a node itself always goes before it. The help inside the backoffice explains the order and the limits.

### Access Viewer

The Access Viewer answers "what can this user (or group) actually do here?". Pick a user or a user group, choose a node, and see whether each permission is allowed or denied.

![Access Viewer: effective permissions for a user or user group at a node](https://raw.githubusercontent.com/Luuk1983/Umbraco.Community.AdvancedPermissions/main/docs/screenshots/access_viewer.jpg)

Click any result to open its reasoning chain, a full explanation of how the permission was determined: which user group contributed, from which node, and whether it was set explicitly or inherited. When a priority override changed the outcome, the dialog shows what the result would have been without it.

![Reasoning chain detail: how a permission was resolved, with contributing user group, source node, and explicit/inherited state](https://raw.githubusercontent.com/Luuk1983/Umbraco.Community.AdvancedPermissions/main/docs/screenshots/verb_access_viewer.jpg)

### Document Type Permissions Editor

In Umbraco, when an editor adds content they choose from a list of document types allowed under the selected parent node. This list, the node's insert options, comes from the parent document type's configuration (its allowed child node types) and is the same for everyone: if a type is allowed under a node, every user who can create content there sees it. There is no built-in way to say that one user group may create a given type at a node while another may not.

This editor adds exactly that. Pick a user group and a document type, then walk the content tree setting Allow or Deny for that combination, with the same scope control as content permissions. A document type here means what it does everywhere else in the content section: the kind of page or content item an editor can add, such as a Landing Page, Blog Post, or News Item. Only full document types can be selected; element types are excluded, since they are building blocks used inside other content rather than pages an editor creates.

It works by filtering those insert options rather than replacing them. Umbraco still decides which document types are valid children of a node; the package then filters out of the Create menu the document types a group is not allowed to create. This only ever narrows the list. An Allow does not add a document type to the Create menu, it only keeps a type Umbraco already permits there. If a type is not a valid insert option on a node to begin with, no Allow will make it appear. So use Deny to take options away, and leave Allow (or inherit) for the options you want to keep.

For example, suppose your Blog folder allows both Blog Post and Landing Page as children. You want the Authors group to add blog posts there but never landing pages, while editors keep both. Deny Landing Page for Authors on the Blog folder: authors then see only Blog Post in the Create menu there, and editors are unaffected.

A document type defaults to Allow, the opposite of content permissions: it stays creatable everywhere Umbraco allows it until you narrow it with a Deny. The Default permissions set that baseline.

![Document Type Permissions Editor: choose a user group and document type, then set where it can be created](https://raw.githubusercontent.com/Luuk1983/Umbraco.Community.AdvancedPermissions/main/docs/screenshots/doc_type_permissions_editor.jpg)

### Insert Options Viewer

The counterpart audit screen. Pick a user or user group, then pick a document type, and the content tree shows, node by node, whether they can create that type there. For the chosen document type, each node resolves to one of three states:

- **Allow**: this type can be created at this node.
- **Deny**: this type is not allowed at this node.
- **N/A**: the type is not an insert option on this node in Umbraco itself (a structural rule, independent of these permissions).

As in the Access Viewer, click a cell for the full reasoning behind the result.

![Insert Options Viewer: which document types a user or group can create at a node](https://raw.githubusercontent.com/Luuk1983/Umbraco.Community.AdvancedPermissions/main/docs/screenshots/insert_options_viewer.jpg)

### Real-time updates

Every editor and viewer reacts immediately when someone else saves a permission that affects what it's currently showing — no manual refresh required.

- **Viewers** (Access Viewer, Insert Options Viewer) and a **clean editor** refresh themselves silently and show an "Updated just now" pill. They have nothing of yours to lose, so they never ask.
- An **editor holding unsaved changes** is never silently overwritten. It refetches, works out which of your changes collide with what is stored now, and flags only those cells with an outline. A banner offers **Load stored values** (resolves just the flagged cells, leaving your other edits untouched) or **Keep my changes** (dismisses the banner and keeps your work on screen — this does not mean your changes have won; saving will still ask you to confirm before overwriting anything).
- **Saving is checked on the server too**, not only warned about on screen. If the stored values moved since you last read them, the save is refused and a dialog names exactly what would be lost, letting you cancel, load the stored values, or overwrite anyway.

**Load-balancing limitation:** this rides Umbraco's own server-events hub, which has no distributed backplane configured. In a load-balanced deployment, only clients connected to the *same server* as the one that saved the change receive the live update — clients on other servers won't see it until they otherwise refetch. This is the same limitation the package's in-memory permission cache already has, so it isn't a new failure mode, but it's worth knowing before you meet it in production and assume the feature is broken.

### How conflicts are resolved

When the package decides whether a user has a given permission on a node, it gathers every applicable entry from every group the user belongs to (including the All Users Group) and respects each entry's scope. An entry set directly on the node counts as explicit; a value that comes from an ancestor or the default baseline counts as inherited. It then applies this order of precedence, highest first:

1. **Explicit Deny** overrides everything else.
2. **Explicit Allow** overrides any inherited permission.
3. **Inherited Deny** overrides an inherited Allow.
4. **Inherited Allow**.

On the same node or closer to the page, a rule for one page type goes before a rule for all page types, also one of another user group. Anything set on the node itself still goes before it.

If no entry applies anywhere up the tree, the default is Deny for content permissions (Allow for insert options).

A couple of concrete examples:

**Example 1: Lock a node against deletion.**
You have a critical landing page and want to make sure nobody deletes it. Add a single entry: All Users Group, Deny, Delete, scope "This Node Only". It does not matter which groups a user belongs to, what those groups inherit from ancestors, or whether any of them have an explicit Allow for Delete on this node. The Deny wins. The only way to lift it is to edit that entry, or to set a priority override on the same node (explained next).

**Example 2: Carve out an exception to a broad Allow.**
The "Editors" group has Allow for Publish on the Home node with scope "This Node and Descendants", so editors can publish anywhere under Home. You want to remove that for the Press Releases branch but keep every other permission. In the built-in system you would have to redeclare every permission you want to keep on Press Releases so that Publish falls out of the list. Here, one Deny entry for Publish on Press Releases does it, and every other inherited permission stays exactly as it was.

### Priority Override

There is one deliberate exception to the order above. When a user belongs to several user groups, those groups can give conflicting answers for the same node and permission, and the default order does not always land where you want. Priority Override lets you step in and decide which entry wins.

You set it next to the Allow/Deny choice in every editor. When an entry is flagged, it goes before the entries of the user's other groups for that node and permission. It only does so among entries at the same level: an entry set on the node itself still goes before an inherited one, flagged or not. Use it sparingly: it is an escape hatch, not an everyday tool.

![Priority Override: click the flag next to a choice, here Deny for Publish](https://raw.githubusercontent.com/Luuk1983/Umbraco.Community.AdvancedPermissions/main/docs/screenshots/priority_override.jpg)

The Access Viewer makes overrides visible. When one changed the outcome, the reasoning chain says "Priority override changed the result" and shows what the result would have been without it.

![Access Viewer reasoning showing a priority override that changed the result](https://raw.githubusercontent.com/Luuk1983/Umbraco.Community.AdvancedPermissions/main/docs/screenshots/priority_override_reasoning.jpg)

## Roadmap

These are planned directions, not commitments and in no particular order. Feedback and contributions are very welcome, and they help shape what comes next.

- **Media permissions**: extend the same model to the media tree, so media nodes get the same Allow/Deny, scope, and reasoning controls as content.
- **Delete and move permissions for document types**: extend type-based control beyond creation, so a user group can be allowed or denied deleting or moving content of a given document type.
- **Insert options for blocks**: bring the same per-group control to block editors, deciding which block types a group can add in Block List and Block Grid properties.
- **A full-access "god" group**: an optional user or user group that bypasses the permission system entirely and is always allowed, even over an effective Deny, for trusted administrators.
- **Performance improvements**: extend client-side caching of resolved permissions, kept fresh through live updates such as webhooks or SignalR.
- **Build on Umbraco core changes**: adopt improvements made to Umbraco itself, based on feedback from this project, to simplify the integration once they ship.

Have an idea? [Open an issue](https://github.com/Luuk1983/Umbraco.Community.AdvancedPermissions/issues) and let's talk about it.

## Documentation

In-depth help is available both inside the backoffice (a description bar and a help modal on each editor/viewer) and as Markdown you can read here:

- [Permission concepts](src/Umbraco.Community.AdvancedPermissions.Client/help-docs/en/concepts.md) — Allow/Deny, scope, inheritance, the All Users Group, and Priority Override.

**Editors**

- [Content Permissions Editor](src/Umbraco.Community.AdvancedPermissions.Client/help-docs/en/content-permissions.md)
- [Document Type Permissions Editor](src/Umbraco.Community.AdvancedPermissions.Client/help-docs/en/doc-type-permissions.md)

**Viewers**

- [Access Viewer](src/Umbraco.Community.AdvancedPermissions.Client/help-docs/en/access-viewer.md)
- [Insert Options Viewer](src/Umbraco.Community.AdvancedPermissions.Client/help-docs/en/insert-options-viewer.md)

Dutch translations live alongside, under `help-docs/nl/`. These files are the single source of truth for both the in-app help and this documentation.

## Feedback

Found a bug or have a feature request? Please [open an issue](https://github.com/Luuk1983/Umbraco.Community.AdvancedPermissions/issues) on GitHub.

## License

This project is licensed under the [MIT License](LICENSE).
