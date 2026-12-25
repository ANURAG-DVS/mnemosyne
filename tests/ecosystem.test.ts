import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { syncDocs } from "../cli/adapters/team.ts";
import { install } from "../cli/adapters/install.ts";
import { api, config } from "../cli/core.ts";
import { radar, record } from "../cli/mcp/tools.ts";
const entry = resolve("cli/main.ts");

test("all six installers preserve existing entries and are idempotent", async () => {
  const root = await mkdtemp(join(tmpdir(), "mnemo-adapters-"));
  await writeFile(
    join(root, ".mcp.json"),
    '{"mcpServers":{"existing":{"command":"preserve"}}}',
  );
  await install(root, "--all", entry);
  const paths = [
    ".mcp.json",
    ".claude/settings.local.json",
    ".codex/hooks.json",
    ".codex/config.toml",
    ".cursor/mcp.json",
    ".cursor/rules/mnemosyne-protocol.mdc",
    ".windsurf/mnemosyne-mcp.json",
    ".windsurf/rules/mnemosyne-protocol.md",
    "opencode.json",
    ".gemini/settings.json",
    "GEMINI.md",
  ];
  const prior = await Promise.all(
    paths.map((p) => readFile(join(root, p), "utf8")),
  );
  await install(root, "--all", entry);
  assert.deepEqual(
    await Promise.all(paths.map((p) => readFile(join(root, p), "utf8"))),
    prior,
  );
  assert.equal(JSON.parse(prior[0]).mcpServers.existing.command, "preserve");
  assert.ok(JSON.parse(prior[1]).hooks.PreCompact);
});

test("real linked worktrees share memory and surface sibling collisions and dead ends", async () => {
  const base = await mkdtemp(join(tmpdir(), "mnemo-worktrees-")),
    root = join(base, "main"),
    sibling = join(base, "sibling");
  const git = (...a: string[]) =>
    execFileSync("git", a, { cwd: base, stdio: "pipe" });
  git("init", "-qb", "main", root);
  await writeFile(
    join(root, "logic.ts"),
    "export function stable() { return 42; }\n",
  );
  git("-C", root, "add", ".");
  git(
    "-C",
    root,
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.test",
    "commit",
    "-qm",
    "fixture",
  );
  git("-C", root, "worktree", "add", "-qb", "sibling", sibling);
  execFileSync(process.execPath, [entry, "init"], {
    cwd: root,
    env: { ...process.env, MNEMOSYNE_URL: "", MNEMOSYNE_TOKEN: "" },
  });
  const a = await config(root),
    b = await config(sibling);
  assert.equal(a.repo, b.repo);
  assert.notEqual(a.worktreeId, b.worktreeId);
  const [dead, claim] = await Promise.all([
    record(a, {
      category: "DEAD_END",
      text: "Rejected synthetic experiment",
      files: ["logic.ts"],
    }),
    api(b, "coordination/claim", {
      id: randomUUID(),
      branch: "sibling",
      path: "logic.ts",
      owner: "claude",
      worktree: b.worktreeId,
      ttl: 60,
    }),
  ]);
  assert.equal((await radar(a, ["logic.ts"])).claims[0].id, claim.id);
  assert.equal(
    (await radar(b, ["logic.ts"])).memories.find(
      (r: any) => r.id === dead.memory,
    ).branch,
    "main",
  );
  assert.equal(
    (await api(b, "memories/" + dead.memory)).worktree_id,
    a.worktreeId,
  );
  const decisions = await Promise.all([
    record(a, {
      category: "SETTLED_DECISION",
      text: "DECISION: fixture.mode = internal",
      files: ["logic.ts"],
    }),
    record(b, {
      category: "SETTLED_DECISION",
      text: "DECISION: fixture.mode = public",
      files: ["logic.ts"],
    }),
  ]);
  for (const d of decisions)
    assert.equal((await api(a, "memories/" + d.memory)).status, "ACTIVE");
  const conflict = await record(b, {
    category: "SETTLED_DECISION",
    text: "DECISION: fixture.mode = staging",
    files: ["logic.ts"],
  });
  assert.equal((await api(a, "memories/" + conflict.memory)).status, "STALE");
  assert.equal(
    (await api(a, "memories/" + decisions[0].memory)).status,
    "ACTIVE",
  );
  await api(b, "coordination/release", {
    id: claim.id,
    owner: "claude",
    worktree: b.worktreeId,
  });
  assert.equal((await radar(a, ["logic.ts"])).claims.length, 0);
  const pin = await record(a, {
    category: "INVARIANT",
    text: "Keep the fixture audit record.",
  });
  await record(a, { category: "INVARIANT", text: "Unreviewed draft." });
  const item = await api(a, "memories/" + pin.memory);
  await api(
    a,
    "memories/" + pin.memory,
    { status: "ACTIVE", summary: item.summary, detail: item.detail },
    "PATCH",
  );
  await syncDocs(a, true);
  const team = await readFile(join(root, ".mnemosyne/team.jsonl"), "utf8");
  assert.equal(team.trim().split("\n").length, 1);
  assert.match(team, /Keep the fixture audit record/);
  assert.match(
    await readFile(join(root, "AGENTS.md"), "utf8"),
    /MNEMOSYNE:START/,
  );
  await syncDocs(a, true);
  assert.equal(
    await readFile(join(root, ".mnemosyne/team.jsonl"), "utf8"),
    team,
  );
});
