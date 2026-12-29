import { describe, expect, it } from 'vitest';
import { readNeeded } from './read-needed.js';

describe('readNeeded', () => {
  it('reads a page the user opened while the first read was out', async () => {
    const nodes = new Map([['known', 1]]);
    const calls: string[][] = [];
    await readNeeded({
      needed: () => ['known', 'opened'],
      nodes,
      asked: ['known'],
      read: async (keys) => { calls.push(keys); for (const key of keys) nodes.set(key, 2); },
    });
    expect(calls).toEqual([['opened']]);
    expect(nodes.has('opened')).toBe(true);
  });

  it('costs nothing when everything was read', async () => {
    let calls = 0;
    await readNeeded({ needed: () => ['a'], nodes: new Map([['a', 1]]), asked: [], read: async () => { calls++; } });
    expect(calls).toBe(0);
  });

  it('asks once for a page that is gone, and not at all when the first read asked already', async () => {
    const calls: string[][] = [];
    await readNeeded({
      needed: () => ['deleted', 'asked-before'],
      nodes: new Map(),
      asked: ['asked-before'],
      read: async (keys) => { calls.push(keys); },
    });
    expect(calls).toEqual([['deleted']]);
  });

  it('also reads a page that was opened during the extra read', async () => {
    const needed = ['first'];
    const nodes = new Map<string, number>();
    const calls: string[][] = [];
    await readNeeded({
      needed: () => needed,
      nodes,
      asked: [],
      read: async (keys) => {
        calls.push(keys);
        for (const key of keys) nodes.set(key, 1);
        if (calls.length === 1) needed.push('second');
      },
    });
    expect(calls).toEqual([['first'], ['second']]);
  });

  it('passes a failure on, so that the whole refresh fails', async () => {
    await expect(readNeeded({
      needed: () => ['a'], nodes: new Map(), asked: [], read: () => Promise.reject(new Error('no')),
    })).rejects.toThrow('no');
  });
});
