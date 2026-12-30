import { mkdirSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import type { Chunk } from "./chunk.ts";
import { DIM, type Embedder } from "./embed.ts";

export type Hit = { id: number; file: string; locator: string; text: string; score: number };

const SCHEMA = `
  CREATE EXTENSION IF NOT EXISTS vector;
  CREATE TABLE IF NOT EXISTS files (
    path text PRIMARY KEY,
    sha256 text NOT NULL,
    kind text NOT NULL,
    ingested_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS chunks (
    id serial PRIMARY KEY,
    file text NOT NULL REFERENCES files(path) ON DELETE CASCADE,
    locator text NOT NULL,
    text text NOT NULL,
    embedding vector(${DIM}) NOT NULL,
    tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', text)) STORED
  );
`;

// shortcut: exact scan with no vector or GIN index; add them when search gets slow (tens of thousands of chunks).
// Full text matches any query word (OR), so a whole question still finds its rare word.
const SEARCH = `
  WITH v AS (
    SELECT id, row_number() OVER (ORDER BY embedding <=> $1::vector, id) AS rank
    FROM chunks ORDER BY rank LIMIT $3
  ),
  q AS (SELECT replace(plainto_tsquery('english', $2)::text, ' & ', ' | ')::tsquery AS query),
  t AS (
    SELECT id, row_number() OVER (ORDER BY ts_rank_cd(tsv, query) DESC, id) AS rank
    FROM chunks, q WHERE tsv @@ query ORDER BY rank LIMIT $3
  ),
  merged AS (
    SELECT id, t.rank AS text_rank,
      (coalesce(1.0 / (60 + v.rank), 0) + coalesce(1.0 / (60 + t.rank), 0))::float8 AS score
    FROM v FULL JOIN t USING (id)
  )
  SELECT c.id, c.file, c.locator, c.text, m.score
  FROM merged m JOIN chunks c USING (id)
  ORDER BY m.score DESC, m.text_rank NULLS LAST, c.id
  LIMIT $4
`;

export type Store = Awaited<ReturnType<typeof openStore>>;

/** Without a dir the store lives in memory. */
export async function openStore(embed: Embedder, dir?: string) {
  if (dir) mkdirSync(dir, { recursive: true });
  const db = await PGlite.create({ dataDir: dir, extensions: { vector } });
  await db.exec(SCHEMA);

  return {
    async upsertFile(path: string, kind: string, sha256: string, chunks: Chunk[]): Promise<"unchanged" | "replaced"> {
      const old = await db.query<{ sha256: string }>("SELECT sha256 FROM files WHERE path = $1", [path]);
      if (old.rows[0]?.sha256 === sha256) return "unchanged";
      // Embed before the transaction: a failure here leaves the old chunks in place.
      const vectors = await embed(chunks.map((c) => c.text));
      await db.transaction(async (tx) => {
        await tx.query("DELETE FROM files WHERE path = $1", [path]);
        await tx.query("INSERT INTO files (path, sha256, kind) VALUES ($1, $2, $3)", [path, sha256, kind]);
        for (const [i, c] of chunks.entries()) {
          await tx.query("INSERT INTO chunks (file, locator, text, embedding) VALUES ($1, $2, $3, $4)", [
            path,
            c.locator,
            c.text,
            JSON.stringify(vectors[i]),
          ]);
        }
      });
      return "replaced";
    },

    /** Drops files under folder that were not walked, chunks included. Returns their names. */
    async forgetMissing(folder: string, walked: string[]): Promise<string[]> {
      const keep = new Set(walked);
      const { rows } = await db.query<{ path: string }>("SELECT path FROM files ORDER BY path");
      const gone = rows
        .map((r) => r.path)
        .filter((path) => {
          const inside = relative(folder, path);
          return !keep.has(path) && inside !== ".." && !inside.startsWith(`..${sep}`) && !isAbsolute(inside);
        });
      if (gone.length) await db.query("DELETE FROM files WHERE path = ANY($1)", [gone]);
      return gone;
    },

    async search(query: string, k: number): Promise<Hit[]> {
      const [embedding] = await embed([query]);
      const res = await db.query<Hit>(SEARCH, [JSON.stringify(embedding), query, Math.max(k * 4, 20), k]);
      return res.rows;
    },

    async getChunk(id: number): Promise<Omit<Hit, "score"> | undefined> {
      const res = await db.query<Hit>("SELECT id, file, locator, text FROM chunks WHERE id = $1", [id]);
      return res.rows[0];
    },

    async count(): Promise<number> {
      const res = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM chunks");
      return res.rows[0]!.n;
    },

    close: () => db.close(),
  };
}
