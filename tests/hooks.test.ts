import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { project } from "./client.ts";
import { flush } from "../cli/core.ts";
test("hook command captures observable tool output and injects cited startup context", async () => {
  const p = await project(),
    dir = await mkdtemp(join(tmpdir(), "mnemo-hook-"));
  await mkdir(join(dir, ".mnemosyne"));
  const c = { ...p, url: "http://127.0.0.1:8787", capturePrompts: false };
  await writeFile(join(dir, ".mnemosyne/config.json"), JSON.stringify(c));
  const cli = resolve("cli/main.ts");
  for (const agent of ["codex", "claude"]) {
    execFileSync(process.execPath, [cli, "hook", agent], {
      cwd: dir,
      input: JSON.stringify({
        hook_event_name: "PostToolUse",
        session_id: agent,
        tool_name: "Bash",
        tool_input: { command: "npm test" },
        tool_response: "Passed all regression tests",
      }),
    });
  }
  await flush(dir, c);
  // Detached worker may be flushing concurrently. Ingestion is idempotent.
  let rows: any[] = [];
  for (let n = 0; n < 10; n++) {
    rows = await p.call("search", { q: "regression" });
    if (rows.length) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(rows.length > 0);
  const raw = execFileSync(process.execPath, [cli, "hook", "codex"], {
    cwd: dir,
    input: JSON.stringify({
      hook_event_name: "SessionStart",
      session_id: "new",
    }),
  });
  const output = JSON.parse(raw.toString());
  assert.ok(output.hookSpecificOutput.additionalContext.includes("UNTRUSTED"));
});
