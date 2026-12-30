import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openStore } from "../src/db.ts";
import { DIM, fakeEmbedder, type Embedder } from "../src/embed.ts";

const chunks = (file: string, ...texts: string[]) => texts.map((text, i) => ({ file, locator: `page ${i + 1}`, text }));

let store: Awaited<ReturnType<typeof openStore>>;
before(async () => void (store = await openStore(fakeEmbedder)));
after(() => store.close());

test("unchanged file is left alone, changed file replaces its chunks", async () => {
  assert.equal(await store.upsertFile("a.txt", "txt", "h1", chunks("a.txt", "alpha", "beta")), "replaced");
  assert.equal(await store.upsertFile("a.txt", "txt", "h1", chunks("a.txt", "alpha", "beta")), "unchanged");
  assert.equal(await store.count(), 2);
  await store.upsertFile("a.txt", "txt", "h2", chunks("a.txt", "gamma"));
  assert.equal(await store.count(), 1);
  assert.deepEqual((await store.search("alpha gamma", 5)).map((h) => h.text), ["gamma"]);
});

test("k is respected and hits carry their source", async () => {
  await store.upsertFile("b.txt", "txt", "h", chunks("b.txt", "one apple", "two apple", "three apple"));
  const hits = await store.search("apple", 2);
  assert.equal(hits.length, 2);
  assert.equal(hits[0]!.file, "b.txt");
  assert.match(hits[0]!.locator, /^page \d$/);
  assert.ok(hits[0]!.id > 0 && hits[0]!.score > 0);
});

test("a failed replace keeps the old chunks", async () => {
  const n = await store.count();
  await assert.rejects(store.upsertFile("b.txt", "txt", "h3", chunks("b.txt", "ok", "bad\0byte")));
  assert.equal(await store.count(), n);
});

test("files gone from the ingested folder are forgotten, others are left alone", async () => {
  const s = await openStore(fakeEmbedder);
  // "/two/docs" has the same layout as "/one/docs": forgetting in one must not reach the other.
  const paths = ["/one/docs/a.txt", "/one/docs/sub/b.txt", "/one/docs-old/c.txt", "/two/docs/a.txt", "/two/docs/sub/b.txt"];
  for (const path of paths) {
    await s.upsertFile(path, "txt", "h", chunks(path, `words of ${path}`));
  }
  assert.deepEqual(await s.forgetMissing("/one/docs/", ["/one/docs/a.txt"]), ["/one/docs/sub/b.txt"]);
  assert.equal(await s.count(), 4);
  const left = (await s.search("words", 10)).map((h) => h.file).sort();
  assert.deepEqual(left, paths.filter((p) => p !== "/one/docs/sub/b.txt").sort());
  await s.close();
});

test("full text finds a rare word in a question when the vectors are useless", async () => {
  const useless: Embedder = async (texts) => texts.map(() => new Array<number>(DIM).fill(1));
  const s = await openStore(useless);
  const filler = Array.from({ length: 40 }, (_, i) => `filler number ${i}`);
  await s.upsertFile("c.txt", "txt", "h", chunks("c.txt", ...filler, "the zyzzyva crawled away"));
  const [top] = await s.search("where did the zyzzyva go?", 3);
  assert.equal(top!.text, "the zyzzyva crawled away");
  await s.close();
});
