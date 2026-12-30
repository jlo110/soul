import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { chunk } from "./chunk.ts";
import { openStore } from "./db.ts";
import { fakeEmbedder, localEmbedder } from "./embed.ts";
import { read } from "./readers.ts";

const [command, arg] = process.argv.slice(2);
if ((command !== "ingest" && command !== "search") || !arg) {
  console.error('usage: ingest <folder> | search "<query>"');
  process.exit(1);
}

const fake = process.env.SOUL_FAKE_EMBED === "1";
// Fake and real vectors must not share a store.
const dir = process.env.SOUL_DB ?? (fake ? ".soul/db-fake" : ".soul/db");

/** Regular files under root, skipping hidden entries and node_modules. */
async function walk(root: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(root, { withFileTypes: true })) {
    if (e.name.startsWith(".") || e.name === "node_modules") continue;
    const path = join(root, e.name);
    if (e.isDirectory()) out.push(...(await walk(path)));
    else if (e.isFile()) out.push(path);
    else console.log(`${relative(".", path)}: skipped: not a regular file`);
  }
  return out.sort();
}

const files = command === "ingest" ? await walk(arg) : [];
const store = await openStore(fake ? fakeEmbedder : localEmbedder(), dir);

if (command === "ingest") {
  const walked = files.map((path) => relative(".", path));
  for (const name of await store.forgetMissing(arg, walked)) console.log(`${name}: removed`);
  for (const path of files) {
    const name = relative(".", path);
    let bytes, doc;
    try {
      bytes = await readFile(path);
      doc = await read(path, bytes);
    } catch (err) {
      console.log(`${name}: skipped: ${(err as Error).message}`);
      continue;
    }
    if (!doc.units) {
      console.log(`${name}: skipped: ${doc.skipped}`);
      continue;
    }
    const chunks = chunk(name, doc.units);
    const sha = createHash("sha256").update(bytes).digest("hex");
    const result = await store.upsertFile(name, doc.kind, sha, chunks);
    const notes = doc.units.filter((u) => u.note).map((u) => (doc.kind === "pdf" ? `${u.locator}: ${u.note}` : u.note));
    const suffix = notes.length ? ` (${notes.join("; ")})` : "";
    const status =
      result === "unchanged" ? "unchanged" : chunks.length ? `ingested ${chunks.length} chunks` : "skipped: no text";
    console.log(`${name}: ${status}${suffix}`);
  }
} else {
  const hits = await store.search(arg, 5);
  if (!hits.length) console.log("no results");
  for (const h of hits) console.log(`[${h.id}] ${h.file} (${h.locator}) score ${h.score.toFixed(4)}\n${h.text.trim()}\n`);
}
await store.close();
