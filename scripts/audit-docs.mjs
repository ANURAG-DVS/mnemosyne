import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const docs = [
  "README.md",
  "ARCHITECTURE.md",
  "API.md",
  "BENCHMARK.md",
  "OPERATIONS.md",
  "SECURITY.md",
  "TASKS.md",
];
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const commands = new Set(
  "init install status search remember forget sync snapshot watch recovery-brief sync-docs dashboard migrate doctor ingest flush retry queue-clean rotate-token mcp".split(
    " ",
  ),
);
let links = 0,
  snippets = 0;
for (const doc of docs) {
  const text = readFileSync(doc, "utf8");
  for (const [, link] of text.matchAll(
    /\[[^\]]*\]\(([^\s)]+)(?:\s+[^)]*)?\)/g,
  )) {
    if (/^(?:[a-z]+:|#)/i.test(link)) continue;
    const target = decodeURIComponent(link.split("#")[0]);
    assert.ok(existsSync(resolve(dirname(doc), target)), `${doc}: ${link}`);
    links++;
  }
  for (const [, block] of text.matchAll(
    /^```(?:sh|bash|shell)\s*\n([\s\S]*?)^```/gm,
  )) {
    snippets++;
    for (const line of block.split("\n")) {
      const cli = line.match(/^mnemosyne\s+(\S+)/);
      if (cli) {
        assert.ok(commands.has(cli[1]), `${doc}: ${line}`);
        const flags = line.match(/(?:^|\s)--[\w-]+/g) ?? [];
        const supported = {
          install: ["--all"],
          watch: ["--tui", "--json"],
        };
        for (const flag of flags)
          assert.ok(
            supported[cli[1]]?.includes(flag.trim()),
            `${doc}: ${line}`,
          );
      }
      const script = line.match(
        /(?:^|\s)(?:node|sh)\s+((?:benchmarks|scripts|tests)\/[^\s]+)/,
      );
      if (script) assert.ok(existsSync(script[1]), `${doc}: ${line}`);
      const npm = line.match(/^npm run\s+(\S+)/);
      if (npm) assert.ok(pkg.scripts[npm[1]], `${doc}: ${line}`);
    }
  }
}
console.log(
  JSON.stringify({
    documents: docs.length,
    relativeLinks: links,
    shellSnippets: snippets,
    broken: 0,
  }),
);
