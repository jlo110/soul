import { basename } from "node:path";
import type { Result } from "../src/agent.ts";

export type Expect = { found: true; answer: string[]; files: string[]; not?: string[] } | { found: false };
export type Task = { id: string; kind: string; question: string; expect: Expect; absent?: string[] };
export type Grade = "correct" | "wrong" | "refused-right" | "refused-wrong" | "unverified";

/** `unverified` is the fallback after failed checks; the two refusals are a model's own `found: false`. */
export function grade(result: Pick<Result, "found" | "verified" | "text" | "citations">, expect: Expect): Grade {
  if (!result.verified) return "unverified";
  if (!result.found) return expect.found ? "refused-wrong" : "refused-right";
  if (!expect.found) return "wrong";
  const has = (source: string) => new RegExp(source, "i").test(result.text);
  const right = expect.answer.every(has) && !expect.not?.some(has);
  return right && result.citations.some((c) => expect.files.includes(basename(c.file))) ? "correct" : "wrong";
}
