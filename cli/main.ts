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
import {Worker} from "node:worker_threads";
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
  allowed,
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
    const mode =
      args.includes("--server") ||
      process.env.MNEMOSYNE_URL ||
      process.env.MNEMOSYNE_TOKEN
        ? ("server" as const)
        : ("embedded" as const);
    const c = {
      mode,
      project: randomUUID(),
      repo: randomUUID(),
      key: randomBytes(32).toString("hex"),
      url: process.env.MNEMOSYNE_URL || "http://127.0.0.1:8787",
      capturePrompts: false,
    };
    if (mode === "embedded")
      (await import("./engine/store.ts")).initialize(c, root.split("/").pop()!);
    else
      await api({ ...c, key: process.env.MNEMOSYNE_TOKEN || "" }, "projects", {
        project: c.project,
        repo: c.repo,
        name: args[0] || root.split("/").pop(),
        tokenHash: hash(c.key),
      });
    await writeFile(".mnemosyne/config.json", JSON.stringify(c, null, 2), {
      mode: 0o600,
    });
    if (!(await allowed(root, ".gitignore")))
      throw Error("Cannot update excluded .gitignore");
    let old = "";
    try {
      old = await readFile(".gitignore", "utf8");
    } catch {}
    if (!old.split("\n").includes(".mnemosyne/"))
      await writeFile(".gitignore", old + "\n.mnemosyne/\n");
    if (mode === "embedded") {
      const branch = git(root, "branch", "--show-current") || "detached",
        commit = git(root, "rev-parse", "HEAD");
      for (const path of ["AGENTS.md", "CLAUDE.md"]) {
        if (!(await allowed(root, path))) continue;
        try {
          await writeFile(
            path,
            "Review cited repository evidence before applying historical guidance.\n",
            { flag: "wx" },
          );
        } catch (e: any) {
          if (e.code !== "EEXIST") throw e;
        }
        const content = await readFile(path);
        for (const line of content
          .toString()
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 100)) {
          if (line.length > 2000) continue;
          await api(c, "events", {
            id: randomUUID(),
            project: c.project,
            repo: c.repo,
            session: "bootstrap",
            agent: "git",
            type: "direction",
            branch,
            commit,
            timestamp: new Date(),
            payload: redact(line),
            files: { [path]: hash(content) },
            sourceQuotes: { [path]: redact(line) },
          });
        }
      }
      if (/^[a-f0-9]{40,64}$/.test(commit)) {
        const { syncGit } = await import("./git.ts");
        await syncGit(root, c, commit);
        await syncGit(root, c);
      }
    }
    console.log("Initialized " + mode + " project");
    return;
  }
  const c = await config(root);
  if (cmd === "dashboard") {
    if (c.mode === "embedded")
      (await import("./engine/dashboard.ts")).serveDashboard(
        c,
        Number(args[0] ?? 0),
      );
    else console.log(c.url);
    return;
  }
  if (cmd === "migrate") {
    if (c.mode !== "embedded" || args[0] !== "--to-server")
      throw Error("Expected embedded project and --to-server URL");
    const url = new URL(args[1]);
    if (
      url.username ||
      url.password ||
      !(
        url.protocol === "https:" ||
        (url.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
      )
    )
      throw Error("Use HTTPS or loopback HTTP");
    const target = {
      ...c,
      mode: "server" as const,
      url: url.href.replace(/\/$/, ""),
    };
    let registered = false;
    try {
      registered = (await api(target, "projects")).some(
        (p: any) => p.id === c.project && p.repo === c.repo,
      );
    } catch {}
    if (!registered)
      await api(
        { ...target, key: process.env.MNEMOSYNE_TOKEN ?? "" },
        "projects",
        {
          project: c.project,
          repo: c.repo,
          name: root.split("/").pop(),
          tokenHash: hash(c.key),
        },
      );
    const count = await (
      await import("./engine/store.ts")
    ).migrateToServer(c, target);
    console.log("Migrated " + count + " events to server mode");
    return;
  }
  if (cmd === "recovery-brief") {
    const query=new URLSearchParams({budget:String(Number(args[0]??600)),branch:git(root,"branch","--show-current")||"detached",head:git(root,"rev-parse","HEAD")});
    const dirty=git(root,"diff","--name-only","-z","HEAD");
    for(const file of dirty.split("\0").filter(Boolean).slice(0,32)){
      if(await allowed(root,file))query.append("file",file);
    }
    console.log((await api(c,"projects/"+c.project+"/recovery-brief?"+query)).context);
    return;
  }
  if (cmd === "hook" || cmd === "ingest") {
    const raw=await input(),agent=args[0]||"generic";
    let e:{files:Record<string,string>}|null=null;
    if(cmd==="hook"){
      e=await new Promise(resolve=>{
        const start=performance.now();
        const worker=new Worker(new URL("./capture-worker.ts",import.meta.url),{workerData:{root,config:c,agent,raw}});
        const timer=setTimeout(()=>{worker.unref();void worker.terminate();resolve(null);},Math.max(0,150-(performance.now()-start)));
        worker.once("message",result=>{clearTimeout(timer);resolve(result);});
        worker.once("error",()=>{clearTimeout(timer);resolve(null);});
      });
    }else{
      const event=await adapt(root,c,agent,raw);
      if(event)await enqueue(root,event);
      e=event;
    }
    const child = spawn(
      process.execPath,
      [fileURLToPath(import.meta.url), "deliver"],
      { cwd: root, detached: true, stdio: "ignore" },
    );
    child.unref();
    const preEdit =
      raw.hook_event_name === "PreToolUse" &&
      ["Edit", "Write", "MultiEdit", "apply_patch"].includes(raw.tool_name);
    if (raw.hook_event_name === "SessionStart" || (preEdit && e)) {
      try {
        const b = await api(
          c,
          "projects/" +
            c.project +
            "/recovery-brief?budget=600&branch=" +
            encodeURIComponent(git(root, "branch", "--show-current")) +
            (preEdit ? "&preEdit=true" : "") +
            Object.keys(e?.files ?? {})
              .map((path) => "&file=" + encodeURIComponent(path))
              .join(""),
        );
        console.log(
          JSON.stringify({
            hookSpecificOutput: {
              hookEventName: raw.hook_event_name,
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
      "PreToolUse",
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
          ...(event === "PreToolUse"
            ? { matcher: "Edit|Write|MultiEdit|apply_patch" }
            : {}),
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
    const status = {
      mode: c.mode ?? "server",
      telemetry: await api(c, "telemetry"),
      diagnostics:
        cmd === "doctor" && c.mode === "embedded"
          ? await api(c, "doctor")
          : undefined,
      projects: await api(c, "projects"),
      queue: (await readdir(".mnemosyne/queue").catch(() => [])).length,
      branch: git(root, "branch", "--show-current"),
    };
    console.log(
      args.includes("--json") || !process.stdout.isTTY
        ? JSON.stringify(status)
        : [
            status.mode + " engine",
            status.branch,
            "Queued events " + status.queue,
            "Active claims " + status.telemetry.active_claims,
            "Dead ends surfaced " + status.telemetry.dead_ends,
          ].join("  ·  "),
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
    await watchGit(
      root,
      c,
      5000,
      controller.signal,
      args.includes("--tui") || args.includes("--json")
        ? async () => {
            const branch = git(root, "branch", "--show-current");
            const brief = await api(
              c,
              "projects/" +
                c.project +
                "/recovery-brief?branch=" +
                encodeURIComponent(branch),
            );
            console.log(
              args.includes("--json") || !process.stdout.isTTY
                ? JSON.stringify({ branch, ...brief })
                : "\x1b[2J\x1b[H" +
                    branch +
                    "  ·  " +
                    brief.tokens +
                    " tokens\n" +
                    brief.context,
            );
          }
        : undefined,
    );
    return;
  }
  if (cmd === "mcp") {
    await import("./mcp.ts");
    return;
  }
  throw Error(
    "Commands: init install status search remember forget sync snapshot watch recovery-brief migrate doctor ingest flush retry queue-clean rotate-token mcp",
  );
}
main().catch((e) => {
  if (cmd === "hook") process.exitCode = 0;
  else {
    console.error(e.message);
    process.exitCode = 1;
  }
});
