import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildOnlyReferences, bundledProjects, finishBom, packageOfNupkg } from '../src/sbom.mjs';

/**
 * The parts of the SBOM step that decide what the file says. Running CycloneDX itself is left to the
 * workflows, which run it on every pull request as well as on a release.
 */

test('reads the package id and version from a package file name, prereleases included', () => {
  assert.deepEqual(packageOfNupkg('Umbraco.Community.AdvancedPermissions.19.0.1.nupkg'), {
    id: 'Umbraco.Community.AdvancedPermissions',
    version: '19.0.1',
  });
  assert.deepEqual(packageOfNupkg('Umbraco.Community.AdvancedPermissions.Abstractions.19.1.0-beta.2.nupkg'), {
    id: 'Umbraco.Community.AdvancedPermissions.Abstractions',
    version: '19.1.0-beta.2',
  });
  assert.equal(packageOfNupkg('artifacts/Umbraco.Community.AdvancedPermissions.17.5.2.nupkg')?.id, 'Umbraco.Community.AdvancedPermissions');
});

test('skips symbol packages and anything that is not a package', () => {
  assert.equal(packageOfNupkg('Umbraco.Community.AdvancedPermissions.19.0.1.snupkg'), null);
  assert.equal(packageOfNupkg('Umbraco.Community.AdvancedPermissions.19.0.1.cdx.json'), null);
  assert.equal(packageOfNupkg('readme.nupkg'), null);
});

test('finds the build-only package references: the ones that never reach a consumer', () => {
  const msbuild = {
    Items: {
      PackageReference: [
        { Identity: 'MinVer', PrivateAssets: 'all' },
        { Identity: 'Microsoft.SourceLink.GitHub', PrivateAssets: 'All' },
        { Identity: 'Umbraco.Cms.Core' },
        { Identity: 'Something.Partial', PrivateAssets: 'contentfiles;analyzers' },
      ],
    },
  };
  assert.deepEqual(buildOnlyReferences(msbuild), ['MinVer', 'Microsoft.SourceLink.GitHub']);
  assert.deepEqual(buildOnlyReferences({ Items: {} }), [], 'a project with no package references');
});

test('finds the projects bundled into the package: the project references with PrivateAssets="all"', () => {
  const msbuild = {
    Items: {
      ProjectReference: [
        { Identity: '..\\Umbraco.Community.AdvancedPermissions.Abstractions\\Umbraco.Community.AdvancedPermissions.Abstractions.csproj', Filename: 'Umbraco.Community.AdvancedPermissions.Abstractions' },
        { Identity: '..\\Umbraco.Community.AdvancedPermissions.Core\\Umbraco.Community.AdvancedPermissions.Core.csproj', Filename: 'Umbraco.Community.AdvancedPermissions.Core', PrivateAssets: 'all' },
        { Identity: '../Umbraco.Community.AdvancedPermissions.Data/Umbraco.Community.AdvancedPermissions.Data.csproj', Filename: 'Umbraco.Community.AdvancedPermissions.Data', PrivateAssets: 'All' },
      ],
    },
  };
  assert.deepEqual(bundledProjects(msbuild), ['Umbraco.Community.AdvancedPermissions.Core', 'Umbraco.Community.AdvancedPermissions.Data']);
  assert.deepEqual(bundledProjects({ Items: {} }), [], 'a project with no project references');
});

/**
 * A BOM shaped like CycloneDX's .NET tool writes one for the main package: the Abstractions package it
 * references as a project comes out at 1.0.0, and an earlier release of this repository's own package
 * can appear as a real NuGet dependency (as the AI add-on depends on the base package).
 */
function mainBom() {
  return {
    bomFormat: 'CycloneDX',
    metadata: { component: { type: 'library', 'bom-ref': 'pkg:nuget/Umbraco.Community.AdvancedPermissions@19.0.1', name: 'Umbraco.Community.AdvancedPermissions', version: '19.0.1' } },
    components: [
      { type: 'library', 'bom-ref': 'pkg:nuget/Umbraco.Community.AdvancedPermissions.Abstractions@1.0.0', name: 'Umbraco.Community.AdvancedPermissions.Abstractions', version: '1.0.0', purl: 'pkg:nuget/Umbraco.Community.AdvancedPermissions.Abstractions@1.0.0' },
      { type: 'library', 'bom-ref': 'pkg:nuget/Umbraco.Cms.Core@19.0.0', name: 'Umbraco.Cms.Core', version: '19.0.0', purl: 'pkg:nuget/Umbraco.Cms.Core@19.0.0' },
    ],
    dependencies: [
      { ref: 'pkg:nuget/Umbraco.Community.AdvancedPermissions@19.0.1', dependsOn: ['pkg:nuget/Umbraco.Community.AdvancedPermissions.Abstractions@1.0.0', 'pkg:nuget/Umbraco.Cms.Core@19.0.0'] },
      { ref: 'pkg:nuget/Umbraco.Community.AdvancedPermissions.Abstractions@1.0.0', dependsOn: [] },
      { ref: 'pkg:nuget/Umbraco.Cms.Core@19.0.0', dependsOn: [] },
    ],
  };
}

const siblings = ['Umbraco.Community.AdvancedPermissions', 'Umbraco.Community.AdvancedPermissions.Abstractions'];

test("gives the sibling packages the release's version, since all of them ship off one tag", () => {
  const bom = finishBom(mainBom(), { version: '19.0.1', siblings, bundled: [] });
  const abstractions = bom.components.find((c) => c.name === 'Umbraco.Community.AdvancedPermissions.Abstractions');
  assert.equal(abstractions.version, '19.0.1');
  assert.equal(abstractions.purl, 'pkg:nuget/Umbraco.Community.AdvancedPermissions.Abstractions@19.0.1');
  assert.equal(abstractions['bom-ref'], 'pkg:nuget/Umbraco.Community.AdvancedPermissions.Abstractions@19.0.1');
  assert.ok(bom.dependencies[0].dependsOn.includes('pkg:nuget/Umbraco.Community.AdvancedPermissions.Abstractions@19.0.1'), 'what depends on it follows');
  assert.equal(bom.dependencies[1].ref, 'pkg:nuget/Umbraco.Community.AdvancedPermissions.Abstractions@19.0.1', 'and so does its own entry');
  assert.equal(bom.components.find((c) => c.name === 'Umbraco.Cms.Core').version, '19.0.0', 'anything else keeps its version');
});

test('leaves a package of this repository alone when it is not one this release packs', () => {
  // The AI add-on depends on the base package through NuGet, at whatever version it resolved. Only
  // the add-on itself ships off the add-on's tag, so the base package keeps its own version.
  const bom = finishBom(mainBom(), { version: '19.2.0', siblings: ['Umbraco.Community.AdvancedPermissions.AI'], bundled: [] });
  assert.equal(bom.components.find((c) => c.name === 'Umbraco.Community.AdvancedPermissions.Abstractions').version, '1.0.0');
});

/**
 * The main package's BOM with its two bundled projects, as the tool writes them: each a NuGet package
 * at 1.0.0 that does not exist, since the DLLs ship inside the main package.
 */
function bundlingBom() {
  const bom = mainBom();
  const core = 'pkg:nuget/Umbraco.Community.AdvancedPermissions.Core@1.0.0';
  const data = 'pkg:nuget/Umbraco.Community.AdvancedPermissions.Data@1.0.0';
  const efCore = 'pkg:nuget/Umbraco.Cms.Persistence.EFCore@19.0.0';
  bom.components.push(
    { type: 'library', 'bom-ref': core, name: 'Umbraco.Community.AdvancedPermissions.Core', version: '1.0.0', purl: core },
    { type: 'library', 'bom-ref': data, name: 'Umbraco.Community.AdvancedPermissions.Data', version: '1.0.0', purl: data },
    { type: 'library', 'bom-ref': efCore, name: 'Umbraco.Cms.Persistence.EFCore', version: '19.0.0', purl: efCore },
  );
  bom.dependencies[0].dependsOn.push(core, data);
  bom.dependencies.push(
    { ref: core, dependsOn: ['pkg:nuget/Umbraco.Community.AdvancedPermissions.Abstractions@1.0.0'] },
    { ref: data, dependsOn: [efCore, 'pkg:nuget/Umbraco.Community.AdvancedPermissions.Abstractions@1.0.0'] },
    { ref: efCore, dependsOn: [] },
  );
  return bom;
}

const bundling = { version: '19.0.1', siblings, bundled: [], bundledProjects: ['Umbraco.Community.AdvancedPermissions.Core', 'Umbraco.Community.AdvancedPermissions.Data'] };

test('folds the bundled projects into the package, since their DLLs ship inside it', () => {
  const bom = finishBom(bundlingBom(), bundling);
  assert.ok(!bom.components.some((c) => bundling.bundledProjects.includes(c.name)), 'no component claims a package that does not exist');
  assert.ok(bom.components.some((c) => c.name === 'Umbraco.Cms.Core'), 'and nothing else goes with them');
  assert.ok(!bom.dependencies.some(({ ref }) => ref.includes('AdvancedPermissions.Core@') || ref.includes('AdvancedPermissions.Data@')));
});

test("makes what the bundled projects need the package's own direct dependencies, once each", () => {
  const bom = finishBom(bundlingBom(), bundling);
  const root = bom.dependencies.find(({ ref }) => ref === bom.metadata.component['bom-ref']);
  assert.deepEqual([...root.dependsOn].sort(), [
    'pkg:nuget/Umbraco.Cms.Core@19.0.0',
    'pkg:nuget/Umbraco.Cms.Persistence.EFCore@19.0.0',
    'pkg:nuget/Umbraco.Community.AdvancedPermissions.Abstractions@19.0.1',
  ]);
});

test('folds bundled projects and still leaves every dependency pointing at something the BOM lists', () => {
  const bom = finishBom(bundlingBom(), bundling);
  const known = new Set([bom.metadata.component['bom-ref'], ...bom.components.map((c) => c['bom-ref'])]);
  for (const { ref, dependsOn } of bom.dependencies) {
    assert.ok(known.has(ref), ref);
    for (const target of dependsOn) assert.ok(known.has(target), `${ref} -> ${target}`);
  }
});

test('adds the npm packages the bundle carries, as direct dependencies of the package', () => {
  const marked = { type: 'library', 'bom-ref': 'pkg:npm/marked@18.0.5', name: 'marked', version: '18.0.5', purl: 'pkg:npm/marked@18.0.5' };
  const bom = finishBom(mainBom(), { version: '19.0.1', siblings, bundled: [marked] });
  assert.deepEqual(bom.components.at(-1), marked);
  assert.ok(bom.dependencies[0].dependsOn.includes('pkg:npm/marked@18.0.5'));
  assert.deepEqual(bom.dependencies.at(-1), { ref: 'pkg:npm/marked@18.0.5', dependsOn: [] });
});

test('gives the package a dependency entry when CycloneDX wrote none, so bundled npm code still hangs off it', () => {
  const bom = mainBom();
  bom.dependencies = bom.dependencies.slice(1);
  const marked = { type: 'library', 'bom-ref': 'pkg:npm/marked@18.0.5', name: 'marked', version: '18.0.5', purl: 'pkg:npm/marked@18.0.5' };
  const finished = finishBom(bom, { version: '19.0.1', siblings, bundled: [marked] });
  const root = finished.dependencies.find((entry) => entry.ref === finished.metadata.component['bom-ref']);
  assert.deepEqual(root?.dependsOn, ['pkg:npm/marked@18.0.5']);
});

test('leaves every dependency pointing at something the BOM lists', () => {
  const marked = { type: 'library', 'bom-ref': 'pkg:npm/marked@18.0.5', name: 'marked', version: '18.0.5', purl: 'pkg:npm/marked@18.0.5' };
  const bom = finishBom(mainBom(), { version: '19.0.1', siblings, bundled: [marked] });
  const known = new Set([bom.metadata.component['bom-ref'], ...bom.components.map((c) => c['bom-ref'])]);
  for (const { ref, dependsOn } of bom.dependencies) {
    assert.ok(known.has(ref), ref);
    for (const target of dependsOn) assert.ok(known.has(target), `${ref} -> ${target}`);
  }
});

test('does not change the BOM it was given', () => {
  const original = mainBom();
  finishBom(original, { version: '19.0.1', siblings, bundled: [] });
  assert.deepEqual(original, mainBom());
});
