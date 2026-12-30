import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chunk } from "../src/chunk.ts";
import type { Store } from "../src/db.ts";
import { read } from "../src/readers.ts";

const corpus = fileURLToPath(new URL("corpus", import.meta.url));

/** Unlike the CLI, any unreadable file is an error: a partial corpus would skew the grades. */
export async function ingestCorpus(store: Store): Promise<void> {
  for (const name of (await readdir(corpus)).sort()) {
    const path = `${corpus}/${name}`;
    const bytes = await readFile(path);
    const doc = await read(path, bytes);
    if (!doc.units) throw new Error(`${name}: ${doc.skipped}`);
    const sha = createHash("sha256").update(bytes).digest("hex");
    await store.upsertFile(path, doc.kind, sha, chunk(path, doc.units));
  }
}
