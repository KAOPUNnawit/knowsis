import { describe, expect, it, vi } from 'vitest';

// A store per name, as IndexedDB keeps one per database.
const stores = new Map<string, Map<string, unknown>>();
const of = (store: string) => stores.get(store) ?? stores.set(store, new Map()).get(store)!;
vi.mock('idb-keyval', () => ({
  createStore: (name: string) => name,
  set: async (key: string, value: unknown, store: string) => void of(store).set(key, value),
  keys: async (store: string) => [...of(store).keys()],
  delMany: async (names: string[], store: string) => names.forEach((name) => of(store).delete(name)),
}));

const { discardFiles, putFile } = await import('./jobs.ts');

describe('the files of a Job that was never saved', () => {
  it("are removed with the id's pages, PDFs and papers, and no other Job's", async () => {
    const bytes = new Uint8Array([1]);
    const mine = ['pdf:d-1', 'pdf:d-1:f1', 'full:d-1:f1:1', 'view:d-1:f1:1', 'paper:d-1:p1:1', 'spot:d-1:p1:2', 'photo:d-1:2'];
    const others = ['pdf:d-10', 'full:d-10:1', 'view:h-2:3', 'paper:d-2:p1:1'];
    for (const key of [...mine, ...others]) await putFile(key, bytes);
    await discardFiles('d-1');
    expect([...of('synapse-files').keys()]).toEqual(others);
  });
});
