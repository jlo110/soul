export type Embedder = (texts: string[]) => Promise<number[][]>;

export const DIM = 384;
const MODEL = "Xenova/all-MiniLM-L6-v2";
const BATCH = 32;

/** Local model, no API key. Downloads once on first use. */
export function localEmbedder(): Embedder {
  let pipe: Promise<(texts: string[], opts: object) => Promise<{ tolist(): number[][] }>> | undefined;
  return async (texts) => {
    pipe ??= import("@huggingface/transformers").then(
      ({ pipeline }) => pipeline("feature-extraction", MODEL, { dtype: "fp32" }) as any,
    );
    const run = await pipe;
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += BATCH) {
      out.push(...(await run(texts.slice(i, i + BATCH), { pooling: "mean", normalize: true })).tolist());
    }
    return out;
  };
}

/** Hashed bag of words, for offline tests. Not semantic. */
export const fakeEmbedder: Embedder = async (texts) =>
  texts.map((text) => {
    const v = new Array<number>(DIM).fill(0);
    v[0] = 0.01; // cosine distance is undefined for an all-zero vector
    for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
      let h = 0;
      for (const c of word) h = (h * 31 + c.codePointAt(0)!) >>> 0;
      v[h % DIM]! += 1;
    }
    return v;
  });
