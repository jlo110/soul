import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { basename } from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import { runAgent, type Client } from "../src/agent.ts";
import { openStore } from "../src/db.ts";
import { fakeEmbedder, localEmbedder } from "../src/embed.ts";
import { envModels, errorLine, makeClient } from "../src/env.ts";
import { grade, type Grade, type Task } from "./grade.ts";
import { ingestCorpus } from "./ingest.ts";

/** A fixed policy, no model: search with the question, then quote the start of the top hit. */
const dryClient: Client = {
  messages: {
    async create({ model, messages }) {
      let call = { name: "search_docs", input: { query: messages[0]!.content } as object };
      if (messages.length > 1) {
        const shown = (messages[2]!.content as Anthropic.Beta.BetaToolResultBlockParam[])[0]!.content as string;
        const hit = /\[(\d+)\] .*\n([\s\S]*?)(?=\n\n\[\d+\] |\n<\/untrusted_data>)/.exec(shown);
        const quote = hit?.[2]!.slice(0, 40) ?? "";
        const citations = hit ? [{ chunk_id: Number(hit[1]), quote }] : [];
        call = { name: "answer", input: { found: Boolean(hit), text: quote, citations } };
      }
      const content = [{ type: "tool_use", id: `dry${messages.length}`, ...call }];
      const usage = { input_tokens: 0, output_tokens: 0 };
      return { model, content, stop_reason: "tool_use", usage } as unknown as Anthropic.Beta.BetaMessage;
    },
  },
};

const ROUTES = ["routed", "cheap", "strong"] as const;
const { values } = parseArgs({
  options: { route: { type: "string" }, dry: { type: "boolean" }, "max-usd": { type: "string", default: "2" } },
});
const routes = values.route === "all" ? ROUTES : ROUTES.filter((r) => r === values.route);
const maxUsd = Number(values["max-usd"]);
// A cap that does not parse must not mean "no cap".
if (!routes.length || !(maxUsd > 0)) {
  console.error("usage: eval --route routed|cheap|strong|all [--dry] [--max-usd N]");
  process.exit(1);
}

const tasks = JSON.parse(readFileSync(new URL("tasks.json", import.meta.url), "utf8")) as Task[];
const fail = (err: unknown): never => {
  console.error(errorLine(err));
  process.exit(1);
};
let client = dryClient;
try {
  if (!values.dry) client = makeClient();
} catch (err) {
  fail(err);
}
const models = envModels();
const store = await openStore(values.dry ? fakeEmbedder : localEmbedder());
await ingestCorpus(store);

const results = new URL("results/", import.meta.url);
mkdirSync(results, { recursive: true });
const save = (name: string, data: object) => writeFileSync(new URL(name, results), JSON.stringify(data, null, 2) + "\n");

/** Nearest-rank percentile of the task times, in seconds. */
const percentile = (ms: number[], p: number) =>
  ms.length ? ([...ms].sort((a, b) => a - b)[Math.ceil(p * ms.length) - 1]! / 1000).toFixed(1) : "-";

const rows: string[] = [];
const notes: string[] = [];
const dryRuns: object[] = [];
for (const route of routes) {
  type Answer = { found: boolean; verified: boolean; text: string; citations: object[] };
  const records: (Answer & { id: string; grade: Grade; route: string; attempts: object[]; usd: number; ms: number })[] = [];
  let usd = 0;
  for (const task of tasks) {
    // Checked between tasks: the run can pass the budget by one question's cost.
    if (usd >= maxUsd) break;
    const result = await runAgent({ client, store, question: task.question, route, models }).catch(fail);
    usd += result.run.usd;
    const { attempts, ms } = result.run;
    const { found, verified, text } = result;
    // Base names only: results files are committed and must not carry machine paths.
    const citations = result.citations.map((c) => ({ file: basename(c.file), locator: c.locator, quote: c.quote }));
    const answer = { found, verified, text, citations };
    records.push({ id: task.id, grade: grade(result, task.expect), route, ...answer, attempts, usd: result.run.usd, ms });
    // Saved after every task, so a failed request does not lose what was already paid for.
    if (!values.dry) save(`${route}.json`, { route, maxUsd, tasks: tasks.length, records });
  }
  dryRuns.push({ route, records });
  const count = (g: Grade) => records.filter((r) => r.grade === g).length;
  const times = records.map((r) => r.ms);
  rows.push(
    `| ${[
      route,
      count("correct"),
      count("wrong"),
      count("refused-right"),
      count("refused-wrong"),
      count("unverified"),
      records.filter((r) => r.attempts.length > 1).length,
      usd.toFixed(4),
      (usd / (records.length || 1)).toFixed(4),
      percentile(times, 0.5),
      percentile(times, 0.95),
    ].join(" | ")} |`,
  );
  if (records.length < tasks.length) notes.push(`${route}: stopped at the budget after ${records.length}/${tasks.length} tasks`);
}
await store.close();

if (values.dry) save("dry.json", { dry: true, note: "scripted client, not a model result", runs: dryRuns });
const head = values.dry ? "route (DRY)" : "route";
console.log(`| ${head} | correct | wrong | refused-right | refused-wrong | unverified | escalated | total $ | $ per task | p50 s | p95 s |`);
console.log(`|${" --- |".repeat(11)}`);
console.log([...rows, ...notes].join("\n"));
