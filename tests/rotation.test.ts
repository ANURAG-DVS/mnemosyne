import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { project, hash } from "./client.ts";
test("CLI recovers a token rotation interrupted after server commit", async () => {
  const p = await project(),
    root = await mkdtemp(join(tmpdir(), "mnemo-rotate-"));
  await mkdir(join(root, ".mnemosyne"));
  const c = {
    project: p.project,
    repo: p.repo,
    key: p.key,
    url: "http://127.0.0.1:8787",
    capturePrompts: false,
  };
  await writeFile(join(root, ".mnemosyne/config.json"), JSON.stringify(c));
  const next = randomBytes(32).toString("hex");
  await writeFile(join(root, ".mnemosyne/rotation.pending"), next, {
    mode: 0o600,
  });
  await p.call("privacy/token", { tokenHash: hash(next) });
  execFileSync(process.execPath, [resolve("cli/main.ts"), "rotate-token"], {
    cwd: root,
  });
  assert.equal(
    JSON.parse(await readFile(join(root, ".mnemosyne/config.json"), "utf8"))
      .key,
    next,
  );
  assert.ok(
    !(await readdir(join(root, ".mnemosyne"))).includes("rotation.pending"),
  );
});
