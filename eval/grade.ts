import { basename } from "node:path";
import type { Result } from "../src/agent.ts";

export type Expect = { found: true; answer: string[]; file: string } | { found: false };
export type Task = { id: string; kind: string; question: string; expect: Expect; absent?: string[] };
export type Grade = "correct" | "wrong" | "refused-right" | "refused-wrong";

/** The unverified fallback counts as a refusal: it has found false. */
export function grade(result: Pick<Result, "found" | "verified" | "text" | "citations">, expect: Expect): Grade {
  if (!result.found || !result.verified) return expect.found ? "refused-wrong" : "refused-right";
  if (!expect.found) return "wrong";
  const matches = expect.answer.every((source) => new RegExp(source, "i").test(result.text));
  return matches && result.citations.some((c) => basename(c.file) === expect.file) ? "correct" : "wrong";
}
