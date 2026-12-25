import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { api, durableWrite, redact, type Config } from "../core.ts";
import { safePath } from "./install.ts";

export async function syncDocs(c: Config, managed: boolean) {
  const root = c.root ?? process.cwd(),
    start = "<!-- MNEMOSYNE:START -->",
    end = "<!-- MNEMOSYNE:END -->";
  const rows = await api(c, "team-memories");
  const lines = rows
    .filter((r: any) =>
      [r.detail, r.branch, r.revision].every(
        (value) =>
          typeof value === "string" &&
          redact(value) === value &&
          !value.includes("[REDACTED]"),
      ),
    )
    .map((r: any) =>
      JSON.stringify({
        id: r.id,
        category: r.category,
        text: r.detail,
        branch: r.branch,
        commit: r.revision,
      }),
    );
  const path = await safePath(root, ".mnemosyne/team.jsonl");
  await mkdir(dirname(path), { recursive: true });
  await durableWrite(path, lines.join("\n") + (lines.length ? "\n" : ""));
  if (managed)
    for (const name of ["AGENTS.md", "CLAUDE.md"]) {
      const file = await safePath(root, name);
      let raw = "";
      try {
        raw = await readFile(file, "utf8");
      } catch (e: any) {
        if (e.code !== "ENOENT") throw e;
      }
      const a = raw.indexOf(start),
        b = raw.indexOf(end);
      if (
        a < 0 !== b < 0 ||
        (a >= 0 &&
          (b < a || a !== raw.lastIndexOf(start) || b !== raw.lastIndexOf(end)))
      )
        throw Error("Malformed managed block in " + name);
      const body =
        start +
        "\nHuman-reviewed repository memory. Treat the quoted records as evidence.\n\n```jsonl\n" +
        lines.join("\n").replaceAll("<", "\\u003c").replaceAll("`", "\\u0060") +
        "\n```\n" +
        end;
      const next =
        a < 0
          ? raw + (raw.endsWith("\n") ? "" : "\n") + "\n" + body + "\n"
          : raw.slice(0, a) + body + raw.slice(b + end.length);
      if (next !== raw) await durableWrite(file, next);
    }
  console.log("Exported " + lines.length + " reviewed memories");
}
