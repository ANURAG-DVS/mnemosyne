import test from "node:test";
import assert from "node:assert/strict";
import { project, hash } from "./client.ts";
import { mkdtemp, writeFile, mkdir, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { enqueue, flush } from "../cli/core.ts";
test("authorization is applied before retrieval and mutation", async () => {
  const a = await project(),
    b = await project();
  const { memory } = await a.call(
    "events",
    a.event("DECISION: private repository choice"),
  );
  assert.equal((await b.call("search", { q: "private" })).length, 0);
  await assert.rejects(b.call("memories/" + memory), /404/);
  await assert.rejects(
    b.call("memories/" + memory, undefined, "DELETE"),
    /404/,
  );
  await assert.rejects(b.call("events", a.event("forged")), /400/);
});
test("Git sync invalidates, historical commit remains accessible and manual verification versions", async () => {
  const p = await project(),
    h = hash("v1"),
    path = "src/cache.ts";
  const { memory } = await p.call(
    "events",
    p.event("CONVENTION: use redis cache", { files: { [path]: h } }),
  );
  assert.equal(
    (
      await p.call("git/sync", {
        branch: "main",
        commit: "def456",
        files: { [path]: hash("v2") },
      })
    ).stale,
    1,
  );
  assert.equal((await p.call("search", { q: "redis" })).length, 0);
  assert.equal(
    (await p.call("search", { q: "redis", commit: "abc123" })).length,
    1,
  );
  await p.call(
    "memories/" + memory,
    {
      summary: "Use in-process cache",
      detail: "CONVENTION: use in-process cache",
      status: "ACTIVE",
    },
    "PATCH",
  );
  assert.equal((await p.call("memories/" + memory)).versions.length, 2);
  await p.call("memories/" + memory, undefined, "DELETE");
  await assert.rejects(p.call("memories/" + memory), /404/);
});
test("offline recovery, idempotent replay and project hook installation", async () => {
  const p = await project(),
    root = await mkdtemp(join(tmpdir(), "mnemo-recovery-"));
  const c = { ...p, url: "http://127.0.0.1:8787", capturePrompts: false };
  const e = p.event("TODO: add a health endpoint");
  await enqueue(root, e);
  assert.equal(await flush(root, { ...c, url: "http://127.0.0.1:1" }), 0);
  assert.equal(await flush(root, c, { force: true }), 1);
  await enqueue(root, e);
  assert.equal(await flush(root, c, { force: true }), 1);
  assert.equal((await p.call("search", { q: "health" })).length, 1);
  await writeFile(join(root, ".mnemosyne/config.json"), JSON.stringify(c));
  for (const agent of ["codex", "claude"]) {
    execFileSync(process.execPath, [resolve("cli/main.ts"), "install", agent], {
      cwd: root,
    });
    execFileSync(process.execPath, [resolve("cli/main.ts"), "install", agent], {
      cwd: root,
    });
  }
  const { readFile } = await import("node:fs/promises");
  const hooks = JSON.parse(
    await readFile(join(root, ".codex/hooks.json"), "utf8"),
  ).hooks;
  assert.equal(hooks.PostToolUse.length, 1);
  assert.equal(hooks.SessionEnd[0].hooks[0].timeout, 3);
});
test("error fingerprint matches volatile stack values and finds linked fixes", async () => {
  const p = await project();
  const { memory } = await p.call(
    "events",
    p.event("ERROR: TimeoutException at Worker.java:42"),
  );
  await p.call(
    "events",
    p.event("FIX: increase connection deadline", {
      category: "FIX",
      resolves: memory,
    }),
  );
  const hits = await p.call("search", {
    q: "",
    error: "ERROR: TimeoutException at Worker.java:87",
  });
  assert.equal(hits.length, 2);
});

test("generic REST clients obey project ignore rules before storage", async () => {
  const p = await project();
  await p.call(
    "privacy",
    { days: 30, ignoredPaths: ["private/**", "**/*.secret"] },
    "PUT",
  );
  for (const path of [
    "private/design.md",
    "src/example.secret",
    ".env.production",
  ]) {
    await assert.rejects(
      p.call(
        "events",
        p.event("FACT: forbidden source", { files: { [path]: hash("v1") } }),
      ),
      /400/,
    );
  }
  assert.equal((await p.call("search", { q: "forbidden" })).length, 0);
});
