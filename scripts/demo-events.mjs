import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const { config, api } = await import(
  pathToFileURL(join(process.argv[2], "dist/cli/core.js"))
);
const c = await config(process.cwd());
const event = (payload, extra = {}) => ({
  id: randomUUID(),
  project: c.project,
  repo: c.repo,
  session: "demo",
  agent: "demo",
  type: "result",
  timestamp: new Date(),
  branch: "main",
  commit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  payload,
  ...extra,
});
const failure = await api(c, "events", event("ERROR: Retry limit exceeded."));
await writeFile(
  "retry.ts",
  "export function retry(limit = 3) { return Math.max(0, Math.min(limit, 3)); }\n",
);
execFileSync("git", ["commit", "-qam", "Bound retry limit"]);
await api(
  c,
  "events",
  event("FIX: Validate retry limit before execution.", {
    resolves: failure.memory,
  }),
);
const client = new Client({ name: "demo", version: "1" });
try {
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [join(process.argv[2], "dist/cli/main.js"), "mcp"],
      cwd: process.cwd(),
    }),
  );
  for (const [name, args] of [
    ["mnemosyne_check_before_edit", { files: ["retry.ts"] }],
    ["mnemosyne_recover_context", { budget: 600 }],
  ]) {
    const result = await client.callTool({ name, arguments: args });
    assert.notEqual(result.isError, true, name);
    const content = result.content?.find((item) => item.type === "text");
    console.log(
      "\n== " +
        name +
        " ==\n" +
        (content?.text ?? "No text returned").slice(0, 700),
    );
  }
} finally {
  await client.close();
}
