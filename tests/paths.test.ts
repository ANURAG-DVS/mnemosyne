import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allowed, redact } from "../cli/core.ts";
test("canonical paths allow ordinary files and deny symlink escapes and ignored files", async () => {
  const root = await mkdtemp(join(tmpdir(), "mnemo-path-")),
    outside = await mkdtemp(join(tmpdir(), "mnemo-out-"));
  await writeFile(join(root, "normal.ts"), "synthetic");
  await writeFile(join(outside, "secret.txt"), "synthetic");
  await symlink(outside, join(root, "escaped"));
  await writeFile(join(root, ".mnemosyneignore"), "private/**");
  assert.equal(await allowed(root, "normal.ts"), true);
  for (const path of [
    "escaped/secret.txt",
    "../outside.txt",
    "private/config.ts",
    ".env",
    "node_modules/library.ts",
  ])
    assert.equal(await allowed(root, path), false, path);
});
test("additional token and regional identifier formats are redacted", () => {
  for (const secret of [
    "glpat-synthetic123456789",
    "sk_live_synthetic123456789",
    "ABCDE1234F",
    "1234 5678 9012",
  ])
    assert.ok(!redact(secret).includes(secret));
});
