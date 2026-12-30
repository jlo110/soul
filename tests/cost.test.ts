import assert from "node:assert/strict";
import { test } from "node:test";
import type Anthropic from "@anthropic-ai/sdk";

// The table is built when the module loads, so the variable is set first.
process.env.SOUL_RATES = JSON.stringify({ "made-up": { input: 1, output: 2, cacheWrite: 3, cacheRead: 4 } });
const { parseRates, spend } = await import("../src/cost.ts");

const cost = (usage: object) => spend({ model: "made-up", usage: usage as Anthropic.Beta.BetaUsage });

test("a SOUL_RATES entry prices its model exactly", () => {
  const usage = { input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: 30, cache_read_input_tokens: 40 };
  // (10*1 + 20*2 + 30*3 + 40*4) / 1e6
  assert.ok(Math.abs(cost(usage).usd - 0.0003) < 1e-12);
  assert.equal(cost(usage).unpriced, undefined);
});

test("usage with only input and output tokens works", () => {
  assert.ok(Math.abs(cost({ input_tokens: 10, output_tokens: 20 }).usd - 0.00005) < 1e-12);
});

test("bad SOUL_RATES is an error, not a silent fallback", () => {
  for (const json of ["{", "[]", "null", '{"m": 1}', '{"m": {"input": 1}}', '{"m": {"input": "1", "output": 2, "cacheWrite": 0, "cacheRead": 0}}']) {
    assert.throws(() => parseRates(json), /SOUL_RATES must be JSON/, json);
  }
  assert.deepEqual(parseRates(undefined), {});
});
