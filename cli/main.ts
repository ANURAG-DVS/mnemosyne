#!/usr/bin/env -S node --experimental-strip-types
import { randomBytes, randomUUID } from "node:crypto";
import {
  mkdir,
  writeFile,
  readFile,
  rename,
  readdir,
  unlink,
} from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import {
  api,
  config,
  git,
  hash,
  redact,
  adapt,
  enqueue,
  flush,
  durableWrite,
  retryQueue,
  maintainQueue,
} from "./core.ts";
const root = process.cwd(),
  [cmd, ...args] = process.argv.slice(2);
async function input() {
  let s = "";
  for await (const chunk of process.stdin) {
    s += chunk;
    if (s.length > 65536) throw Error("Input too large");
  }
  return JSON.parse(s);
}
async function main() {
  if (cmd === "init") {
    await mkdir(".mnemosyne", { mode: 0o700 });
    const c = {
      project: randomUUID(),
      repo: randomUUID(),
      key: randomBytes(32).toString("hex"),
      url: process.env.MNEMOSYNE_URL || "http://127.0.0.1:8787",
      capturePrompts: false,
    };
    await api({ ...c, key: process.env.MNEMOSYNE_TOKEN || "" }, "projects", {
      project: c.project,
      repo: c.repo,
      name: args[0] || root.split("/").pop(),
      tokenHash: hash(c.key),
    });
    await writeFile(".mnemosyne/config.json", JSON.stringify(c, null, 2), {
      mode: 0o600,
    });
    let old = "";
    try {
      old = await readFile(".gitignore", "utf8");
    } catch {}
    if (!old.split("\n").includes(".mnemosyne/"))
      await writeFile(".gitignore", old + "\n.mnemosyne/\n");
    console.log("Initialized project");
    return;
  }
  const c = await config(root);
  if (cmd === "hook" || cmd === "ingest") {
    const raw = await input(),
      e = await adapt(root, c, args[0] || "generic", raw);
    if (e) await enqueue(root, e);
    const child = spawn(
      process.execPath,
      [fileURLToPath(import.meta.url), "deliver"],
      { cwd: root, detached: true, stdio: "ignore" },
    );
    child.unref();
    if (raw.hook_event_name === "SessionStart") {
      try {
        const b = await api(
          c,
          "projects/" +
            c.project +
            "/context?budget=1000&branch=" +
            encodeURIComponent(git(root, "branch", "--show-current")),
        );
        console.log(
          JSON.stringify({
            hookSpecificOutput: {
              hookEventName: "SessionStart",
              additionalContext: b.context,
            },
          }),
        );
      } catch {}
    }
    return;
  }
  if (cmd === "retry") {
    console.log(await retryQueue(root));
    console.log(await flush(root, c, { force: true }));
    return;
  }
  if (cmd === "deliver") {
    console.log(await flush(root, c));
    return;
  }
  if (cmd === "flush") {
    console.log(await flush(root, c, { force: true }));
    return;
  }
  if (cmd === "queue-clean") {
    console.log(await maintainQueue(root, c));
    return;
  }
  if (cmd === "install") {
    const agent = args[0];
    if (!["codex", "claude"].includes(agent))
      throw Error("Choose codex or claude");
    const dir = agent === "codex" ? ".codex" : ".claude",
      path =
        dir + "/" + (agent === "codex" ? "hooks.json" : "settings.local.json");
    await mkdir(dir, { recursive: true });
    let current: any = {};
    try {
      current = JSON.parse(await readFile(path, "utf8"));
    } catch (e: any) {
      if (e.code !== "ENOENT") throw e;
    }
    const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
    const command =
      quote(process.execPath) +
      " " +
      quote(fileURLToPath(import.meta.url)) +
      " hook " +
      agent;
    const events = [
      "SessionStart",
      "PostToolUse",
      "Stop",
      "SessionEnd",
      ...(c.capturePrompts ? ["UserPromptSubmit"] : []),
      ...(agent === "claude" ? ["PostToolUseFailure"] : []),
    ];
    current.hooks ||= {};
    for (const event of events) {
      const old = current.hooks[event] || [];
      if (
        !old.some((g: any) => g.hooks?.some((h: any) => h.command === command))
      )
        old.push({
          hooks: [
            {
              type: "command",
              command,
              timeout: agent === "codex" && event === "SessionEnd" ? 3 : 4,
            },
          ],
        });
      current.hooks[event] = old;
    }
    await writeFile(path + ".tmp", JSON.stringify(current, null, 2), {
      mode: 0o600,
    });
    await rename(path + ".tmp", path);
    console.log(
      "Installed " +
        path +
        (agent === "codex"
          ? ". Review and trust the exact hooks with /hooks in Codex."
          : ""),
    );
    return;
  }
  if (cmd === "rotate-token") {
    const pending = resolve(root, ".mnemosyne/rotation.pending");
    let next = "";
    try {
      next = await readFile(pending, "utf8");
    } catch {
      next = randomBytes(32).toString("hex");
      await durableWrite(pending, next);
    }
    try {
      await api(c, "privacy/token", { tokenHash: hash(next) });
    } catch (e) {
      await api({ ...c, key: next }, "projects");
    }
    await durableWrite(
      resolve(root, ".mnemosyne/config.json"),
      JSON.stringify({ ...c, key: next }, null, 2),
    );
    await unlink(pending);
    console.log("Project token rotated");
    return;
  }
  if (cmd === "status" || cmd === "doctor") {
    console.log(
      JSON.stringify(
        {
          projects: await api(c, "projects"),
          queue: (await readdir(".mnemosyne/queue").catch(() => [])).length,
          branch: git(root, "branch", "--show-current"),
        },
        null,
        2,
      ),
    );
    return;
  }
  if (cmd === "search") {
    console.log(
      JSON.stringify(
        await api(c, "search", {
          q: args.join(" "),
          branch: git(root, "branch", "--show-current"),
        }),
        null,
        2,
      ),
    );
    return;
  }
  if (cmd === "remember") {
    const event = {
      id: randomUUID(),
      project: c.project,
      repo: c.repo,
      session: "manual",
      agent: "generic",
      timestamp: new Date(),
      type: "manual",
      branch: git(root, "branch", "--show-current"),
      commit: git(root, "rev-parse", "HEAD"),
      payload: redact(args.join(" ")),
      files: {},
    };
    await enqueue(root, event);
    console.log(await flush(root, c));
    return;
  }
  if (cmd === "forget") {
    console.log(await api(c, "memories/" + args[0], undefined, "DELETE"));
    return;
  }
  if (cmd === "sync" || cmd === "snapshot") {
    const { syncGit } = await import("./git.ts");
    console.log(
      await syncGit(
        root,
        c,
        cmd === "snapshot" ? args[0] : undefined,
        args.includes("--evidence"),
      ),
    );
    return;
  }
  if (cmd === "watch") {
    const { watchGit } = await import("./git.ts");
    const controller = new AbortController();
    process.once("SIGINT", () => controller.abort());
    process.once("SIGTERM", () => controller.abort());
    await watchGit(root, c, 5000, controller.signal);
    return;
  }
  if (cmd === "mcp") {
    await import("./mcp.ts");
    return;
  }
  throw Error(
    "Commands: init install status search remember forget sync snapshot watch doctor ingest flush retry queue-clean rotate-token mcp",
  );
}
main().catch((e) => {
  if (cmd === "hook") process.exitCode = 0;
  else {
    console.error(e.message);
    process.exitCode = 1;
  }
});
