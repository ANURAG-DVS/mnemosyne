import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classify, passed } from "../cli/engine/signals.ts";
import { redact } from "../cli/core.ts";
const fixture = (name: string) =>
  JSON.parse(
    readFileSync(new URL("./fixtures/" + name, import.meta.url), "utf8"),
  );
test("100 multilingual coding signals meet deterministic precision", () => {
  const rows = fixture("coding-signals-100.json");
  assert.equal(rows.length, 100);
  let correct = 0,
    predicted = 0;
  for (const r of rows) {
    const category = classify(r.text);
    if (category !== "FACT") {
      predicted++;
      if (category === r.category) correct++;
    }
    assert.equal(category, r.category, r.text);
    if (r.kind === "fix") {
      assert.match(r.diff, /^--- a\//);
      assert.ok(passed.test(r.passed));
    }
    if (r.kind === "noise") assert.equal(category, "FACT");
  }
  assert.ok(correct / predicted >= 0.95);
  console.log(
    JSON.stringify({
      samples: rows.length,
      classified: predicted,
      correct,
      precision: correct / predicted,
      llmCalls: 0,
    }),
  );
});
test("redaction vectors remove synthetic credentials and personal data", () => {
  for (const v of fixture("redaction-vectors.json")) {
    const secret = v.parts ? v.parts.join("") : v.secret;
    const cleaned = redact(v.input ?? secret);
    assert.ok(!cleaned.includes(secret), v.kind);
  }
});

test("all paired fix patches apply to their source fixtures", async () => {
  const { mkdtemp, writeFile, readFile, mkdir, rm } =
    await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join, dirname } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const root = await mkdtemp(join(tmpdir(), "mnemo-patches-"));
  try {
    for (const row of fixture("coding-signals-100.json").filter(
      (r: any) => r.kind === "fix",
    )) {
      const file = join(root, row.file);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, row.before);
      execFileSync("git", ["apply", "--no-index", "-"], {
        cwd: root,
        input: row.diff,
      });
      assert.equal(await readFile(file, "utf8"), row.after);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
