import type { Unit } from "./readers.ts";

export const CHUNK_SIZE = 800;
const OVERLAP = 100;

export type Chunk = { file: string; locator: string; text: string };

/** Every chunk is an exact slice of its unit's text, so quotes can be verified against it. */
export function chunk(file: string, units: Unit[]): Chunk[] {
  const chunks: Chunk[] = [];
  for (const { text, locator } of units) {
    for (let start = 0; start < text.length; ) {
      let end = Math.min(start + CHUNK_SIZE, text.length);
      if (end < text.length) end = breakBefore(text, start + CHUNK_SIZE / 2, end);
      const slice = text.slice(start, end);
      if (slice.trim()) {
        const chars = locator.startsWith("chars ");
        chunks.push({ file, locator: chars ? `chars ${start}-${end}` : locator, text: slice });
      }
      if (end === text.length) break;
      // Overlap starts on a word boundary when there is one.
      const space = text.slice(end - OVERLAP, end - 1).search(/\s/);
      start = end - OVERLAP + space + 1;
      if (isLowSurrogate(text, start)) start--;
    }
  }
  return chunks;
}

/** Best cut in (min, max]: after a paragraph, else a line, else a word, else a hard cut. */
function breakBefore(text: string, min: number, max: number): number {
  for (const sep of ["\n\n", "\n", " "]) {
    const at = text.lastIndexOf(sep, max - sep.length);
    if (at >= min) return at + sep.length;
  }
  return isLowSurrogate(text, max) ? max - 1 : max;
}

function isLowSurrogate(text: string, i: number): boolean {
  const code = text.charCodeAt(i);
  return code >= 0xdc00 && code <= 0xdfff;
}
