/** What {@link readNeeded} works with. */
export interface ReadNeededInput {
  /** The keys of the pages the editor can't do without, looked up every time: they change while a read is out. */
  needed: () => Iterable<string>;
  /** What was read so far, by key. */
  nodes: ReadonlyMap<string, unknown>;
  /** The keys that were asked for already. One of them that isn't among the nodes is gone. */
  asked: Iterable<string>;
  /** Reads pages and adds them to the nodes. */
  read: (keys: string[]) => Promise<void>;
}

/**
 * Completes a read with the pages the user opened or changed while it was out.
 *
 * What to ask for is decided when a read starts. A page that is opened after that may not be in the answer, and the
 * sidebar would then never hear that somebody else removed a rule it still shows. Changing that rule would put back
 * a part of it without a question. When this resolves, every needed page was read or is known to be gone, up to
 * that very moment: the last check and the return are one step.
 * @param input What is needed, and how to read it.
 */
export async function readNeeded({ needed, nodes, asked, read }: ReadNeededInput): Promise<void> {
  const known = new Set(asked);
  for (;;) {
    const missing = [...needed()].filter((key) => !nodes.has(key) && !known.has(key));
    if (missing.length === 0) return;
    for (const key of missing) known.add(key);
    await read(missing);
  }
}
