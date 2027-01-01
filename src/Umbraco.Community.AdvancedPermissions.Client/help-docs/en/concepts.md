# Permission concepts

Advanced Permissions builds on Umbraco's own permission model and adds finer-grained control. This page explains the core concepts shared by every editor and viewer.

<a id="allow-deny"></a>
## Allow, Deny and inherit

Every permission entry is either **Allow** or **Deny**. There is no separate "inherit" value: a permission you leave **unset** simply has no entry, and the node inherits whatever applies from its nearest ancestor (or the Default permissions).

- **Allow** grants the permission.
- **Deny** actively revokes it — including a permission inherited from an ancestor.
- **Unset (inherit)** keeps whatever the node would otherwise inherit.

Unlike Umbraco's built-in permissions, each permission is independent: you can override just one on a node and let the rest keep inheriting.

<a id="scope"></a>
## Scope

Every entry carries a **scope** that controls how far it reaches:

- **This Node Only** — applies to the node itself, not its children.
- **This Node and Descendants** — applies to the node and everything beneath it.
- **Descendants Only** — applies to the children but not the node itself.

In the Content and Library Permissions Editors you set this with two columns: **This node** and **Descendants**. "Same as this node" is one entry for both. If the two differ, each side gets an entry of its own.

This lets you express patterns like "lock the branch root, but leave everything beneath it open".

<a id="page-types"></a>
## Rules for one page type

In the Content Permissions Editor a rule can also be limited to one **page type**, which is what Umbraco calls a document type. Such a rule is about the descendants of that type, however deep, or about the whole site when it is set in the Default permissions. It never counts for the node it is set on.

For the pages it reaches, it is an **inherited** entry like any other. The closest entry of a group counts, and on the same node the rule for the page type goes before the rule for all page types.

Between user groups it is a level of its own too. On the same node or closer to the page, a rule for one page type goes before a rule for all page types, also one of another user group. For example: nobody may delete on Home, and one group may delete News items there. Then that group can delete the News items below Home, and nothing else.

In the create menu filter every rule is for one page type, except the default behaviour. The same order counts there: on the same node or closer to the page, a rule for one page type goes before a default behaviour, also one of another user group.

<a id="default-row"></a>
## The Default permissions

The **Default permissions** have their own box in the Content and Library Permissions editors, above the **Granular permissions**, which are the ones set on a page or item. The Default permissions set a baseline: an entry here applies everywhere, unless a more specific entry overrides it.

They also cover the places that have no node to set an entry on: the top of the content tree and the Library, and their recycle bins. Creating, moving, copying, publishing or sorting at the top level needs that permission in the Default permissions. Emptying a recycle bin or deleting from it permanently needs **Delete**; restoring an item needs **Move**, plus **Read** to look up where it came from. Start nodes are still checked first.

<a id="default-behaviour"></a>
## The default behaviour of the create menu

The Create Menu Filter Editor has no Default permissions, because a filter gives no permissions. It has rules for the **whole site**, and a **default behaviour**: Allow or Deny for every page type without a rule of its own, also types that are added later.

It can be set for the whole site and per page, like a rule for a page type. Nothing set means Allow. Within a group the closest rule counts, and on one page a rule for the page type goes before the default behaviour. "Only News items below Newsroom" is the default behaviour Deny on Newsroom, with Allow for News item.

<a id="all-users"></a>
## The All Users Group

The **All Users Group** is a baseline that reaches every backoffice user, whatever groups they belong to. Pair it with a Deny to lock a node down across the board with a single entry: a Deny on the node itself goes before every other group's entry, except one with Priority Override on that same node. A Deny that is only inherited, or set in the Default permissions, gives way to an Allow set on the node itself. It also gives way to an Allow for one page type of another group, if that is set on the same node or closer to the page.

<a id="priority-override"></a>
## Priority Override

When a user belongs to several groups, those groups can disagree, and the normal order does not always land where you want. **Priority Override** is the deliberate escape hatch: flag the entry that should win, and it goes before the entries of the user's other groups. It only does so among entries at the same level: an entry set on the node itself still goes before an inherited one, flagged or not. Use it sparingly.

<a id="resolution"></a>
## How conflicts are resolved

When deciding whether a user has a permission on a node, the package gathers every applicable entry from every group the user belongs to (including the All Users Group), respects each entry's scope, and applies this order, highest first:

1. **Explicit Deny** overrides everything else.
2. **Explicit Allow** overrides any inherited permission.
3. **Inherited Deny** overrides an inherited Allow.
4. **Inherited Allow**.

On the same node or closer to the page, a rule for one page type goes before a rule for all page types, also one of another user group. In the create menu filter, the default behaviour is the rule for all page types.

In the Content Permissions Editor a rule for one page type is always inherited, so anything set on the node itself goes before it.

If no entry applies anywhere up the tree, the default is **Deny** for content permissions (**Allow** for the create menu and the Library element types). An entry with Priority Override goes before the others at its own level: before every other explicit entry when it is set on the node itself, and before every other inherited entry when it is inherited. If several entries at that level have Priority Override, the order above decides between them.

<a id="start-nodes"></a>
## Start nodes

Start nodes decide which part of the content tree a user can reach at all. Umbraco checks them **before** any permission.

- **A user group** has one start node, root access, or none. A group without a start node gives **no** content access.
- **Several groups** combine: the user can reach every group's start node, and a higher start node covers a lower one on the same branch.
- **Start nodes and permissions are separate.** A permission from one group also applies inside a start node that another group provides.
- **A start node set on the user account** replaces any group start node above or below it on the same branch, even root access. On a branch that no group start node covers, it adds access.
- **Administrators** reach everything only because their group has root access. There is no other exception.
- **Deleted or trashed start nodes** are ignored. If a user's own start node is deleted, the user falls back to the group start nodes.
- **The Library has its own start nodes**, which Umbraco calls *element start nodes*. A user group has one element start node (a Library folder), access to the whole Library, or none. They combine exactly like content start nodes, and Umbraco checks them before any Library permission.
- **After an upgrade from Umbraco 17 or earlier**, only the Administrators group has access to the whole Library. Every other existing user group has no element start node, so its users can't reach the Library until you give the group one.
- **Document Blueprints have their own start nodes too.** A user group has one Document Blueprint start node (a blueprint folder in the Library), access to all Document Blueprints, or none.
- Some pickers can be configured to ignore start nodes, and backoffice search applies them slightly differently. The viewers show the tree and editor rules.

## Creating Document Blueprints

Since Umbraco 19, creating a Document Blueprint from a document needs two things:

- the **Create Document Blueprint** permission on the document, which Advanced Permissions manages, and
- **Document Blueprint access**: a Document Blueprint start node on one of the user's groups or on the user, or access to all Document Blueprints.

Without Document Blueprint access, the action is missing from the backoffice, even where Advanced Permissions allows Create Document Blueprint. The Content Access Viewer marks those cells and explains it in the reasoning.

## Shared content in multilingual sites

On a document that varies by language, some fields are shared by every language. Since Umbraco 19, editing those shared fields needs the user group setting **Allow editing shared content**. Without it, the shared fields stay read-only, even where Advanced Permissions allows Update. Upgraded sites get this setting from their old configuration.

Advanced Permissions doesn't manage this setting, and the viewers don't show it. If a user can open a document but can't change a field, check this setting and the group's language access.
