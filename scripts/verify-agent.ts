import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { project } from "../tests/client.ts";
import { flush } from "../cli/core.ts";
const p = await project("local-codex-integration");
const root = await mkdtemp(join(tmpdir(), "mnemo-agent-"));
const git = (...args: string[]) =>
  execFileSync("git", ["-C", root, ...args], { stdio: "ignore" });
git("init", "-b", "main");
git("config", "user.name", "Synthetic");
git("config", "user.email", "synthetic@example.invalid");
await writeFile(
  join(root, "README.md"),
  "Synthetic integration test repository.\n",
);
git("add", ".");
git("commit", "-m", "initial");
const c = {
  ...p,
  url: process.env.MNEMOSYNE_URL || "http://127.0.0.1:8787",
  capturePrompts: false,
};
await mkdir(join(root, ".mnemosyne"));
await writeFile(join(root, ".mnemosyne/config.json"), JSON.stringify(c), {
  mode: 0o600,
});
execFileSync(process.execPath, [resolve("cli/main.ts"), "install", "codex"], {
  cwd: root,
  stdio: "ignore",
});
await p.call(
  "events",
  p.event("ARCHITECTURE: This repository uses PostgreSQL for persistence.", {
    type: "manual",
  }),
);
const started = performance.now();
const result = await new Promise<{
  code: number | null;
  answer: string;
  timedOut: boolean;
  diagnostic?: string;
}>((resolve) => {
  const child = spawn(
    "codex",
    [
      "exec",
      "--oss",
      "--local-provider",
      "ollama",
      "--model",
      "qwen2.5:0.5b",
      "--config",
      'model_reasoning_effort="none"',
      "--ephemeral",
      "--sandbox",
      "read-only",
      "--skip-git-repo-check",
      "--config",
      "projects." + JSON.stringify(root) + '.trust_level="trusted"',
      "-C",
      root,
      "What persistence database does this repository use? Use only supplied project context. Answer with just the database name.",
    ],
    { stdio: ["ignore", "pipe", "pipe"], detached: true },
  );
  let answer = "",
    diagnostic = "",
    timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      process.kill(-child.pid!, "SIGTERM");
    } catch {}
  }, 45000);
  child.stderr.on("data", (chunk) => {
    for (const line of chunk.toString().split("\n"))
      if (/^error:|^Error:/i.test(line)) diagnostic = line.slice(0, 400);
  });
  child.stdout.on("data", (chunk) => {
    if (answer.length < 4096) answer += chunk.toString();
  });
  child.on("error", () => {
    clearTimeout(timer);
    resolve({ code: -1, answer: "", timedOut: false });
  });
  child.on("exit", (code) => {
    clearTimeout(timer);
    resolve({ code, answer: answer.trim(), timedOut, diagnostic });
  });
});
await flush(root, c, { force: true });
await new Promise((r) => setTimeout(r, 500));
const sessions = await p.call("sessions");
const report = {
  agent: "Codex CLI",
  provider: "local Ollama",
  model: "qwen2.5:0.5b",
  elapsedMs: performance.now() - started,
  ...result,
  observableSessions: sessions.length,
  contextAnswerCorrect: /postgresql/i.test(result.answer),
  liveHooksObserved: sessions.some((s: any) => s.agent === "codex"),
  limits: [
    "One local context question",
    "Does not measure authenticated hosted sessions or coding task completion",
    "No paid provider configured by this test",
  ],
};
await writeFile("AGENT_VERIFICATION.json", JSON.stringify(report, null, 2));
console.log(report);
