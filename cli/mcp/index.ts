import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { api, config, git } from "../core.ts";
import {
  branch,
  compactIndex,
  envelope,
  radar,
  record,
  tokens,
} from "./tools.ts";

const c = await config(process.cwd()),
  server = new McpServer({ name: "mnemosyne", version: "2.0.0" });
const reply = (data: unknown) => ({
  content: [{ type: "text" as const, text: envelope(data) }],
});
const id = z.string().uuid(),
  paths = z.array(z.string().max(256)).max(16);
const kinds = z.enum([
  "INVARIANT",
  "SETTLED_DECISION",
  "DEAD_END",
  "FIX",
  "ACTIVE_HANDOFF",
]);
server.tool(
  "mnemosyne_recover_context",
  "Recover pinned constraints and the next step following compaction.",
  {
    budget: z
      .union([z.literal(300), z.literal(600), z.literal(1200), z.literal(2400)])
      .default(600),
  },
  async ({ budget }) => {
    const query = new URLSearchParams({
      branch: branch(c),
      budget: String(budget),
      head: git(c.root!, "rev-parse", "HEAD"),
    });
    const out = await api(
      c,
      "projects/" + c.project + "/recovery-brief?" + query,
    );
    return { content: [{ type: "text", text: out.context }] };
  },
);
server.tool(
  "mnemosyne_search_index",
  "Find compact memory references. Fetch selected IDs for evidence.",
  {
    query: z.string().max(1000),
    limit: z.number().int().min(1).max(20).default(8),
  },
  async ({ query, limit }) => {
    const rows = await api(c, "search", {
      q: query,
      k: limit,
      branch: branch(c),
      budget: 32000,
    });
    const hits = compactIndex(rows);
    await api(c, "disclosure", {
      flat: tokens(envelope(rows)),
      index: tokens(envelope(hits)),
    }).catch(() => {});
    return reply(hits);
  },
);
server.tool(
  "mnemosyne_get_evidence",
  "Fetch exact source evidence for selected IDs.",
  { ids: z.array(id).min(1).max(8) },
  async ({ ids }) =>
    reply(await Promise.all(ids.map((v) => api(c, "memories/" + v)))),
);
server.tool(
  "mnemosyne_check_before_edit",
  "Read active warnings, relevant failures and sibling claims.",
  { files: paths.min(1) },
  async ({ files }) => reply(await radar(c, files)),
);
server.tool(
  "mnemosyne_record",
  "Record an observation with optional exact file and symbol evidence.",
  {
    category: kinds,
    text: z.string().min(1).max(16000),
    files: paths.optional(),
    symbol: z.string().max(128).optional(),
    agent: z.string().max(128).optional(),
    resolves: id.optional(),
  },
  async (input) => reply(await record(c, input)),
);
server.tool(
  "mnemosyne_timeline",
  "Read chronological memory observations filtered by file, revision or error.",
  {
    file: z.string().optional(),
    commit: z.string().optional(),
    error: z.string().optional(),
  },
  async (input) =>
    reply(
      await api(
        c,
        "memory-timeline?" +
          new URLSearchParams(
            Object.entries(input).filter(
              (p): p is [string, string] => typeof p[1] === "string",
            ),
          ),
      ),
    ),
);
server.tool(
  "mnemosyne_handoff",
  "Claim or renew a path, post a checkpoint, or release an owned claim.",
  {
    action: z.enum(["claim", "checkpoint", "release"]),
    id: id.optional(),
    path: z.string().max(256).optional(),
    owner: z.string().min(1).max(128),
    ttl: z.number().int().min(10).max(3600).default(300),
    message: z.string().max(2000).optional(),
    kind: z
      .enum(["REDIRECT", "COLLISION", "DEAD_END_BROADCAST", "DONE"])
      .default("REDIRECT"),
  },
  async (input) => {
    const key = input.id ?? randomUUID(),
      identity = {
        id: key,
        worktree: c.worktreeId ?? "primary",
        owner: input.owner,
      };
    if (input.action === "release") {
      if (!input.id) throw Error("Claim ID required");
      return reply(await api(c, "coordination/release", identity));
    }
    if (input.action === "claim") {
      if (!input.path) throw Error("Path required");
      const claim = await api(c, "coordination/claim", {
        ...identity,
        path: input.path,
        branch: branch(c),
        ttl: input.ttl,
      });
      const { claims } = await radar(c, [input.path]);
      if (claims.length)
        await api(c, "coordination/message", {
          id: randomUUID(),
          branch: branch(c),
          kind: "COLLISION",
          path: input.path,
          message: "Overlapping worktree claims for the same path.",
        });
      return reply({ ...claim, collisions: claims });
    }
    if (!input.message) throw Error("Checkpoint message required");
    const result = await record(c, {
      category: "ACTIVE_HANDOFF",
      text: input.message,
      files: input.path ? [input.path] : [],
      agent: input.owner,
    });
    await api(c, "coordination/message", {
      id: key,
      branch: branch(c),
      kind: input.kind,
      path: input.path,
      message: input.message,
    });
    return reply(result);
  },
);
server.tool(
  "mnemosyne_verify_or_forget",
  "Apply an explicitly human-confirmed verification, supersession or cascading purge.",
  {
    id,
    action: z.enum(["verify", "supersede", "purge"]),
    human_confirmed: z.literal(true),
  },
  async ({ id, action }) => {
    const path = "memories/" + id;
    if (action === "purge")
      return reply(await api(c, path, undefined, "DELETE"));
    const item = await api(c, path);
    return reply(
      await api(
        c,
        path,
        {
          summary: item.summary,
          detail: item.detail,
          status: action === "verify" ? "ACTIVE" : "SUPERSEDED",
        },
        "PATCH",
      ),
    );
  },
);
for (const [suffix, section] of [
  ["invariants", "Pinned invariants"],
  ["handoff/latest", "Active handoff"],
  ["dead-ends", "Dead ends and fixes"],
]) {
  const uri = "mnemosyne://repo/" + suffix;
  server.resource(suffix, uri, async () => {
    const qs = new URLSearchParams({ branch: branch(c), budget: "2400" });
    const brief = await api(
      c,
      "projects/" + c.project + "/recovery-brief?" + qs,
    );
    const data = JSON.parse(
      brief.context.slice(brief.context.indexOf("\n") + 1),
    )[section];
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: envelope(
            suffix === "dead-ends"
              ? data.filter((r: any) =>
                  ["DEAD_END", "REJECTED_APPROACH"].includes(r.category),
                )
              : data,
          ),
        },
      ],
    };
  });
}
await server.connect(new StdioServerTransport());
