import { describe, expect, it } from 'vitest';
import { findPath, type AnyTreeNode } from './tree-ops.js';

interface Node extends AnyTreeNode { children?: this[] }
const node = (key: string, ...children: Node[]): Node => ({ key, children }) as Node;

const TREE = [node('defaults'), node('home', node('blog', node('post')), node('about'))];

describe('findPath', () => {
  it('gives the nodes from the top down to the one asked for', () => {
    expect(findPath(TREE, 'post')!.map((n) => n.key)).toEqual(['home', 'blog', 'post']);
    expect(findPath(TREE, 'home')!.map((n) => n.key)).toEqual(['home']);
  });

  it('gives nothing for a node that is not in the tree', () => {
    expect(findPath(TREE, 'gone')).toBeNull();
  });
});
