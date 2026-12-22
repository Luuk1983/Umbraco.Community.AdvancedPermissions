# Security hardening: reporting, scanning, pinned actions and SBOMs (2026-12-21)

Prompted by Sam Mullins's article on the EU Cyber Resilience Act and open source
(sammullins.co.uk, 20 December 2026), which maps the Act's vulnerability-handling rules onto GitHub
features. The package is free, MIT licensed and not monetised, and nobody sells support or a product
around it, so the Act most likely puts no duty on it (not legal advice). The steps are worth taking
anyway, for the people who install the package, and because a company that builds it into a product
it sells has to check what it builds in. UmbraDesktop did the same the same day; this follows it.

## 1. What was done

Settings, switched on by the GitHub API on 2026-12-21 (RELEASE.md, "Security settings"): private
vulnerability reporting, Dependabot alerts and security updates, secret scanning with push
protection, CodeQL default setup, and on the `production` environment the owner as a required
reviewer (self-review allowed) plus a rule that only `v*` tags deploy. The AI add-on's repository got
the same settings.

Files, on all three release lines (`main`, `v18/main`, `v17/main`, each its own branch because the
lines never merge into each other): `SECURITY.md`, `.github/dependabot.yml` (main only, since
Dependabot reads it from the default branch), every action pinned to a commit SHA, explicit read-only
permissions on CI, and an SBOM per package on every build (`tools/sbom`).

Left out: OpenSSF Scorecard and the Best Practices badge (a trust signal, little to fix that this
change does not already fix), and fuzz tests.

## 2. The approval gate

Nothing in RELEASE.md recorded a decision against gating the `production` environment, so the
owner was asked first and agreed. A tag now waits in the Actions tab for one approval before it
publishes to NuGet. The tag rule still lets a hotfix branch be tagged. Removing the reviewer undoes
the gate alone.

## 3. Pins keep today's behaviour exactly

Each floating tag was resolved to the commit it pointed at on 2026-12-21, not to the newest release in
that major, because the two are not always the same. So nothing that ran yesterday runs differently.
`softprops/action-gh-release@v2` was `v2.6.2`; the `actions/*` pins are the same commits UmbraDesktop
pinned the same day.

## 4. Only the release job can write

`publish.yml` used to give the whole job `contents: write`, because it created the GitHub release at
the end. That job also runs `npm ci` and every dependency's install script. The release is now its own
job (`release`), the only one with `contents: write`. It checks nothing out and runs nothing from the
repository: it downloads the packages and SBOMs the publish job uploaded and creates the release, for
stable tags only, as before. The publish job's checkout no longer keeps its token in git's config.

## 5. Dependabot updates actions only

Version updates for npm and NuGet would fight existing decisions: Umbraco is held to each major's
floor, the hey-api generator is held back on purpose (RELEASE.md), and three branches that never merge
would each need the same bump reviewed separately. What ships from npm is one package. Security
updates stay on for both ecosystems through the repository setting. Actions get monthly grouped
updates, one entry per release line.

## 6. The SBOM comes from the projects and the bundle

A generic SBOM action reads .NET dependencies from lock files or build output only, and finds no
NuGet packages here. CycloneDX's .NET tool (pinned at 6.3.2) reads the restored projects, but its raw
output was wrong in four ways, found by checking it against the packed nuspecs:

- It listed MinVer and SourceLink (`PrivateAssets="all"`) as dependencies. `tools/sbom` reads them
  from each project and excludes them.
- It gave the Abstractions package, a project reference of the main package, version 1.0.0, because
  MinVer only versions a project when it builds. Both packages ship off one tag, so the release's
  version is stamped on. Siblings are the packages in the pack output, named, not matched by prefix:
  the AI add-on shares the prefix and depends on the base package at a real NuGet version.
- It listed Core and Data as NuGet packages at 1.0.0. They do not exist: their DLLs ship inside the
  main package (`CopyProjectReferencesToPackage`). They are folded in, and what they need becomes the
  package's own direct dependencies. This one is new here; UmbraDesktop bundles no projects.
- It knows nothing about bundled JavaScript. The client build traces every module in its chunks and
  writes the npm packages to `obj/npm-bundled-components.json` in the main project (in `obj`, not the
  served output). Today that is `marked` alone.

After the fixes, each SBOM's direct dependencies are its nuspec's plus `marked`, plus three that the
nuspec does not declare: `Microsoft.EntityFrameworkCore.SqlServer`, `Microsoft.EntityFrameworkCore.Sqlite`
and `Umbraco.Cms.Persistence.EFCore`. The Data DLL inside the package needs them, and the nuspec leaves
them out because Data is a `PrivateAssets="all"` reference. A site has them through `Umbraco.Cms`, so
nothing breaks, but the SBOM says what the shipped code needs, so they are listed. Changing the nuspec
was out of scope.

Both workflows write the SBOMs, so every pull request makes the same files a release does. A stable
release attaches them to its GitHub release; a prerelease keeps them on the workflow run.

## 7. First triage (2026-12-21)

Switching the scanners on raised 40 Dependabot alerts and 3 CodeQL findings here, and only the 2
workflow-permission findings in the AI add-on's repository.

Dependabot: every alert is in the client's `package-lock.json`, and every one is build or test
tooling; none reaches the bundle, whose only npm code is `marked`. `npm update` of the affected
packages on `main`, within the existing ranges and with the backoffice still at 19.0.0 and hey-api at
0.99.0, patched vite, postcss, source-map-js, esbuild and one of the two dompurify copies. Dependabot's
own security pull requests #92 to #95 make the same changes and close once this is on `main`. What
stays comes from exact pins: dompurify 3.2.7 from `monaco-editor`, which the backoffice at its floor
brings; cross-spawn 7.0.6 from `@hey-api/shared` and js-yaml 4.2.0 from
`@hey-api/json-schema-ref-parser`, both under the OpenAPI client generator. tinypool and
`@vitest/mocker` need a new vitest major: Dependabot's #96 and #98 move vitest from 3 to 5, and the
client's suite passed on #96's branch (206 of 206). CI could not have shown that: it type-checked the
client's tests but never ran them. This change adds `npm test` to `ci.yml` on every line, so it does now.

CodeQL: the missing-permissions warning on `ci.yml` is fixed by this change. The certificate bypass is
in `scripts/generate-openapi.js`, a local tool that reads a TestSite on localhost with a self-signed
certificate and never ships. The log-forging warning is a user group alias in the error logged when a
live-update notification fails to publish: only a signed-in user who may edit permissions can supply
it, and it is a structured property in Umbraco's JSON log, where line breaks are escaped. There were no
CSRF warnings.

Dismissed on 2026-12-21, by the owner's decision, each with its parent or reason in the comment: 34
Dependabot alerts as tolerable risk (dompurify via monaco-editor and the backoffice; cross-spawn and
js-yaml via hey-api; vitest, `@vitest/mocker` and tinypool, as test tooling), and the certificate bypass
and the log-forging warning as won't fix. Left open, because this change fixes them once it reaches
`main`: vite, postcss, source-map-js and esbuild here, and the workflow-permission warnings in both
repositories.

On 2026-12-22 the owner decided to take the vitest update on `main` after all, to keep up to date:
#96, after this change, so CI runs the client's tests on vitest 5. #98 is the same change and is not
needed. `v18/main` and `v17/main` stay on vitest 3.
