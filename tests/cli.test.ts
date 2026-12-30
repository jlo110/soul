import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

test("one store, two directories with the same layout: neither ingest removes the other's files", () => {
  const root = mkdtempSync(join(tmpdir(), "soul-"));
  const env = { ...process.env, SOUL_DB: join(root, "db"), SOUL_FAKE_EMBED: "1" };
  const soul = (cwd: string, ...args: string[]) =>
    execFileSync(process.execPath, ["--import", import.meta.resolve("tsx"), cli, ...args], { cwd, env, encoding: "utf8" });
  try {
    for (const name of ["one", "two"]) {
      mkdirSync(join(root, name, "docs"), { recursive: true });
      writeFileSync(join(root, name, "docs", "a.txt"), `the ${name} lantern`);
      assert.equal(soul(join(root, name), "ingest", "docs"), "docs/a.txt: ingested 1 chunks\n");
    }
    const found = soul(join(root, "one"), "search", "lantern");
    assert.match(found, / docs\/a\.txt /);
    assert.match(found, /\.\.\/two\/docs\/a\.txt /);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
