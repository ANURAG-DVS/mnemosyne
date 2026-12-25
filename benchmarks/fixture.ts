import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID, randomBytes } from "node:crypto";
import { api, hash, type Config } from "../cli/core.ts";
import { initialize } from "../cli/engine/store.ts";
process.env.MNEMOSYNE_EMBEDDINGS = "false";
export async function fixture(mode: "embedded" | "server" = "embedded") {
  const root = await mkdtemp(join(tmpdir(), "mnemosyne-benchmark-"));
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  git("init", "-qb", "main");
  git("config", "user.name", "Benchmark fixture");
  git("config", "user.email", "fixture@example.test");
  await writeFile(
    join(root, "logic.ts"),
    "export function stable() { return 42; }\nexport function unrelated() { return false; }\n",
  );
  git("add", ".");
  git("commit", "-qm", "initial fixture");
  const c: Config = {
    mode,
    root,
    project: randomUUID(),
    repo: randomUUID(),
    key: randomBytes(32).toString("hex"),
    url: process.env.MNEMOSYNE_URL || "http://127.0.0.1:8787",
    capturePrompts: false,
    requestTimeoutMs: 30000,
  };
  if (mode === "embedded") {
    await mkdir(join(root, ".mnemosyne"), { mode: 0o700 });
    initialize(c, "benchmark");
  } else
    await api({ ...c, key: process.env.MNEMOSYNE_TOKEN ?? "" }, "projects", {
      project: c.project,
      repo: c.repo,
      name: "Synthetic benchmark",
      tokenHash: hash(c.key),
    });
  const event = (payload: string, extra: object = {}) => ({
    id: randomUUID(),
    project: c.project,
    repo: c.repo,
    session: "bench",
    agent: "benchmark",
    timestamp: new Date(),
    type: "observation",
    branch: git("branch", "--show-current"),
    commit: git("rev-parse", "HEAD"),
    payload,
    ...extra,
  });
  return {
    root,
    c,
    git,
    event,
    close: () => rm(root, { recursive: true, force: true }),
  };
}
