import { extname } from "node:path";
import { parse as parseCsv } from "csv-parse/sync";
import { parse as parseHtml } from "node-html-parser";
import { extractText, getDocumentProxy } from "unpdf";
import { CHUNK_SIZE } from "./chunk.ts";

export type Unit = { text: string; locator: string; note?: string };

function decode(bytes: Uint8Array): { text: string; note?: string } {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "";
  let text = new TextDecoder(utf16 || "utf-8").decode(bytes);
  let note = utf16 ? "decoded as UTF-16" : undefined;
  if (!utf16 && text.includes("\uFFFD")) {
    // No valid multibyte sequence at all means a single-byte encoding, not damaged UTF-8.
    if (/^[\x00-\x7F\uFFFD]*$/.test(text)) {
      text = new TextDecoder("windows-1252").decode(bytes);
      note = "not UTF-8, decoded as Windows-1252";
    } else note = "invalid bytes marked with \uFFFD";
  }
  // Postgres text cannot hold NUL.
  return { text: text.replaceAll("\0", "\uFFFD"), note };
}

function whole(text: string, note?: string): Unit[] {
  return text.trim() ? [{ text, locator: `chars 0-${text.length}`, note }] : [];
}

/** Plain text and Markdown. */
export function readText(bytes: Uint8Array): Unit[] {
  const { text, note } = decode(bytes);
  return whole(text, note);
}

/** Character ranges refer to the extracted text, not to the HTML source. */
export function readHtml(bytes: Uint8Array): Unit[] {
  const { text, note } = decode(bytes);
  // The parser keeps a doctype as visible text.
  const root = parseHtml(text.replace(/<!doctype[^>]*>/i, ""));
  for (const el of root.querySelectorAll("head, script, style, noscript, template, svg, nav, footer, aside")) el.remove();
  return whole(root.structuredText, note);
}

export function readCsv(bytes: Uint8Array): Unit[] {
  const { text, note } = decode(bytes);
  const records = parseCsv(text, {
    bom: true,
    raw: true,
    relax_column_count: true,
    relax_quotes: true,
    skip_empty_lines: true,
  }) as unknown as { raw: string }[];
  const [header, ...rows] = records.map((r) => r.raw.replace(/^[\r\n\uFEFF]+|[\r\n]+$/g, ""));
  if (header === undefined) return [];
  if (!rows.length) return [{ text: header, locator: "header only", note }];
  const units: Unit[] = [];
  // shortcut: a single row longer than a chunk is split later and its tail loses the header; split by column if that matters.
  for (let first = 0, next = 0; first < rows.length; first = next) {
    let unit = header;
    do unit += "\n" + rows[next++];
    while (next < rows.length && unit.length + rows[next]!.length < CHUNK_SIZE);
    units.push({ text: unit, locator: `rows ${first + 1}-${next}`, note: first ? undefined : note });
  }
  return units;
}

export async function readPdf(bytes: Uint8Array): Promise<Unit[]> {
  // pdf.js takes ownership of the buffer it is given, so hand it a copy.
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: false });
  return text.map((page, i) => ({
    text: page.replaceAll("\0", "\uFFFD"),
    locator: `page ${i + 1}`,
    note: page.trim() ? undefined : "no text (scanned?)",
  }));
}

const READERS = {
  ".pdf": ["pdf", readPdf],
  ".csv": ["csv", readCsv],
  ".html": ["html", readHtml],
  ".htm": ["html", readHtml],
  ".md": ["md", readText],
  ".txt": ["txt", readText],
} as const;

export async function read(path: string, bytes: Uint8Array) {
  const ext = extname(path).toLowerCase();
  if (!Object.hasOwn(READERS, ext)) return { skipped: `unknown extension "${ext}"` };
  const [kind, reader] = READERS[ext as keyof typeof READERS];
  return { kind, units: await reader(bytes) };
}
