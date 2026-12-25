import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { api, config, hash } from "../cli/core.ts";
import { syncGit } from "../cli/git.ts";
import { project } from "./client.ts";
const env = {
  ...process.env,
  MNEMOSYNE_URL: "",
  MNEMOSYNE_TOKEN: "",
  MNEMOSYNE_MODEL_DOWNLOAD: "false",
};
const run = promisify(execFile);
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "mnemo-reset-"));
  const cli = (...args: string[]) =>
    run(process.execPath, [resolve("cli/main.ts"), ...args], {
      cwd: root,
      env,
    });
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args]);
  git("init", "-q", "-b", "main");
  await writeFile(
    join(root, "AGENTS.md"),
    "INVARIANT: Never overwrite the audit trail.\n",
  );
  const original =
    "export function stable() { return 42; }\nexport function unrelated() { return false; }\n";
  await writeFile(join(root, "logic.ts"), original);
  git("add", "AGENTS.md", "logic.ts");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.test",
    "commit",
    "-qm",
    "synthetic",
  );
  await cli("init");
  const c = await config(root);
  const event = (payload: string, extra: object = {}) => ({
    id: randomUUID(),
    project: c.project,
    repo: c.repo,
    session: "test",
    agent: "test",
    timestamp: new Date().toISOString(),
    type: "result",
    branch: "main",
    commit: git("rev-parse", "HEAD").toString().trim(),
    payload,
    ...extra,
  });
  return { c, root, cli, event, original };
}
test("embedded bootstrap, process reset and cited BPE recovery without services", async () => {
  const { c, root, cli } = await fixture();
  assert.equal(c.mode, "embedded");
  assert.equal(
    (await stat(join(root, ".mnemosyne/local.db"))).mode & 0o777,
    0o600,
  );
  await cli(
    "remember",
    "ACTIVE_HANDOFF: Next step is to verify the audit record.",
  );
  const search = JSON.parse((await cli("search", "audit")).stdout);
  assert.ok(
    search.some(
      (r: any) => r.category === "INVARIANT" && r.files === "AGENTS.md",
    ),
  );
  const path = "projects/" + c.project + "/recovery-brief?budget=";
  for (const n of [300, 600, 1200, 2400]) {
    const b = await api(c, path + n);
    assert.ok(b.tokens <= n);
    assert.match(b.context, /Never overwrite/);
    assert.match(b.context, /Next step/);
    assert.equal((await api(c, path + n)).context, b.context);
  }
  await assert.rejects(api({ ...c, key: "wrong" }, path + "600"));
  await assert.rejects(api(c, path + "301"));
});
test("symbol survives unrelated edits and goes stale on a changed implementation", async () => {
  const { root, c, event, original } = await fixture();
  const quote = "return 42;";
  const m = await api(
    c,
    "events",
    event("FACT: " + quote, {
      files: { "logic.ts": hash(original) },
      sourceQuotes: { "logic.ts": quote },
    }),
  );
  const changed = original.replace("false", "true");
  await writeFile(join(root, "logic.ts"), changed);
  await syncGit(root, c);
  assert.equal((await api(c, "memories/" + m.memory)).reason, "VERIFIED_LIVE");
  await writeFile(join(root, "logic.ts"), changed.replace("42", "43"));
  await syncGit(root, c);
  assert.equal((await api(c, "memories/" + m.memory)).status, "STALE");
});
test("embedded migration retries with stable event IDs and switches only on success", async () => {
  const { c, cli, root } = await fixture(),
    ids = new Set<string>();
  let fail = true;
  const server = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    let data = "";
    for await (const chunk of req) data += chunk;
    if (req.url === "/api/v1/projects") {
      res.end(JSON.stringify([{ id: c.project, repo: c.repo }]));
      return;
    }
    if (req.url === "/api/v1/events/batch") {
      for (const e of JSON.parse(data)) ids.add(e.id);
      if (fail) res.statusCode = 503;
    }
    res.end("{}");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const url = "http://127.0.0.1:" + (server.address() as any).port;
    await assert.rejects(cli("migrate", "--to-server", url));
    assert.equal((await config(root)).mode, "embedded");
    const before = [...ids];
    assert.ok(before.length);
    fail = false;
    await cli("migrate", "--to-server", url);
    assert.deepEqual([...ids], before);
    assert.equal((await config(root)).mode, "server");
  } finally {
    server.close();
  }
});
test("server recovery isolates projects and returns a deterministic six-check brief", async () => {
  const p = await project(),
    other = await project();
  const e = p.event("INVARIANT: Always use the signed manifest");
  await p.call("events", e);
  await p.call(
    "events",
    p.event("ACTIVE_HANDOFF: Inspect the pending manifest"),
  );
  const path = "projects/" + p.project + "/recovery-brief?budget=300";
  const a = await p.call(path);
  assert.match(a.context, new RegExp(e.id));
  assert.equal(a.context, (await p.call(path)).context);
  assert.equal(Object.keys(JSON.parse(a.context.split("\n")[1])).length, 6);
  assert.ok(a.tokens <= 300);
  await assert.rejects(other.call(path));
  await assert.rejects(p.call(path.replace("300", "301")));
});
test("success after a changed target links a fix and repeated failures surface in recovery", async () => {
  const { c, event } = await fixture();
  const store = (text: string, digest: string, time: number) =>
    api(
      c,
      "events",
      event(text, {
        timestamp: new Date(1700000000000 + time).toISOString(),
        files: { "logic.ts": hash(digest) },
      }),
    );
  const failure = await store(
    "error TS2322: value is incompatible",
    "broken",
    0,
  );
  await store("error TS2322: value is incompatible", "broken", 1);
  await store("BUILD SUCCESS", "fixed", 2);
  const rows = await api(c, "relationships");
  assert.ok(
    rows.some((r: any) => r.kind === "RESOLVES" && r.target === failure.memory),
  );
  const b = await api(
    c,
    "projects/" + c.project + "/recovery-brief?budget=1200&file=logic.ts",
  );
  assert.match(b.context, /REJECTED_APPROACH/);
  assert.match(b.context, /FIX/);
});
test("migration to Spring preserves IDs, pins, votes and Git manifests", async () => {
  const { c, root, cli } = await fixture();
  const hits = await api(c, "search", { q: "audit", mode: "KEYWORD" });
  const m = hits[0];
  await api(c, "feedback", { id: m.id, vote: 1 });
  await api(
    c,
    "memories/" + m.id,
    { status: "ACTIVE", detail: m.detail, category: "INVARIANT" },
    "PATCH",
  );
  await run(
    process.execPath,
    [
      resolve("cli/main.ts"),
      "migrate",
      "--to-server",
      process.env.MNEMOSYNE_URL || "http://127.0.0.1:8787",
    ],
    {
      cwd: root,
      env: { ...env, MNEMOSYNE_TOKEN: process.env.MNEMOSYNE_TOKEN },
    },
  );
  const remote = await config(root);
  assert.equal(remote.mode, "server");
  const migrated = await api(remote, "memories/" + m.id);
  assert.equal(migrated.category, "INVARIANT");
  assert.equal(migrated.sources[0].event, m.event);
  assert.ok(migrated.versions.length);
  assert.equal(
    (await api(remote, "git/snapshots/" + m.revision + "?branch=main")).length,
    1,
  );
});
test("offline extraction recognizes five toolchains and keeps structured handoff fields", async () => {
  const { classify, durableFields } = await import("../cli/engine/signals.ts");
  const signals = [
    ["TypeError: Cannot read property", "ERROR"],
    ["main.ts(3,8): error TS2322: incompatible types", "ERROR"],
    ["Traceback (most recent call last):", "ERROR"],
    ["error[E0308]: mismatched types", "ERROR"],
    ["panic: runtime error: index out of range", "ERROR"],
    ["[ERROR] COMPILATION ERROR", "ERROR"],
    ["Never overwrite a signed manifest.", "INVARIANT"],
    ["Always use the tracked schema.", "INVARIANT"],
    ["SETTLED_DECISION: Store the schema in Git.", "SETTLED_DECISION"],
    ["DEAD_END: The previous target was read-only.", "DEAD_END"],
    ["The current target is linux-arm64.", "FACT"],
    ["The runtime reports 384 dimensions.", "FACT"],
  ];
  for (const [input, expected] of signals)
    assert.equal(classify(input), expected);
  const handoff = {
    goal: "Migrate",
    completedSteps: ["scan"],
    modifiedFiles: ["logic.ts"],
    openBlockers: [],
    exactNextStep: "Verify",
    settledDoubts: ["Token scope verified"],
  };
  assert.deepEqual(
    durableFields(
      "ACTIVE_HANDOFF",
      "ACTIVE_HANDOFF: " + JSON.stringify(handoff),
    ),
    handoff,
  );
  assert.throws(() =>
    durableFields("ACTIVE_HANDOFF", 'ACTIVE_HANDOFF: {"goal":"partial"}'),
  );
});
test("server checks symbol hashes and serves live sibling advisories", async () => {
  const p = await project(),
    quote = "return 42;",
    symbol = hash("function stable() { return 42; }");
  const m = await p.call(
    "events",
    p.event("FACT: " + quote, {
      files: { "logic.ts": hash("first") },
      sourceQuotes: { "logic.ts": quote },
      symbolHashes: { "logic.ts": symbol },
    }),
  );
  await p.call("git/sync", {
    branch: "main",
    commit: "rev2",
    dirty: true,
    files: { "logic.ts": hash("second") },
    symbols: { "logic.ts": [symbol] },
  });
  assert.equal((await p.call("memories/" + m.memory)).status, "ACTIVE");
  assert.match((await p.call("git/drift"))[0].reason, /symbol hash/);
  await p.call("claims", {
    id: randomUUID(),
    branch: "sibling",
    path: "logic.ts",
    owner: "sibling-agent",
    expires: new Date(Date.now() + 60000),
  });
  await p.call("handoff-messages", {
    id: randomUUID(),
    branch: "main",
    message: "Review the signature.",
  });
  assert.match(
    (await p.call("projects/" + p.project + "/recovery-brief?budget=1200"))
      .context,
    /sibling-agent/,
  );
});
