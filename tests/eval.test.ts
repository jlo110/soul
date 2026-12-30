import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { test } from "node:test";
import { grade, type Expect, type Task } from "../eval/grade.ts";
import { ingestCorpus } from "../eval/ingest.ts";
import { openStore, type Hit } from "../src/db.ts";
import { fakeEmbedder } from "../src/embed.ts";

const has: Expect = { found: true, answer: ["\\b190\\b"], file: "recipe.md" };
const none: Expect = { found: false };
const result = (text: string, file = "recipe.md", found = true, verified = true) => ({
  found,
  verified,
  text,
  citations: [{ chunk_id: 1, quote: "q", file: `/corpus/${file}`, locator: "l" }],
});

test("grader: each class", () => {
  assert.equal(grade(result("Heat to 190 degrees."), has), "correct");
  assert.equal(grade(result("Heat to 200 degrees."), has), "wrong");
  assert.equal(grade(result("190", "recipe.md"), none), "wrong");
  assert.equal(grade(result("No idea.", "recipe.md", false), none), "refused-right");
  assert.equal(grade(result("No idea.", "recipe.md", false), has), "refused-wrong");
});

test("grader: right text but the expected file is not cited", () => {
  assert.equal(grade(result("190", "notes.md"), has), "wrong");
});

test("grader: the unverified fallback is a refusal", () => {
  const fallback = { found: false, verified: false, text: "I could not verify an answer.", citations: [] };
  assert.equal(grade(fallback, has), "refused-wrong");
});

test("every task can be answered, or cannot, as it says", async () => {
  const tasks = JSON.parse(readFileSync(new URL("../eval/tasks.json", import.meta.url), "utf8")) as Task[];
  const store = await openStore(fakeEmbedder);
  await ingestCorpus(store);
  // A fresh store numbers its chunks 1..n.
  const chunks: Omit<Hit, "score">[] = [];
  for (let id = 1; id <= (await store.count()); id++) chunks.push((await store.getChunk(id))!);

  assert.equal(tasks.length, 20);
  assert.equal(new Set(tasks.map((t) => t.id)).size, 20);
  for (const { id, expect, absent } of tasks) {
    if (expect.found) {
      const own = chunks.filter((c) => basename(c.file) === expect.file);
      for (const source of expect.answer) {
        assert.ok(own.some((c) => new RegExp(source, "i").test(c.text)), `${id}: ${source} not in ${expect.file}`);
      }
    } else {
      assert.ok(absent?.length, `${id}: needs absent strings`);
      for (const word of absent) {
        const hit = chunks.find((c) => c.text.toLowerCase().includes(word.toLowerCase()));
        assert.equal(hit, undefined, `${id}: "${word}" is in the corpus`);
      }
    }
  }
  await store.close();
});
