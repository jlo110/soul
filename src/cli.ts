import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { runAgent, shownPath } from "./agent.ts";
import { chunk } from "./chunk.ts";
import { openStore } from "./db.ts";
import { fakeEmbedder, localEmbedder } from "./embed.ts";
import { read } from "./readers.ts";

const [command, arg] = process.argv.slice(2);
if (!["ingest", "search", "ask"].includes(command ?? "") || !arg) {
  console.error('usage: ingest <folder> | search "<query>" | ask "<question>"');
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
    else console.log(`${shownPath(path)}: skipped: not a regular file`);
  }
  return out.sort();
}

// Absolute paths, so that ingesting from another directory cannot touch another folder's rows.
const files = command === "ingest" ? await walk(resolve(arg)) : [];
const store = await openStore(fake ? fakeEmbedder : localEmbedder(), dir);

// Documents and model text must not drive the terminal.
const print = (s: string) => console.log(s.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, ""));

if (command === "ingest") {
  for (const gone of await store.forgetMissing(resolve(arg), files)) console.log(`${shownPath(gone)}: removed`);
  for (const path of files) {
    const name = shownPath(path);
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
    const chunks = chunk(path, doc.units);
    const sha = createHash("sha256").update(bytes).digest("hex");
    const result = await store.upsertFile(path, doc.kind, sha, chunks);
    const notes = doc.units.filter((u) => u.note).map((u) => (doc.kind === "pdf" ? `${u.locator}: ${u.note}` : u.note));
    const suffix = notes.length ? ` (${notes.join("; ")})` : "";
    const status =
      result === "unchanged" ? "unchanged" : chunks.length ? `ingested ${chunks.length} chunks` : "skipped: no text";
    console.log(`${name}: ${status}${suffix}`);
  }
} else if (command === "ask") {
  try {
    const result = await runAgent({ client: new Anthropic().beta, store, question: arg });
    print(result.text);
    for (const c of result.citations) print(`  ${shownPath(c.file)} (${c.locator}): "${c.quote}"`);
    for (const p of result.passages) print(`  ${shownPath(p.file)} (${p.locator})`);
    const { route, calls, usd, ms, attempts } = result.run;
    print(`route ${route} (${attempts.map((a) => a.model).join(" -> ")}), ${calls} calls, $${usd.toFixed(4)}${attempts.some((a) => a.unpriced) ? " (unlisted model priced at the top rate)" : ""}, ${(ms / 1000).toFixed(1)}s`);
  } catch (err) {
    const { message } = err as Error;
    // With no credentials at all the SDK throws a plain Error, so there is no class to test for.
    const unauthenticated = err instanceof Anthropic.AuthenticationError || /authentication method/i.test(message);
    console.error(unauthenticated ? "No valid Anthropic credentials: run `ant auth login` or set ANTHROPIC_API_KEY." : message);
    process.exitCode = 1;
  }
} else {
  const hits = await store.search(arg, 5);
  if (!hits.length) console.log("no results");
  for (const h of hits) print(`[${h.id}] ${shownPath(h.file)} (${h.locator}) score ${h.score.toFixed(4)}\n${h.text.trim()}\n`);
}
await store.close();
