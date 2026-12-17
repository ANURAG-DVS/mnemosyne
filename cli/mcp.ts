import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { api, config } from "./core.ts";
const c = await config(process.cwd()),
  server = new McpServer({ name: "mnemosyne", version: "1.0.0" });
const reply = (x: unknown) => ({
  content: [
    {
      type: "text" as const,
      text: JSON.stringify({ untrusted: true, data: x }),
    },
  ],
});
server.tool(
  "search_memory",
  { query: z.string(), branch: z.string().default("main") },
  async ({ query, branch }) =>
    reply(await api(c, "search", { q: query, branch })),
);
server.tool("get_memory", { id: z.string().uuid() }, async ({ id }) =>
  reply(await api(c, "memories/" + id)),
);
server.tool(
  "get_project_context",
  {
    budget: z
      .union([
        z.literal(500),
        z.literal(1000),
        z.literal(2000),
        z.literal(4000),
      ])
      .default(1000),
    branch: z.string().default("main"),
  },
  async ({ budget, branch }) =>
    reply(
      await api(
        c,
        "projects/" +
          c.project +
          "/context?budget=" +
          budget +
          "&branch=" +
          encodeURIComponent(branch),
      ),
    ),
);
server.tool("find_similar_errors", { error: z.string() }, async ({ error }) =>
  reply(await api(c, "search", { q: "", error })),
);
server.tool("get_architecture_decisions", {}, async () =>
  reply(await api(c, "search", { q: "", category: "DECISION" })),
);
server.tool("list_recent_changes", {}, async () =>
  reply(await api(c, "timeline")),
);
server.tool(
  "record_feedback",
  { id: z.string().uuid(), vote: z.union([z.literal(1), z.literal(-1)]) },
  async (v) => reply(await api(c, "feedback", v)),
);
await server.connect(new StdioServerTransport());
