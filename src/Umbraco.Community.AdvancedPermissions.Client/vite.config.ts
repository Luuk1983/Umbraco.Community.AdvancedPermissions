import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { packageOf, sbomComponents, type BundledPackage } from "./src/tooling/bundled-npm";

/**
 * Where the bundle's npm packages are listed for the release's SBOM, which `tools/sbom` reads. In the
 * main package's `obj`, not the output folder: everything in the output is served by every site that
 * installs the package, and a list of library versions is not something to hand out.
 */
const SBOM_COMPONENTS = fileURLToPath(
  new URL("../Umbraco.Community.AdvancedPermissions/obj/npm-bundled-components.json", import.meta.url),
);

/**
 * Lists the npm packages the bundle actually carries, after the chunks are made: every module in
 * every chunk is traced to its package. That is what ships, where package.json would also name the
 * build tools and the backoffice, which Umbraco supplies at runtime and is never bundled.
 * @returns The Vite plugin.
 */
function bundledNpm(): Plugin {
  return {
    name: "uap-bundled-npm",
    generateBundle(_options, bundle) {
      const found = new Map<string, BundledPackage>();
      for (const file of Object.values(bundle)) {
        if (file.type !== "chunk") continue;
        for (const id of file.moduleIds) {
          const owner = packageOf(id);
          if (!owner || found.has(owner.name)) continue;
          const manifest = JSON.parse(readFileSync(join(owner.root, "package.json"), "utf8")) as {
            version: string;
            license?: string;
          };
          found.set(owner.name, { name: owner.name, version: manifest.version, license: manifest.license ?? "" });
        }
      }
      mkdirSync(dirname(SBOM_COMPONENTS), { recursive: true });
      writeFileSync(SBOM_COMPONENTS, `${JSON.stringify({ components: sbomComponents([...found.values()]) }, null, 2)}\n`);
    },
  };
}

export default defineConfig({
  build: {
    lib: {
      entry: "src/manifests.ts",
      formats: ["es"],
      fileName: "uap",
    },
    outDir: "../Umbraco.Community.AdvancedPermissions/wwwroot/App_Plugins/Umbraco.Community.AdvancedPermissions",
    emptyOutDir: true,
    sourcemap: true,
    rollupOptions: {
      external: [/^@umbraco-cms\/.*/],
    },
  },
  plugins: [bundledNpm()],
});
