import test from "node:test";
import assert from "node:assert/strict";
import {
  readFile,
  writeFile,
  unlink,
  symlink,
  mkdtemp,
  mkdir,
  rm,
} from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID, randomBytes } from "node:crypto";
import { api, hash, type Config } from "../cli/core.ts";
import { initialize } from "../cli/engine/store.ts";
import { syncGit } from "../cli/git.ts";

test("56 committed Git mutations preserve or invalidate symbol evidence", async () => {
  const base = await mkdtemp(join(tmpdir(), "mnemo-staleness-"));
  const cases = JSON.parse(
    await readFile(
      new URL("./fixtures/staleness-50.json", import.meta.url),
      "utf8",
    ),
  );
  let passed = 0;
  try {
    for (const item of cases) {
      const root = join(base, item.name);
      await mkdir(root);
      const git = (...args: string[]) =>
        execFileSync("git", ["-C", root, ...args], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        }).trim();
      git("init", "-qb", "main");
      git("config", "user.name", "Fixture");
      git("config", "user.email", "fixture@example.test");
      const file = join(root, "logic.ts"),
        original =
          "export function stable() { return 42; }\nexport function other() { return false; }\n";
      await writeFile(file, original);
      git("add", "logic.ts");
      git("commit", "-qm", "base");
      await mkdir(join(root, ".mnemosyne"), { mode: 0o700 });
      const c: Config = {
        mode: "embedded",
        root,
        project: randomUUID(),
        repo: randomUUID(),
        key: randomBytes(32).toString("hex"),
        url: "",
        capturePrompts: false,
      };
      initialize(c, "fixture");
      const { memory } = await api(c, "events", {
        id: randomUUID(),
        project: c.project,
        repo: c.repo,
        session: "fixture",
        agent: "test",
        type: "result",
        timestamp: new Date(),
        branch: "main",
        commit: git("rev-parse", "HEAD"),
        payload: "FACT: return 42;",
        files: { "logic.ts": hash(original) },
        sourceQuotes: { "logic.ts": "return 42;" },
      });
      if (item.kind === "comment")
        await writeFile(file, original + "// revision " + item.name + "\n");
      if (item.kind === "unrelated")
        await writeFile(file, original.replace("false", "true"));
      if (item.kind === "rename")
        await writeFile(file, original.replace("stable", "renamed"));
      if (item.kind === "delete") await unlink(file);
      if (item.kind === "binary")
        await writeFile(file, Buffer.from([0, 1, 2, 3]));
      if (item.kind === "branch") {
        git("switch", "-c", "sibling");
        await writeFile(join(root, "note.txt"), item.name);
      }
      if (item.kind === "symlink") {
        await unlink(file);
        await symlink(join(base, "outside"), file);
      }
      if (item.kind === "ignored") {
        await writeFile(join(root, ".mnemosyneignore"), "logic.ts\n");
        await writeFile(file, original + "// ignored\n");
      }
      git("add", "-f", "--", "logic.ts");
      if (item.kind === "branch") git("add", "note.txt");
      git("commit", "--allow-empty", "-qm", item.name);
      // A branch needs its own recorded evidence to establish current validity.
      if (item.kind === "branch") {
        const { memory: branchMemory } = await api(c, "events", {
          id: randomUUID(),
          project: c.project,
          repo: c.repo,
          session: "branch",
          agent: "test",
          type: "result",
          timestamp: new Date(),
          branch: "sibling",
          commit: git("rev-parse", "HEAD"),
          payload: "FACT: return 42;",
          files: { "logic.ts": hash(original) },
          sourceQuotes: { "logic.ts": "return 42;" },
        });
        await syncGit(root, c);
        assert.equal(
          (await api(c, "memories/" + branchMemory)).status,
          "ACTIVE",
        );
      } else {
        await syncGit(root, c);
        assert.equal(
          (await api(c, "memories/" + memory)).status === "ACTIVE",
          item.expected,
          item.name,
        );
      }
      passed++;
    }
    assert.ok(passed >= 50);
    console.log(JSON.stringify({ committedMutations: passed, passed }));
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
