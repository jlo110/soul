import Anthropic from "@anthropic-ai/sdk";
import { DEFAULT_MODELS, type Client } from "./agent.ts";

export const envModels = (env = process.env) => ({
  cheap: env.SOUL_CHEAP_MODEL || DEFAULT_MODELS.cheap,
  strong: env.SOUL_STRONG_MODEL || DEFAULT_MODELS.strong,
});

const NO_CREDENTIALS =
  "No valid credentials: set ANTHROPIC_AUTH_TOKEN or ANTHROPIC_API_KEY (for Anthropic itself, `ant auth login` also works).";

/** The SDK reads the URL, key and token from the environment itself. */
export function makeClient(env = process.env): Client {
  // Without a key or token the SDK falls back to a stored Anthropic sign-in, and would send that to this URL.
  if (env.ANTHROPIC_BASE_URL && !env.ANTHROPIC_API_KEY && !env.ANTHROPIC_AUTH_TOKEN) throw new Error(NO_CREDENTIALS);
  return new Anthropic().beta;
}

export function errorLine(err: unknown): string {
  const { message } = err as Error;
  // With no credentials at all the SDK throws a plain Error, so there is no class to test for.
  return err instanceof Anthropic.AuthenticationError || /authentication method/i.test(message) ? NO_CREDENTIALS : message;
}
