import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, mkdir, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { redact, adapt, enqueue, flush, hash } from "../cli/core.ts";
const c = {
  project: "p",
  repo: "r",
  key: "x",
  url: "http://127.0.0.1:1",
  capturePrompts: false,
};
test("both hook contracts project documented fields and drop hidden fields", async () => {
  const root = await mkdtemp(join(tmpdir(), "mnemo-"));
  for (const agent of ["codex", "claude"]) {
    const e = await adapt(root, c, agent, {
      hook_event_name: "PostToolUse",
      session_id: "s",
      tool_name: "Bash",
      tool_input: { command: "echo test" },
      tool_response: "ok",
      hidden: "private",
    });
    assert.equal(e?.session, "s");
    assert.ok(e?.payload.includes("echo test"));
    assert.ok(!e?.payload.includes("private"));
  }
  assert.equal(
    await adapt(root, c, "codex", {
      hook_event_name: "UserPromptSubmit",
      prompt: "hello",
    }),
    null,
  );
  await writeFile(join(root, ".mnemosyneignore"), "private/\n");
  assert.equal(
    await adapt(root, c, "claude", { tool_input: { file_path: "private/a" } }),
    null,
  );
});
test("offline queue survives failure with sanitized content", async () => {
  const root = await mkdtemp(join(tmpdir(), "mnemo-"));
  await enqueue(root, { password: "hunter2", tool: "test" });
  assert.equal(await flush(root, c), 0);
  const dir = join(root, ".mnemosyne/queue"),
    f = (await readdir(dir))[0];
  assert.ok(!(await readFile(join(dir, f), "utf8")).includes("hunter2"));
});
test("credential and PII formats are removed", () => {
  for (const s of [
    "password=hunter2",
    "Authorization: Bearer abc123",
    "sk-abcdefghijk",
    "john@example.com",
    "123-45-6789",
    "postgres://user:pass@localhost",
    "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----",
  ]) {
    assert.ok(redact(s).includes("[REDACTED]"), s);
  }
});
