/**
 * Build tooling, never part of the bundle: what `vite.config.ts` uses to list the npm packages the
 * built bundle carries, for the release's SBOM (`tools/sbom`). NuGet's dependency list says nothing
 * about JavaScript inside a package, so without this the SBOM would miss `marked`, which the in-app
 * help renders with. Pure functions only, so they are tested here; the plugin that reads and writes
 * files stays in the config.
 */

/** An npm package found in the bundle, as the build read it from the package's own package.json. */
export interface BundledPackage {
  /** The package name, with its scope if it has one. */
  name: string;
  /** The installed version, which is the one that was bundled. */
  version: string;
  /** Its SPDX `license` field, or empty when it declares none. */
  license: string;
}

/** A CycloneDX component, in the shape `tools/sbom` adds to the package's SBOM. */
export interface SbomComponent {
  type: 'library';
  'bom-ref': string;
  name: string;
  version: string;
  purl: string;
  licenses?: Array<{ expression: string }>;
}

/**
 * The npm package a module in the bundle comes from.
 *
 * The innermost `node_modules` decides, so a package nested inside another is reported as itself.
 * Rollup's virtual modules (ids starting with a NUL character) and this package's own source belong
 * to no package.
 * @param moduleId A module id from a chunk's `moduleIds`, with either kind of slash.
 * @returns The package's name and folder, or null when the module is not from an npm package.
 */
export function packageOf(moduleId: string): { name: string; root: string } | null {
  if (moduleId.startsWith('\0')) return null;
  const path = moduleId.replace(/\\/g, '/');
  const marker = '/node_modules/';
  const at = path.lastIndexOf(marker);
  if (at < 0) return null;
  const [first, second] = path.slice(at + marker.length).split('/');
  const name = first?.startsWith('@') ? `${first}/${second}` : first;
  if (!name) return null;
  return { name, root: path.slice(0, at + marker.length) + name };
}

/**
 * The bundle's packages as CycloneDX components, sorted by name so the file only changes when the
 * bundle does. A scope's `@` is percent-encoded in the purl, as the purl spec asks.
 * @param packages Every npm package in the bundle.
 * @returns One library component per package.
 */
export function sbomComponents(packages: readonly BundledPackage[]): SbomComponent[] {
  return [...packages]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name, version, license }) => {
      const purl = `pkg:npm/${name.replace(/^@/, '%40')}@${version}`;
      const component: SbomComponent = { type: 'library', 'bom-ref': purl, name, version, purl };
      if (license) component.licenses = [{ expression: license }];
      return component;
    });
}
