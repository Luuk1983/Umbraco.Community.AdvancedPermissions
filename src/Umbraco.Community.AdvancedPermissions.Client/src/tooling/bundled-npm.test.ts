import { describe, expect, it } from 'vitest';
import { packageOf, sbomComponents } from './bundled-npm.js';

describe('packageOf', () => {
  it('finds the npm package a bundled module comes from', () => {
    expect(packageOf('/repo/Client/node_modules/marked/lib/marked.esm.js')).toEqual({
      name: 'marked',
      root: '/repo/Client/node_modules/marked',
    });
  });

  it('keeps the scope of a scoped package', () => {
    expect(packageOf('/repo/node_modules/@scope/thing/dist/index.js')?.name).toBe('@scope/thing');
  });

  it('reads Windows paths, which is what the build sees on a developer machine', () => {
    expect(packageOf('D:\\repo\\Client\\node_modules\\marked\\lib\\marked.esm.js')).toEqual({
      name: 'marked',
      root: 'D:/repo/Client/node_modules/marked',
    });
  });

  it('takes the innermost package when one is nested inside another', () => {
    expect(packageOf('/repo/node_modules/a/node_modules/b/index.js')?.name).toBe('b');
  });

  it("ignores the package's own source and Rollup's virtual modules", () => {
    expect(packageOf('/repo/Client/src/help/markdown.ts')).toBeNull();
    expect(packageOf('\0vite/preload-helper.js')).toBeNull();
  });
});

describe('sbomComponents', () => {
  it('describes each package as a CycloneDX library with its npm purl, sorted by name', () => {
    expect(
      sbomComponents([
        { name: 'marked', version: '18.0.5', license: 'MIT' },
        { name: '@scope/thing', version: '1.2.3', license: 'Apache-2.0' },
      ]),
    ).toEqual([
      {
        type: 'library',
        'bom-ref': 'pkg:npm/%40scope/thing@1.2.3',
        name: '@scope/thing',
        version: '1.2.3',
        purl: 'pkg:npm/%40scope/thing@1.2.3',
        licenses: [{ expression: 'Apache-2.0' }],
      },
      {
        type: 'library',
        'bom-ref': 'pkg:npm/marked@18.0.5',
        name: 'marked',
        version: '18.0.5',
        purl: 'pkg:npm/marked@18.0.5',
        licenses: [{ expression: 'MIT' }],
      },
    ]);
  });

  it('leaves the licence out rather than writing an empty one', () => {
    expect(sbomComponents([{ name: 'x', version: '1.0.0', license: '' }])[0]).not.toHaveProperty('licenses');
  });
});
