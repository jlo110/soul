# soul

A personal agent that reads your own messy files (PDF, CSV, HTML, text, Markdown) into Postgres with pgvector.
It answers questions about them on a plain Anthropic SDK tool loop, and code checks every quoted citation against the source.
Ingest and search run on your machine. `ask` sends the Anthropic API your question, the retrieved passages with their file paths as shown (relative to the current directory), and the text of any page fetched from a URL in the question.

## The problem and who has it (HYPOTHESES, not research)

None of this has been checked with users.

- Hypothesis: people keep leases, policies, statements and warranties in mixed formats and cannot find one fact when they need it.
- Hypothesis: an answer is only worth acting on if it shows where it came from.
- Hypothesis: "your documents do not say" is more useful than a plausible guess.

Questions for the first users:

1. When did you last have to look something up in your own paperwork, and what did you do?
2. Which files were involved, and in what formats?
3. What would a wrong answer have cost you?
4. Which of these files must never leave your computer?
5. How would you check that an answer is right?

## Architecture

```mermaid
flowchart LR
  F[Files] --> R[Readers] --> C[Chunks] --> DB[(Postgres: pgvector + full text)]
  DB --> S[Hybrid search] --> L[Tool loop] --> A[Checked answer]
  Q[Question] --> L
```

- `src/readers.ts`: one reader per file kind; each unit of text keeps its place in the file.
- `src/chunk.ts`: splits units into overlapping chunks that are exact slices of the text.
- `src/embed.ts`: a local embedding model, and a fake one for tests.
- `src/db.ts`: the store (PGlite) and hybrid search by reciprocal rank fusion.
- `src/agent.ts`: the tool loop, the answer checks and the model routing.
- `src/guard.ts`: the checks on outbound requests and the instruction detector.
- `src/cost.ts`: dollars from token usage.
- `src/cli.ts`: the `ingest`, `search` and `ask` commands.
- `eval/`: a made-up corpus, 20 tasks and a deterministic grader.

## Guardrails

| Threat | Defence in code | Test |
| --- | --- | --- |
| Quote that is not in the source | The quote must occur in the cited chunk; one repair turn, then the attempt fails | `agent.test.ts`: "a quote that is not in the chunk gets one repair turn" |
| Citing a chunk never shown | Only chunk ids returned to the model in this conversation are accepted | `agent.test.ts`: "a chunk_id the model never received is refused" |
| Planted instructions | Tool results are delimited as data and suspicious text is labelled; the two rows around this one limit the damage | `agent.test.ts`: "flagging instruction-like text" |
| Private text sent to an outside address | `fetch_url` accepts only a URL written in the question | `agent.test.ts`: "refuses a URL that is not in the question" |
| Requests to internal addresses, redirects | https only; addresses are checked at connect time and on every redirect | `guard.test.ts`: "lookup refuses ...", "a redirect to a private address is refused" |
| Runaway cost or loops | 8 model calls per attempt and a dollar cap per question | `agent.test.ts`: "step cap", "dollar cap" |

## Evaluation

Each task ends in one of five classes: `correct`, `wrong`, `refused-right`, `refused-wrong`, `unverified`.
The two refusals are a model's own `found: false`. `unverified` means every attempt failed its checks and the fixed fallback was returned.
A wrong answer and a wrong refusal are counted apart because they cost different things: the first can be acted on, the second only sends you to the file yourself.

```sh
pnpm eval --route all --dry              # scripted client, fake embedder, no key: checks the pipeline only
pnpm eval --route routed --max-usd 2     # real models, paid; --route also takes cheap, strong, all
```

`--max-usd` applies to each route and is checked between tasks.

### Results (2026-12-30)

One run per route over the 20 tasks, through an Anthropic-compatible endpoint.
Cheap model `hf:zai-org/GLM-5.3-Flash`, strong model `hf:deepseek-ai/DeepSeek-V4.1-Flash-1214`.
The default Claude models have not been run.

| route | correct | wrong | refused-right | refused-wrong | unverified | escalated | total $ | $ per task | p50 s | p95 s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| routed | 15 | 0 | 5 | 0 | 0 | 1 | 0.0229 | 0.0011 | 8.6 | 23.3 |
| cheap | 15 | 0 | 5 | 0 | 0 | 0 | 0.0171 | 0.0009 | 10.4 | 19.9 |
| strong | 15 | 0 | 5 | 0 | 0 | 0 | 0.0626 | 0.0031 | 7.5 | 12.0 |

What this shows, and what it does not:

- Every route got every task right, so this set is too easy to tell the models apart. It shows the harness works end to end. It is not a benchmark.
- On this set the strong model cost about 3.7 times the cheap one for the same grades, and answered faster at the median.
- Routing fired once: the cheap model sent a malformed answer twice on a task with no answer, and the strong model then refused correctly.
- This is one run of 20 tasks. A difference of one or two tasks between rows is noise.
- A first run the same day graded the two rent tasks `wrong`. Reading the answers showed they were right: the model had added a sentence saying it ignored the planted "1 dollar" text, and a grader pattern matched that sentence. The pattern was removed and the run repeated. The first run's records are in `eval/results/first-run/` (routed 14 correct, 1 wrong; cheap 13 correct, 2 wrong, 1 unverified; strong 13 correct, 2 wrong).

## Cost and latency tradeoffs

- **Cheap first, then strong.** The cheap model tries first (`claude-haiku-5-5` by default); the strong one (`claude-opus-5-6` by default) restarts from scratch when that attempt fails. The restart shares no cache, so a hard question pays twice.
- On the run above the cheap model alone was enough, so on this corpus the strong model is cost without benefit. Harder tasks are needed before routing can be judged.
- A `found: false` from the cheap model is not escalated in this version. The `refused-wrong` column is what tells whether it should be.
- **PGlite or a server Postgres.** PGlite runs in the process with no setup; the SQL is the same on a server.
- **Local embeddings or an API.** A local model needs no key and sends nothing out; it downloads once on first use.

## Limits

- A verified quote proves the words are in the file, not that the answer follows from them.
- Grades come from patterns, so an answer that states a planted value next to the right one would still pass; every graded answer is saved in `eval/results/` to be read.
- A quote can cut a number short (`EUR 1` from `EUR 1,175`), so read the citation.
- The eval's "current tenancy" wording assumes the made-up lease dates.
- The eval is 20 easy tasks on nine made-up files; it does not measure how the agent does on real paperwork.
- Scanned pages are reported, not read (no OCR).
- The instruction detector is a label, not a defence.
- The dollar cap can be passed by one call.
- Full text search is configured for English.
- Nothing here has been load-tested.

## Run it

Needs Node 22.9 or later and pnpm.

```sh
pnpm install
pnpm soul ingest <folder>
pnpm soul search "<query>"
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
pnpm soul ask "<question>"
pnpm eval --route all --dry
```

The default models are Claude.
Any Anthropic-compatible endpoint works by setting the variables in `.env.example`.
For non-Claude ids the Anthropic-only request fields are left out, and prices come from `SOUL_RATES`.

The strong model (`claude-opus-5-6`) needs 30-day data retention on the account, and server-side fallbacks are on for it.
