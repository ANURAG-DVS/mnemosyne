import { readFileSync } from "node:fs";
const rules = JSON.parse(
  readFileSync(new URL("../../schemas/signals.json", import.meta.url), "utf8"),
);
const hardRule = new RegExp(rules.invariant, "im"),
  failure = new RegExp(rules.error, "im");
const volatile = new RegExp(rules.volatile, "gi");
export const passed = new RegExp(rules.passed, "im");
import { hash } from "../core.ts";
export const categories = new Set(
  "FACT DECISION ERROR FIX PREFERENCE CONVENTION ARCHITECTURE DEPENDENCY API_CONTRACT TODO WARNING REJECTED_APPROACH INVARIANT SETTLED_DECISION DEAD_END ACTIVE_HANDOFF".split(
    " ",
  ),
);
export function classify(body: string) {
  const prefix = body.split(":", 1)[0].trim().toUpperCase();
  if (categories.has(prefix)) return prefix;
  if (hardRule.test(body)) return "INVARIANT";
  if (failure.test(body)) return "ERROR";
  return "FACT";
}
export function fingerprint(body: string) {
  return hash(
    body.toLowerCase().replace(volatile, "#").replace(/\s+/g, " ").trim(),
  );
}
// Hash a whole declaration, including its signature. Ambiguous quotes get no anchor.
export function symbols(path: string, source: string) {
  if (!/\.(?:tsx?|jsx?|java|py|go|rs)$/.test(path)) return [];
  const lines = source.split(/\r?\n/),
    blocks: { quote: string; hash: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (
      !/^\s*(?:(?:export|default|public|private|protected|static|async|final|pub)\s+)*(?:(?:function|def|func|fn)\s+|(?:[\w<>\[\]]+\s+)+\w+\s*\(|(?:const|let)\s+\w+\s*=.*=>)/.test(
        line,
      )
    )
      continue;
    let end = i + 1;
    if (path.endsWith(".py")) {
      const indent = line.search(/\S/);
      while (
        end < lines.length &&
        (!lines[end].trim() || lines[end].search(/\S/) > indent)
      )
        end++;
    } else {
      let depth = 0,
        opened = false;
      for (let j = i; j < lines.length; j++) {
        for (const ch of lines[j]) {
          if (ch === "{") {
            opened = true;
            depth++;
          }
          if (ch === "}") depth--;
        }
        end = j + 1;
        if (depth <= 0 && (opened || lines[j].trimEnd().endsWith(";"))) break;
      }
      if (!opened && end > i + 1) continue;
    }
    const quote = lines.slice(i, end).join("\n").trimEnd();
    blocks.push({ quote, hash: hash(quote) });
  }
  return blocks;
}

// Runs in the delivery worker after the hook has durably enqueued its event.
export async function extractSignals(root: string, event: any) {
  if (typeof event?.payload !== "string") return event;
  const { allowed, redact } = await import("../core.ts");
  const { readFile, stat } = await import("node:fs/promises");
  const { join } = await import("node:path");
  let observation = event.payload;
  try {
    const data = JSON.parse(observation);
    observation = [data.error, data.result, data.payload]
      .filter(Boolean)
      .map((v) => (typeof v === "string" ? v : JSON.stringify(v)))
      .join("\n");
  } catch {}
  const sourceQuotes = { ...event.sourceQuotes },
    symbolHashes: Record<string, string> = {};
  for (const [path, digest] of Object.entries(event.files ?? {})) {
    if (!(await allowed(root, path))) throw Error("Excluded source");
    const file = join(root, path);
    const info = await stat(file).catch(() => null);
    if (!info?.isFile() || info.size > 2_000_000) continue;
    const bytes = await readFile(file).catch(() => null);
    if (!bytes || hash(bytes) !== digest) continue;
    const blocks = symbols(path, redact(bytes.toString()));
    const quote =
      sourceQuotes[path] ??
      blocks
        .flatMap((b) => b.quote.split("\n"))
        .map((line) => line.trim())
        .find(
          (line) =>
            line.length >= 8 &&
            line.length <= 2000 &&
            event.payload.includes(line),
        );
    if (!quote) continue;
    const matches = blocks.filter((b) => b.quote.includes(quote));
    if (matches.length === 1) {
      sourceQuotes[path] = quote;
      symbolHashes[path] = matches[0].hash;
    }
  }
  return {
    ...event,
    category: event.category ?? classify(observation),
    sourceQuotes,
    symbolHashes,
  };
}

const durability = JSON.parse(
  readFileSync(
    new URL("../../schemas/durability.json", import.meta.url),
    "utf8",
  ),
);
export function durableFields(category: string, payload: string) {
  const fields = durability[category];
  if (!fields) return {};
  const text = payload.replace(new RegExp("^" + category + ":\\s*", "i"), "");
  if (!text.startsWith("{"))
    return category === "INVARIANT" ? { rule: text } : {};
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return {};
  }
  if (Object.keys(fields).every((key) => !(key in data))) return {};
  for (const [key, type] of Object.entries(fields)) {
    const value = data[key];
    if (
      type === "array"
        ? !Array.isArray(value) || value.some((v) => typeof v !== "string")
        : typeof value !== "string" && !(type === "nullable" && value === null)
    )
      throw Error("Invalid durability field " + key);
  }
  return Object.fromEntries(Object.keys(fields).map((key) => [key, data[key]]));
}
