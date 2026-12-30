import type Anthropic from "@anthropic-ai/sdk";

// US dollars per million tokens. Source: Anthropic model table and prompt-caching docs, as of 2026-12-10
// (5-minute cache writes are 1.25x input). The older Opus models are the server-side fallback targets.
const RATES: Record<string, { input: number; output: number; cacheWrite: number; cacheRead: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
  "claude-opus-5-6": { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  "claude-opus-5-5": { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
};

// The server picks the fallback model, and the call is already paid: an unlisted one is charged the highest rates.
const top = (key: "input" | "output" | "cacheWrite" | "cacheRead") => Math.max(...Object.values(RATES).map((r) => r[key]));
const TOP = { input: top("input"), output: top("output"), cacheWrite: top("cacheWrite"), cacheRead: top("cacheRead") };

export type Spend = { input: number; output: number; cacheWrite: number; cacheRead: number; usd: number; unpriced?: true };

/** Tokens and dollars of one response, counting every model that ran for it. */
export function spend(response: Pick<Anthropic.Beta.BetaMessage, "model" | "usage">): Spend {
  const total: Spend = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, usd: 0 };
  const { usage } = response;
  for (const part of usage.iterations?.length ? usage.iterations : [usage]) {
    const model = ("model" in part && part.model) || response.model;
    if (!RATES[model]) total.unpriced = true;
    const rate = RATES[model] ?? TOP;
    const input = part.input_tokens;
    const output = part.output_tokens;
    const cacheWrite = part.cache_creation_input_tokens ?? 0;
    const cacheRead = part.cache_read_input_tokens ?? 0;
    // Haiku 5.5 bills every rate 5x when the prompt is longer than 100K tokens.
    const tier = model === "claude-haiku-5-5" && input + cacheWrite + cacheRead > 100_000 ? 5 : 1;
    total.input += input;
    total.output += output;
    total.cacheWrite += cacheWrite;
    total.cacheRead += cacheRead;
    total.usd +=
      (tier * (input * rate.input + output * rate.output + cacheWrite * rate.cacheWrite + cacheRead * rate.cacheRead)) /
      1e6;
  }
  return total;
}
