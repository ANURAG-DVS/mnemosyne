import { readFile, writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { api, hash } from "../cli/core.ts";
import { syncGit } from "../cli/git.ts";
import { fixture } from "./fixture.ts";
const f = await fixture();
try {
  const path = join(f.root, "logic.ts"),
    original = await readFile(path, "utf8"),
    quote = "return 42;";
  const { memory } = await api(
    f.c,
    "events",
    f.event("FACT: " + quote, {
      files: { "logic.ts": hash(original) },
      sourceQuotes: { "logic.ts": quote },
    }),
  );
  f.git("switch", "-c", "unchanged");
  const other = await api(
    f.c,
    "events",
    f.event("FACT: " + quote, {
      files: { "logic.ts": hash(original) },
      sourceQuotes: { "logic.ts": quote },
    }),
  );
  f.git("switch", "main");
  const results = [];
  for (const [scenario, source, expected] of [
    ["unrelated edit", original.replace("false", "true"), true],
    ["symbol refactor", original.replace("42", "43"), false],
    ["file deletion", null, false],
    ["branch switch", original, true],
  ] as const) {
    if (scenario === "branch switch") f.git("switch", "unchanged");
    else {
      if (source === null) await unlink(path);
      else await writeFile(path, source);
      f.git("add", "-A", "--", "logic.ts");
      f.git("commit", "-qm", scenario);
    }
    await syncGit(f.root, f.c);
    const m = await api(
      f.c,
      "memories/" + (scenario === "branch switch" ? other.memory : memory),
    );
    results.push({
      scenario,
      expected,
      naiveVector: true,
      grounded:
        m.status === "ACTIVE" && m.branch === f.git("branch", "--show-current"),
    });
  }
  console.log(JSON.stringify(results));
} finally {
  await f.close();
}
