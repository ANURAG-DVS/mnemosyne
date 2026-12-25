import { createHash, randomUUID } from "node:crypto";
import {
  readFile,
  writeFile,
  mkdir,
  readdir,
  rename,
  unlink,
  lstat,
  realpath,
  open,
  stat,
  rm,
} from "node:fs/promises";
import { resolve, relative, isAbsolute } from "node:path";
import { execFileSync } from "node:child_process";
import ignore from "ignore";
export const hash = (s: string | Buffer) =>
  createHash("sha256").update(s).digest("hex");
export function redact(s: string) {
  return s
    .replace(
      /\b(?:glpat-[A-Za-z0-9_-]{12,}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{12,}|[A-Z]{5}[0-9]{4}[A-Z])\b|\b[0-9]{4} [0-9]{4} [0-9]{4}\b/g,
      "[REDACTED]",
    )
    .replace(
      /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g,
      "[REDACTED]",
    )
    .replace(/\b[a-z][\w+.-]*:\/\/[^\s/@]+:[^\s/@]+@/gi, "[REDACTED]@")
    .replace(
      /(?:authorization|[\w.-]*(?:password|passwd|secret|api[_-]?key|token|credential|private_key)[\w.-]*)["']?\s*[:=]\s*(?:bearer\s+|basic\s+)?(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      "[REDACTED]",
    )
    .replace(
      /(?:bearer|basic)\s+[\w+/=.-]+|(?:sk-|gh[pousr]_|github_pat_|AKIA|AIza|xox[baprs]-)[\w-]{8,}|eyJ[\w-]+\.[\w-]+\.[\w-]+/gi,
      "[REDACTED]",
    )
    .replace(
      /[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b\d{3}-\d{2}-\d{4}\b|(?<!\w)\+?\d[ ()-]*(?:\d[ ()-]*){9,14}(?!\w)|\/(?:Users|home)\/[^/\s]+/gi,
      "[REDACTED]",
    );
}
export type Config = {
  root?: string;
  stateRoot?: string;
  worktreeId?: string;
  mode?: "embedded" | "server";
  project: string;
  repo: string;
  key: string;
  url: string;
  capturePrompts: boolean;
  queueRetentionDays?: number;
  failedRetentionDays?: number;
  requestTimeoutMs?: number;
};
export async function config(root: string): Promise<Config> {
  const common = git(
    root,
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  );
  const gitDir = git(root, "rev-parse", "--absolute-git-dir");
  const top = git(root, "rev-parse", "--show-toplevel");
  const linked =
    common.endsWith("/.git") && gitDir.startsWith(common + "/worktrees/");
  if (linked) {
    const backlink = (await readFile(resolve(gitDir, "gitdir"), "utf8")).trim();
    if ((await realpath(backlink)) !== (await realpath(resolve(top, ".git"))))
      throw Error("Git worktree registration mismatch");
  }
  const stateRoot = linked
    ? resolve(common, "..")
    : top === "unknown"
      ? root
      : top;
  const dir = resolve(stateRoot, ".mnemosyne"),
    path = resolve(dir, "config.json");
  if (!(await lstat(dir)).isDirectory() || !(await lstat(path)).isFile())
    throw Error("Invalid project configuration");
  const c = JSON.parse(await readFile(path, "utf8"));
  return {
    ...c,
    root: top === "unknown" ? root : top,
    stateRoot,
    worktreeId: linked ? hash(gitDir).slice(0, 24) : "primary",
  };
}
export async function api(
  c: Config,
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
) {
  if (c.mode === "embedded")
    return (await import("./engine/store.ts")).embeddedApi(
      c,
      path,
      body,
      method,
    );
  const r = await fetch(c.url + "/api/v1/" + path, {
    method,
    redirect: "error",
    headers: {
      Authorization: "Bearer " + c.key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(c.requestTimeoutMs ?? 2000),
  });
  if (!r.ok) throw Error("API " + r.status);
  return r.json() as Promise<any>;
}
export function git(root: string, ...args: string[]) {
  try {
    return execFileSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 500,
    }).trim();
  } catch {
    return "unknown";
  }
}
export async function allowed(root: string, path: string) {
  const rel = relative(root, resolve(root, path)).replaceAll("\\", "/");
  if (!rel || rel === ".." || rel.startsWith("../") || isAbsolute(rel))
    return false;
  const rules = ignore().add([
    ".git/",
    ".mnemosyne/",
    "node_modules/",
    ".env*",
    "*.pem",
    "*.key",
    "*.p12",
    "id_rsa*",
    "credentials*",
    "secrets*",
    ".npmrc",
  ]);
  try {
    rules.add(await readFile(resolve(root, ".mnemosyneignore"), "utf8"));
  } catch {}
  let parent = root;
  for (const part of rel.split("/")) {
    parent = resolve(parent, part);
    try {
      if ((await lstat(parent)).isSymbolicLink()) return false;
    } catch (e: any) {
      if (e.code !== "ENOENT") return false;
    }
  }
  if (rules.ignores(rel)) return false;
  try {
    if ((await lstat(resolve(root, rel))).isSymbolicLink()) return false;
    if (
      relative(
        await realpath(root),
        await realpath(resolve(root, rel)),
      ).startsWith("../")
    )
      return false;
  } catch {}
  return true;
}
export async function adapt(root: string, c: Config, agent: string, raw: any) {
  const type = String(raw.hook_event_name || raw.type || "generic");
  if (type === "UserPromptSubmit" && !c.capturePrompts) return null;
  const input = raw.tool_input || {};
  const paths = [input.file_path, input.path, ...(raw.files || [])];
  const files: Record<string, string> = {};
  for (const p of paths.filter((p: unknown) => typeof p === "string")) {
    if (!(await allowed(root, p))) return null;
    const rel = relative(root, resolve(root, p));
    try {
      files[rel] = hash(await readFile(resolve(root, p)));
    } catch {
      files[rel] = "missing";
    }
  }
  // Only documented observable fields are projected. Transcript paths are never opened.
  const projected = {
    tool: raw.tool_name,
    input: raw.tool_input,
    result: raw.tool_response,
    error: raw.error,
    prompt: c.capturePrompts ? raw.prompt : undefined,
    payload: raw.payload,
  };
  const payload = redact(JSON.stringify(projected));
  if (Buffer.byteLength(payload) > 16000) return null;
  return {
    id: randomUUID(),
    project: c.project,
    repo: c.repo,
    session: String(raw.session_id || "generic"),
    agent,
    worktreeId: c.worktreeId,
    agentId: agent,
    timestamp: new Date().toISOString(),
    type,
    branch: git(root, "branch", "--show-current"),
    commit: git(root, "rev-parse", "HEAD"),
    payload,
    files,
  };
}

export async function durableWrite(path: string, data: string) {
  const temp = path + "." + randomUUID() + ".tmp";
  const handle = await open(temp, "wx", 0o600);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(temp, path);
  const directory = await open(resolve(path, ".."), "r");
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
}
async function lock<T>(
  dir: string,
  name: string,
  fn: () => Promise<T>,
  wait = 2500,
): Promise<T> {
  const path = resolve(dir, name + ".lock"),
    deadline = Date.now() + wait;
  while (true) {
    try {
      await mkdir(path, { mode: 0o700 });
      await writeFile(resolve(path, "owner"), String(process.pid), {
        mode: 0o600,
      });
      break;
    } catch (e: any) {
      if (e.code !== "EEXIST") throw e;
      let alive = true;
      try {
        const pid = Number(await readFile(resolve(path, "owner"), "utf8"));
        if (!Number.isSafeInteger(pid) || pid < 1)
          alive = Date.now() - (await stat(path)).mtimeMs < 30000;
        else
          try {
            process.kill(pid, 0);
          } catch (e: any) {
            if (e.code === "ESRCH") alive = false;
          }
      } catch {
        alive =
          Date.now() -
            (await stat(path).catch(() => ({ mtimeMs: Date.now() }))).mtimeMs <
          30000;
      }
      if (!alive) {
        await rm(path, { recursive: true, force: true });
        continue;
      }
      if (Date.now() >= deadline) throw Error("Queue busy");
      await new Promise((r) => setTimeout(r, 10));
    }
  }
  try {
    return await fn();
  } finally {
    await rm(path, { recursive: true, force: true });
  }
}
export async function enqueue(root: string, event: unknown, wait = 2500) {
  const dir = resolve(root, ".mnemosyne/queue");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const scrub = (v: any): any =>
    v instanceof Date
      ? v.toISOString()
      : typeof v === "string"
        ? /^(?:[a-f0-9]{64}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(
            v,
          )
          ? v
          : redact(v)
        : Array.isArray(v)
          ? v.map(scrub)
          : v && typeof v === "object"
            ? Object.fromEntries(
                Object.entries(v).map(([k, x]) => [
                  k,
                  /password|secret|token|key|credential|authorization/i.test(k)
                    ? "[REDACTED]"
                    : scrub(x),
                ]),
              )
            : v;
  const data = JSON.stringify(scrub(event));
  if (Buffer.byteLength(data) > 64000) throw Error("Event too large");
  await lock(
    dir,
    "append",
    async () => {
      if (
        (await readdir(dir)).filter((f) => /\.json(?:\.failed)?$/.test(f))
          .length >= 1000
      )
        throw Error("Queue full");
      await durableWrite(resolve(dir, randomUUID() + ".json"), data);
    },
    wait,
  );
}
async function cleanupQueue(root: string, c: Config, now = Date.now()) {
  const dir = resolve(root, ".mnemosyne/queue");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  let expired = 0;
  for (const f of await readdir(dir)) {
    if (!/\.json(?:\.failed)?$|\.tmp$|\.attempt$/.test(f)) continue;
    const p = resolve(dir, f),
      age = now - (await stat(p).catch(() => ({ mtimeMs: now }))).mtimeMs;
    const days = f.endsWith(".failed")
      ? (c.failedRetentionDays ?? 7)
      : (c.queueRetentionDays ?? 30);
    const limit = f.endsWith(".tmp") ? 3600000 : days * 86400000;
    if (age > limit) {
      await unlink(p).catch(() => {});
      expired++;
      await unlink(p + ".attempt").catch(() => {});
    }
  }
  return expired;
}
export async function maintainQueue(root: string, c: Config, now = Date.now()) {
  const dir = resolve(root, ".mnemosyne/queue");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  return lock(dir, "delivery", () => cleanupQueue(root, c, now));
}
export async function retryQueue(root: string) {
  const dir = resolve(root, ".mnemosyne/queue");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  return lock(dir, "delivery", async () => {
    let count = 0;
    for (const f of await readdir(dir))
      if (f.endsWith(".json.failed")) {
        const original = resolve(dir, f.slice(0, -7));
        await unlink(original + ".attempt").catch(() => {});
        await rename(resolve(dir, f), original);
        count++;
      }
    return count;
  });
}
export async function flush(
  root: string,
  c: Config,
  options: { force?: boolean; now?: number } = {},
) {
  const dir = resolve(root, ".mnemosyne/queue");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  try {
    return await lock(
      dir,
      "delivery",
      async () => {
        await cleanupQueue(root, c, options.now);
        let sent = 0;
        const now = options.now ?? Date.now();
        for (const f of (await readdir(dir))
          .filter((f) => f.endsWith(".json"))
          .sort()
          .slice(0, 50)) {
          const p = resolve(dir, f);
          let state = { attempts: 0, next: 0 };
          try {
            state = JSON.parse(await readFile(p + ".attempt", "utf8"));
          } catch {}
          if (!options.force && state.next > now) continue;
          let event;
          try {
            event = JSON.parse(await readFile(p, "utf8"));
          } catch {
            await rename(p, p + ".failed");
            continue;
          }
          try {
            const { extractSignals } = await import("./engine/signals.ts");
            await api(c, "events", await extractSignals(root, event));
            await unlink(p);
            await unlink(p + ".attempt").catch(() => {});
            sent++;
          } catch {
            const attempts = state.attempts + 1;
            await durableWrite(
              p + ".attempt",
              JSON.stringify({
                attempts,
                next: now + Math.min(300000, 1000 * 2 ** attempts),
              }),
            );
            if (attempts >= 5) await rename(p, p + ".failed");
            break;
          }
        }
        return sent;
      },
      0,
    );
  } catch (e: any) {
    if (e.message === "Queue busy") return 0;
    throw e;
  }
}
