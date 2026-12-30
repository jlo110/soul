import assert from "node:assert/strict";
import { test } from "node:test";
import { chunk, CHUNK_SIZE } from "../src/chunk.ts";

const unit = (text: string) => ({ text, locator: `chars 0-${text.length}` });

/** Rebuild the source from the char ranges, checking each chunk is that exact slice and nothing is skipped. */
function rebuild(text: string) {
  let out = "";
  for (const c of chunk("f", [unit(text)])) {
    const [start, end] = c.locator.slice(6).split("-").map(Number) as [number, number];
    assert.equal(c.text, text.slice(start, end));
    assert.ok(c.text.length <= CHUNK_SIZE);
    assert.ok(start <= out.length, "gap");
    out += text.slice(out.length, end);
  }
  return out;
}

test("paragraphs: within the limit, cut on boundaries, no text lost", () => {
  const text = Array.from({ length: 30 }, (_, i) => `Paragraph ${i}. ${"word ".repeat(30)}`).join("\n\n");
  assert.equal(rebuild(text), text);
  const chunks = chunk("f", [unit(text)]);
  assert.ok(chunks.length > 1);
  for (const c of chunks.slice(0, -1)) assert.ok(c.text.endsWith("\n\n"));
});

test("a very long paragraph is still split, even without spaces", () => {
  for (const text of ["word ".repeat(1000), "x".repeat(5000), "😀".repeat(3000)]) {
    assert.equal(rebuild(text), text);
    for (const c of chunk("f", [unit(text)])) assert.ok(c.text.isWellFormed());
  }
});

test("other locators are kept and empty units give nothing", () => {
  const chunks = chunk("a.pdf", [
    { text: "hello", locator: "page 1" },
    { text: "", locator: "page 2" },
  ]);
  assert.deepEqual(chunks, [{ file: "a.pdf", locator: "page 1", text: "hello" }]);
});
