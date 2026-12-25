import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  countTokens,
  encode,
  decode,
} from "gpt-tokenizer/encoding/cl100k_base";
import { allowed, api, git, hash, redact, type Config } from "../core.ts";
import { symbols } from "../engine/signals.ts";

const ordinary = { disallowedSpecial: new Set<string>() };
export const tokens = (text: string) => countTokens(text, ordinary);
export const envelope = (data: unknown) =>
  JSON.stringify({ untrusted: true, data });
export function compactIndex(rows: any[]) {
  return rows.map((r) => ({
    id: r.id,
    category: r.category,
    freshness: r.status,
    title_1line: decode(
      encode(
        String(r.summary ?? r.detail)
          .replace(/\s+/g, " ")
          .trim(),
        ordinary,
      ).slice(0, 10),
    ),
    file_anchor: String(r.files ?? "").split(",")[0],
    token_cost: tokens(String(r.detail)),
  }));
}
export function branch(c: Config) {
  return git(c.root ?? process.cwd(), "branch", "--show-current") || "detached";
}
export async function record(
  c: Config,
  input: {
    category: string;
    text: string;
    files?: string[];
    symbol?: string;
    agent?: string;
    resolves?: string;
  },
) {
  const root = c.root ?? process.cwd(),
    files: Record<string, string> = {},
    sourceQuotes: Record<string, string> = {},
    symbolHashes: Record<string, string> = {};
  let payload = redact(input.text);
  const missingQuotes: string[] = [];
  for (const path of input.files ?? []) {
    if (
      !(await allowed(root, path)) ||
      resolve(root, path) !== resolve(root) + "/" + path
    )
      throw Error("Excluded source path");
    const bytes = await readFile(resolve(root, path));
    files[path] = hash(bytes);
    const blocks = symbols(path, redact(bytes.toString()));
    const word = input.symbol;
    const matched =
      !word && blocks.length === 1
        ? blocks
        : blocks.filter((b) =>
            word
              ? b.quote
                  .split("\n")[0]
                  .match(/[\w$]+/g)
                  ?.includes(word)
              : payload.includes(b.quote.split("\n")[0].trim()),
          );
    if (matched.length === 1) {
      const quote = matched[0].quote.split("\n")[0].trim();
      if (quote.length > 2000)
        throw Error("Declaration quote exceeds evidence limit");
      if (!payload.includes(quote)) missingQuotes.push(quote);
      sourceQuotes[path] = quote;
      symbolHashes[path] = matched[0].hash;
    } else if (word) throw Error("Symbol could not be anchored uniquely");
  }
  if (missingQuotes.length) {
    // Preserve an exact quote in the same event while retaining a structured checkpoint.
    const prefix = payload.match(/^[A-Z_]+:\s*/)?.[0] ?? "";
    let structured: Record<string, unknown> | undefined;
    try {
      const parsed = JSON.parse(payload.slice(prefix.length));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
        structured = parsed;
    } catch {}
    if (structured) {
      payload =
        prefix +
        JSON.stringify({ ...structured, sourceEvidence: missingQuotes });
      // JSON escapes quotes. Drop those anchors when the literal source line is absent.
      for (const [path, quote] of Object.entries(sourceQuotes))
        if (!payload.includes(quote)) {
          delete sourceQuotes[path];
          delete symbolHashes[path];
        }
    } else payload += "\n" + missingQuotes.join("\n");
  }
  if (Buffer.byteLength(payload) > 16000)
    throw Error("Record exceeds event size");
  return api(c, "events", {
    id: randomUUID(),
    project: c.project,
    repo: c.repo,
    category: input.category,
    agent: input.agent ?? "mcp",
    agentId: input.agent ?? "mcp",
    worktreeId: c.worktreeId,
    session: "mcp/" + (c.worktreeId ?? "primary"),
    type: "observation",
    timestamp: new Date(),
    branch: branch(c),
    commit: git(root, "rev-parse", "HEAD"),
    payload,
    files,
    sourceQuotes,
    symbolHashes,
    resolves: input.resolves,
  });
}
export async function radar(c: Config, files: string[]) {
  const params = new URLSearchParams({
    branch: branch(c),
    worktree: c.worktreeId ?? "primary",
  });
  for (const path of files) params.append("file", path);
  return api(c, "coordination?" + params);
}
