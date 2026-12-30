import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { read } from "../src/readers.ts";

async function units(name: string) {
  const doc = await read(name, readFileSync(new URL(`fixtures/${name}`, import.meta.url)));
  assert.ok(doc.units, name);
  return doc.units;
}

test("PDF: one unit per page, a page without text is marked, not guessed", async () => {
  const [one, two, ...rest] = await units("two-page.pdf");
  assert.equal(rest.length, 0);
  assert.equal(one!.locator, "page 1");
  assert.match(one!.text, /thermostat is set to nineteen/);
  assert.deepEqual(two, { text: "", locator: "page 2", note: "no text (scanned?)" });
});

test("CSV: BOM, quoted commas and ragged rows survive", async () => {
  const [unit] = await units("pantry.csv");
  assert.equal(unit!.locator, "rows 1-3");
  assert.equal(
    unit!.text,
    'item,quantity,note\nflour,2,"plain, not self raising"\nmarzipan,1\neggs,12,free range,extra column',
  );
});

test("CSV: the header is repeated at the top of every unit", async () => {
  const rows = Array.from({ length: 100 }, (_, i) => `item${i},${"x".repeat(30)}`);
  const doc = await read("big.csv", Buffer.from(["name,value", ...rows].join("\r\n")));
  assert.ok(doc.units!.length > 1);
  for (const u of doc.units!) assert.ok(u.text.startsWith("name,value\n"));
  assert.deepEqual(doc.units!.flatMap((u) => u.text.split("\n").slice(1)), rows);
  assert.match(doc.units!.at(-1)!.locator, /^rows \d+-100$/);
});

test("HTML: boilerplate removed and entities decoded", async () => {
  const [unit] = await units("recipe.html");
  assert.match(unit!.text, /Lemon cake/);
  assert.match(unit!.text, /butter & sugar, then bake at 180°C/);
  assert.doesNotMatch(unit!.text, /doctype|tracking|color|About|Cookie/i);
  assert.equal(unit!.locator, `chars 0-${unit!.text.length}`);
});

test("Latin-1 text is decoded and noted", async () => {
  const [unit] = await units("latin1.txt");
  assert.equal(unit!.text, "Café crème brûlée\n");
  assert.match(unit!.note!, /Windows-1252/);
});

test("invalid UTF-8 bytes are marked, the rest kept", async () => {
  const [unit] = await units("broken.txt");
  assert.equal(unit!.text, "déjà vu \uFFFD\uFFFD end\n");
  assert.match(unit!.note!, /invalid bytes/);
});

test("UTF-16 with a byte order mark is decoded, both byte orders", async () => {
  const le = Buffer.from("\uFEFFRent: 12 marbles, café", "utf16le");
  for (const bytes of [le, Buffer.from(le).swap16()]) {
    const [unit] = (await read("a.txt", bytes)).units!;
    assert.equal(unit!.text, "Rent: 12 marbles, café");
    assert.equal(unit!.note, "decoded as UTF-16");
  }
});

test("empty file gives no units", async () => {
  assert.deepEqual(await units("empty.txt"), []);
});

test("unknown extension is skipped with a reason", async () => {
  assert.deepEqual(await read("unknown.xyz", Buffer.from("x")), { skipped: 'unknown extension ".xyz"' });
});
