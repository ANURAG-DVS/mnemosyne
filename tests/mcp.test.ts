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
  await p.call("events", p.event("DECISION: use PostgreSQL"));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve("cli/main.ts"), "mcp"],
    cwd: dir,
  });
  const client = new Client({ name: "contract-test", version: "1" });
  try {
    await client.connect(transport);
    assert.equal((await client.listTools()).tools.length, 7);
    const result = await client.callTool({
      name: "search_memory",
      arguments: { query: "PostgreSQL" },
    });
    assert.ok(JSON.stringify(result).includes("DECISION"));
  } finally {
    await client.close();
  }
});
