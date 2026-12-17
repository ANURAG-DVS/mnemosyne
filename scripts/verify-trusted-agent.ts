import { readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { api, config, flush } from "../cli/core.ts";
const root = process.env.MNEMOSYNE_AGENT_ROOT;
if (!root)
  throw Error("Set MNEMOSYNE_AGENT_ROOT to the reviewed synthetic repository");
const c = await config(root),
  started = performance.now();
const outcome = await new Promise<any>((resolve) => {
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
  child.stdout.on("data", (chunk) => {
    if (answer.length < 4096) answer += chunk.toString();
  });
  child.stderr.on("data", (chunk) => {
    for (const line of chunk.toString().split("\n"))
      if (/^error:/i.test(line)) diagnostic = line.slice(0, 400);
  });
  child.on("error", (e) => {
    clearTimeout(timer);
    resolve({
      code: -1,
      answer: "",
      timedOut: false,
      diagnostic: "Agent unavailable",
    });
  });
  child.on("exit", (code) => {
    clearTimeout(timer);
    resolve({ code, answer: answer.trim(), timedOut, diagnostic });
  });
});
await flush(root, c, { force: true });
await new Promise((r) => setTimeout(r, 500));
const sessions = await api(c, "sessions");
const report = {
  agent: "Codex CLI",
  provider: "local Ollama",
  model: "qwen2.5:0.5b",
  elapsedMs: performance.now() - started,
  ...outcome,
  observableSessions: sessions.length,
  contextAnswerCorrect: /postgresql/i.test(outcome.answer),
  liveHooksObserved: sessions.some((s: any) => s.agent === "codex"),
  trustMethod:
    "Reviewed the four generated hook commands in the supported /hooks UI",
  limits: [
    "One local context question",
    "Does not measure authenticated hosted sessions or coding task completion",
    "No paid provider configured by this test",
  ],
};
await writeFile(
  "AGENT_VERIFICATION.trusted.json",
  JSON.stringify(report, null, 2),
);
console.log(report);
