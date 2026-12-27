# Umbraco.Community.AdvancedPermissions — Claude Code Guide

## Project Overview

Umbraco package (the `main` branch targets Umbraco v19 on .NET 11; `v18/main` and `v17/main` hold the older lines) implementing advanced permission management. Adds explicit Allow/Deny permission entries per role per content node, tree-based inheritance, an `$everyone` role, and dedicated backoffice UIs (Permissions Editor + Access Viewer).

## Solution Structure

```
src/
  Umbraco.Community.AdvancedPermissions.Core/       # Domain models, interfaces — no Umbraco dependency
  Umbraco.Community.AdvancedPermissions.Data/       # EF Core repository implementation (SQLite for tests)
  Umbraco.Community.AdvancedPermissions/            # Main package: composers, controllers, services, wwwroot
  Umbraco.Community.AdvancedPermissions.Client/     # Vite+TypeScript frontend (Lit web components)
tests/
  Umbraco.Community.AdvancedPermissions.Core.Tests/ # Unit tests — permission resolver logic
  Umbraco.Community.AdvancedPermissions.Data.Tests/ # Integration tests — repository with real SQLite DB
  Umbraco.Community.AdvancedPermissions.TestSite/   # Full Umbraco site for manual testing
Memory/
  Plans/                              # Implementation plans
  ADRs/                               # Architecture decision records (see below)
```

## Key Source Files

### Backend
| File | Purpose |
|------|---------|
| `Core/Models/AdvancedPermissionEntry.cs` | The core domain entity: verb, state (Allow/Deny), scope, roleAlias, nodeKey |
| `Core/Models/EffectivePermission.cs` | Resolved permission with reasoning chain |
| `Core/Interfaces/IPermissionResolver.cs` | Resolution algorithm contract |
| `Core/Interfaces/IAdvancedPermissionRepository.cs` | Data access contract |
| `Data/Repositories/AdvancedPermissionRepository.cs` | EF Core implementation |
| `Umbraco.Community.AdvancedPermissions/Services/AdvancedPermissionService.cs` | Orchestrates resolution: loads ancestors, applies $everyone, explicit, scope |
| `Umbraco.Community.AdvancedPermissions/Composing/AdvancedPermissionsComposer.cs` | DI registrations via `IComposer` auto-discovery |
| `Umbraco.Community.AdvancedPermissions/Controllers/` | 4 minimal API controllers (Meta, Permission, Effective, Tree) |
| `Umbraco.Community.AdvancedPermissions/Caching/AdvancedPermissionCache.cs` | In-memory cache with node-key invalidation |
| `Umbraco.Community.AdvancedPermissions/Notifications/AdvancedPermissionCacheInvalidator.cs` | Invalidates cache on content save/delete |

### Frontend (TypeScript + Lit)
| File | Purpose |
|------|---------|
| `Client/src/entrypoint.ts` | `backofficeEntryPoint` — wires `UMB_AUTH_CONTEXT` to API module |
| `Client/src/manifests.ts` | All extension manifests (entrypoint, section, menu, workspaces) |
| `Client/src/api/advanced-permissions.api.ts` | Typed fetch wrappers; `setAuthContext()` called from entrypoint |
| `Client/src/models/permission.models.ts` | TypeScript interfaces mirroring C# response models |
| `Client/src/permissions-editor/uap-permissions-editor-root.element.ts` | Permissions Editor — manage permissions per role/node |
| `Client/src/access-viewer/uap-access-viewer-root.element.ts` | Access Viewer — view effective permissions with reasoning |
| `Client/public/umbraco-package.json` | Umbraco package manifest; lives in `public/` so Vite copies it on every build |
| `Client/vite.config.ts` | Builds to `../Umbraco.Community.AdvancedPermissions/wwwroot/App_Plugins/Umbraco.Community.AdvancedPermissions/` |

## Management API Endpoints

Base: `GET|PUT /umbraco/management/api/v1/advanced-permissions/`

| Method | Path | Description |
|--------|------|-------------|
| GET | `/roles` | All assignable roles (user groups + `$everyone`) |
| GET | `/verbs` | All permission verbs with display names |
| GET | `/tree/root?roleAlias=` | Root content nodes with permission entries |
| GET | `/tree/children?parentKey=&roleAlias=` | Children of a node |
| POST | `/tree/with-rules` | The nodes that have entries for a role, with the nodes above them |
| POST | `/element/tree/with-rules` | The same for the Library |
| GET | `/permissions?nodeKey=&roleAlias=` | Stored entries for a node+role |
| PUT | `/permissions` | Save (replace) entries for a node+role |
| GET | `/effective?userKey=&nodeKey=` | Effective permissions for a user at a node, plus `startNodeAccess` |
| GET | `/effective/by-role?roleAlias=&nodeKey=` | Effective permissions for a role at a node, plus `startNodeAccess` |
| GET | `/start-nodes?userKey=` | A user's effective content start nodes and where each comes from |
| GET | `/start-nodes/by-role?roleAlias=` | One user group's own content start node |
| GET | `/element/start-nodes?userKey=` | A user's effective element start nodes and where each comes from |
| GET | `/element/start-nodes/by-role?roleAlias=` | One user group's own element start node |

All endpoints require backoffice authentication and return 401 without it. **No `AddApplicationPart()` is needed** — Umbraco's minimal API discovery works automatically.

## Permission Model

- **Verbs**: configurable strings (e.g., `"Read"`, `"Write"`, `"Publish"`)
- **State**: `Allow` or `Deny` — no null/inherit row; absence of an entry = inherit
- **Scope**: `ThisNodeOnly`, `ThisNodeAndDescendants`, `DescendantsOnly`
- **Roles**: any user group alias, plus the special `$everyone` role
- **Resolution priority**: explicit entry on current node > inherited from nearest ancestor > default (deny)
- **`$everyone`** counts as one of the user's roles: its Deny on the node itself beats every other role (except an entry with Priority Override on that same node), while an inherited or default Deny gives way to another role's Allow on the node itself

## NuGet Packaging

The package ships as a single NuGet package (`Umbraco.Community.AdvancedPermissions`). Core and Data DLLs are bundled into the package via `PrivateAssets="all"` and a custom MSBuild target — they are NOT separate NuGet dependencies.

```bash
dotnet pack src/Umbraco.Community.AdvancedPermissions/  # Create NuGet package
```

## Build & Run

### Backend
```bash
dotnet build                                      # Build all projects
dotnet test                                       # Run all backend tests
dotnet pack src/Umbraco.Community.AdvancedPermissions/   # Create NuGet package
```

### Frontend
```bash
cd src/Umbraco.Community.AdvancedPermissions.Client
npm install                           # First time only
npm run build                         # Vite build → wwwroot/App_Plugins/
npx tsc --noEmit                      # Type-check only
```

### Test Site
```bash
cd tests/Umbraco.Community.AdvancedPermissions.TestSite
dotnet run --urls http://localhost:5000
# Visit http://localhost:5000/umbraco
```

## Critical Gotchas

1. **Auth in backoffice fetches**: Umbraco 19 uses cookie auth. `onInit` in `src/entrypoint.ts` awaits `UMB_AUTH_CONTEXT` and calls `configureClient(client)` (as Umbraco's extension template does). Never set an `Authorization` header; `getLatestToken()` and the other token methods were removed in v19.

2. **`UmbExtensionManifest` is a global ambient type** — never import it. Just use `Array<UmbExtensionManifest>` directly.

3. **`UmbExtensionManifestKind` IS an export** from `@umbraco-cms/backoffice/extension-registry` if you need kind-based manifests.

4. **Recursive Lit private methods** need explicit return type annotations or TypeScript infers `any`:
   ```typescript
   #renderRows(nodes: MyNode[], depth: number): TemplateResult[] { ... }
   #renderRow(node: MyNode, depth: number): TemplateResult { ... }
   ```

5. **`exactOptionalPropertyTypes: true`** — never assign `undefined` to an optional field `field?: T` explicitly. Use `field: T | undefined = undefined` for class fields that need to accept undefined.

6. **`consumeContext` callback** passes `T | undefined`. Always use `ctx ?? undefined` to satisfy `exactOptionalPropertyTypes`.

7. **`umbraco-package.json` must live in `Client/public/`** — Vite's `emptyOutDir: true` deletes everything in the output dir on each build. Files in `public/` are copied verbatim after the clean.

8. **Static web assets path**: The csproj uses `<StaticWebAssetBasePath>/</StaticWebAssetBasePath>` to override the default `/_content/Umbraco.Community.AdvancedPermissions/` path. Without it, `App_Plugins/` files would be unreachable.

9. **SDK must be `Microsoft.NET.Sdk.Razor`** — `Microsoft.NET.Sdk` does not publish `wwwroot/` as static web assets.

10. **Namespace collision with `Umbraco.Cms`**: Since the project namespace is `Umbraco.Community.AdvancedPermissions`, the compiler sees `Umbraco` as a parent namespace. Inline fully-qualified references like `Umbraco.Cms.Core.Models.IContent` used *inside* a class declared in this namespace will resolve against the enclosing `Umbraco` first and fail. Keep all `Umbraco.Cms.*` access in `using` directives at the top of the file (absolute resolution), or use `global::Umbraco.Cms.Core...` for inline references.

11. **.NET 11 SDK is pinned in `global.json`** — Umbraco 19 targets `net11.0`. CI reads the same file (`global-json-file`). The test site sets `<CompressionEnabled>false</CompressionEnabled>` like Umbraco's project template; without it the .NET 11 SDK fails on Umbraco's backoffice static assets ("Endpoints not found for related asset").

12. **Permission conditions use Umbraco's per-node current-user endpoints** — the document, element, element-folder and element-or-element-folder conditions are replaced in `entrypoint.ts` and call `GET /user/current/permissions/document|element`, which Umbraco routes through the package's `IContentPermissionService` / `IElementPermissionService`. For a folder, `AdvancedElementPermissionService.GetPermissionsAsync` returns both the canonical `Umb.Element.*` verbs and the `Umb.ElementContainer.*` ones. Since 18.3 Umbraco resolves these conditions by alias everywhere, so no workspace action needs replacing.

## AI Companion Package — check it on every feature change

The optional AI companion, `Umbraco.Community.AdvancedPermissions.AI`, is a **separate repo** at `D:\github\Umbraco.Community.AdvancedPermissions.AI`. Its `main` branch is still the v18 line and `v17/main` the v17 line; there is no v19 AI line yet. When it is created, `main` becomes the v19 line and v18 moves to `v18/main`. It mirrors this package closely:

- its copilot tools call the resolution services directly
- its grounding and concept text is copied from `help-docs/en/*.md`, `manifests.ts` and `localization/en.ts`
- its audit and fix-suggestion logic encodes the permission model

**Whenever a feature is added, changed or removed here, check whether the AI package needs a matching update, and say so explicitly when wrapping up.** That includes bug fixes that change what a permission means or what an editor sees. Typical triggers:

- new or changed concepts, help docs or UI labels
- menu or navigation changes
- new factors in effective access (for example start nodes)
- authorization changes on endpoints
- new verbs or trees
- base-package version floors the AI package should require

Small updates can be done in the same session. Larger ones get their own session.

## Umbraco Reference Source

- Umbraco v19 source (sparse checkout of `release-19.0.0-rc3`): `C:\GitHub\UmbracoVersions\v19\src`
- Umbraco UI library source: `C:\GitHub\UmbracoVersions\UI-latest`
- Do not read `node_modules` — use the reference source instead.
