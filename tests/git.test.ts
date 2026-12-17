import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { project, hash } from "./client.ts";
import { syncGit, watchGit } from "../cli/git.ts";
test("exact file quotes preserve support while conflicting assertions are quarantined", async () => {
  const p = await project(),
    path = "src/cache.txt",
    quote = "CONVENTION: use redis cache";
  const { memory } = await p.call(
    "events",
    p.event(quote, {
      files: { [path]: hash("v1") },
      sourceQuotes: { [path]: quote },
    }),
  );
  const result = await p.call("git/sync", {
    branch: "main",
    commit: "rev2",
    files: { [path]: hash("v2") },
    excerpts: { [path]: quote + "\nnew comment" },
  });
  assert.equal(result.supported, 1);
  assert.equal((await p.call("memories/" + memory)).status, "ACTIVE");
  const a = await p.call("events", p.event("DEPENDENCY: cache.engine = redis"));
  const b = await p.call(
    "events",
    p.event("DEPENDENCY: cache.engine = memcached"),
  );
  assert.equal((await p.call("memories/" + a.memory)).status, "STALE");
  assert.equal((await p.call("memories/" + b.memory)).status, "STALE");
  const rel = await p.call("relationships");
  assert.ok(rel.some((r: any) => r.kind === "CONTRADICTS"));
});
test("Git objects reconstruct previous manifests without changing the working tree", async () => {
  const p = await project(),
    root = await mkdtemp(join(tmpdir(), "mnemo-git-"));
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  git("init", "-b", "main");
  git("config", "user.email", "synthetic@example.invalid");
  git("config", "user.name", "Synthetic");
  await mkdir(join(root, "src"));
  await writeFile(join(root, "src/file.txt"), "original");
  git("add", ".");
  git("commit", "-m", "initial");
  const old = git("rev-parse", "HEAD");
  await writeFile(join(root, "src/file.txt"), "current");
  const c = { ...p, url: "http://127.0.0.1:8787", capturePrompts: false };
  await syncGit(root, c, old);
  const snapshots = await p.call("git/snapshots/" + old);
  assert.equal(
    JSON.parse(snapshots[0].manifest)["src/file.txt"],
    hash("original"),
  );
  assert.equal(await readFile(join(root, "src/file.txt"), "utf8"), "current");
  const controller = new AbortController();
  const worker = watchGit(root, c, 100, controller.signal);
  try {
    let timeline: any[] = [];
    for (let n = 0; n < 20; n++) {
      timeline = await p.call("timeline");
      if (timeline.length >= 2) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(timeline.length >= 2);
  } finally {
    controller.abort();
    await worker;
  }
});

test("supported replacement supersedes an obsolete explicit assertion", async () => {
  const p = await project(),
    path = "src/settings.txt";
  const old = await p.call(
    "events",
    p.event("DEPENDENCY: cache.engine = redis", {
      files: { [path]: hash("old") },
    }),
  );
  const replacement = "DEPENDENCY: cache.engine = memcached";
  const newer = await p.call(
    "events",
    p.event(replacement, { files: { [path]: hash("new") } }),
  );
  await p.call("git/sync", {
    branch: "main",
    commit: "replacement-commit",
    files: { [path]: hash("new") },
    excerpts: { [path]: replacement },
  });
  assert.equal((await p.call("memories/" + old.memory)).status, "SUPERSEDED");
  assert.equal((await p.call("memories/" + newer.memory)).status, "ACTIVE");
});
test("historical snapshots survive edits but honor permanent deletion", async () => {
  const p = await project(),
    path = "src/contract.ts";
  const { memory } = await p.call(
    "events",
    p.event("API_CONTRACT: Stable original response", {
      files: { [path]: hash("v1") },
    }),
  );
  await p.call("git/sync", {
    branch: "main",
    commit: "historical-one",
    files: { [path]: hash("v1") },
  });
  await p.call(
    "memories/" + memory,
    {
      summary: "New response",
      detail: "API_CONTRACT: Updated response",
      status: "ACTIVE",
    },
    "PATCH",
  );
  let results = await p.call("search", {
    q: "original",
    commit: "historical-one",
    branch: "main",
  });
  assert.ok(results[0].detail.includes("original"));
  assert.equal(results[0].historical, true);
  await p.call("memories/" + memory, undefined, "DELETE");
  results = await p.call("search", {
    q: "original",
    commit: "historical-one",
    branch: "main",
  });
  assert.equal(results.length, 0);
});
