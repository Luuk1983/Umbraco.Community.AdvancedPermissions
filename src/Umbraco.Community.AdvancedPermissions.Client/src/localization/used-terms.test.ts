import { describe, expect, it } from 'vitest';
import en from './en.js';

/**
 * Every text the screens ask for by its full key must exist in every language file. A missing one shows up on
 * screen as its raw key, and nothing else notices: the key is only a string to the compiler.
 */

/** The source of every screen and helper. */
const sources = import.meta.glob<string>(['../**/*.ts', '!../**/*.test.ts', '!./*.ts', '!../api/generated/**'], {
  eager: true,
  query: '?raw',
  import: 'default',
});

/** Every language file. */
const locales = import.meta.glob<{ default: { uap: Record<string, unknown> } }>(['./*.ts', '!./*.test.ts'], { eager: true });

/** The keys, with the first file each is found in. Not the ones that are put together in code. */
const used = new Map<string, string>();
for (const [path, source] of Object.entries(sources)) {
  for (const [, key] of source.matchAll(/['"`#](uap_\w+)(?![\w$])/g)) if (!used.has(key!)) used.set(key!, path);
}

describe('texts the screens use', () => {
  it('finds them', () => {
    expect(used.size).toBeGreaterThan(100);
  });

  it.each(Object.entries(locales))('%s has them all', (_path, module) => {
    const missing = [...used].filter(([key]) => !(key.slice('uap_'.length) in module.default.uap)).map(([key, path]) => `${key} (${path})`);
    expect(missing).toEqual([]);
  });

  it('has every other text in English too', () => {
    for (const [path, module] of Object.entries(locales)) {
      const unknown = Object.keys(module.default.uap).filter((key) => !(key in en.uap));
      expect(unknown, path).toEqual([]);
    }
  });
});
