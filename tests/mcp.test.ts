import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { project } from "./client.ts";
test("MCP tools discover and retrieve evidence over stdio", async () => {
  const p = await project(),
    dir = await mkdtemp(join(tmpdir(), "mnemo-mcp-"));
  await mkdir(join(dir, ".mnemosyne"));
  await writeFile(
    join(dir, ".mnemosyne/config.json"),
    JSON.stringify({ ...p, url: "http://127.0.0.1:8787" }),
  );
  const recorded = await p.call(
    "events",
    p.event(
      "DECISION: use PostgreSQL " +
        "Synthetic engineering context. ".repeat(100),
    ),
  );
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve("cli/main.ts"), "mcp"],
    cwd: dir,
  });
  const client = new Client({ name: "contract-test", version: "1" });
  try {
    await client.connect(transport);
    assert.equal((await client.listTools()).tools.length, 8);
    const result = await client.callTool({
      name: "mnemosyne_search_index",
      arguments: { query: "PostgreSQL" },
    });
    assert.ok(JSON.stringify(result).includes("DECISION"));
    assert.ok(
      !JSON.stringify(result).includes(
        "Synthetic engineering context. Synthetic engineering context.",
      ),
    );
    const evidence = await client.callTool({
      name: "mnemosyne_get_evidence",
      arguments: { ids: [recorded.memory] },
    });
    assert.ok(
      JSON.stringify(evidence).includes("Synthetic engineering context."),
    );
    assert.equal((await client.listResources()).resources.length, 3);
    const claim = await client.callTool({
      name: "mnemosyne_handoff",
      arguments: { action: "claim", owner: "fixture", path: "src/logic.ts" },
    });
    assert.notEqual(claim.isError, true);
    const check = await client.callTool({
      name: "mnemosyne_check_before_edit",
      arguments: { files: ["src/logic.ts"] },
    });
    assert.notEqual(check.isError, true);
    assert.ok((await p.call("telemetry")).saved_tokens > 0);
  } finally {
    await client.close();
  }
});
