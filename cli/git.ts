import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { allowed, git, hash, api, flush } from "./core.ts";
import type { Config } from "./core.ts";
export async function syncGit(
  root: string,
  c: Config,
  revision?: string,
  includeEvidence = false,
) {
  const commit = revision
    ? git(root, "rev-parse", "--verify", revision + "^{commit}")
    : git(root, "rev-parse", "HEAD");
  if (commit === "unknown" || !commit.match(/^[a-f0-9]{40,64}$/))
    throw Error("A Git commit is required");
  const branch = git(root, "branch", "--show-current") || "detached";
  const files: Record<string, string> = {},
    excerpts: Record<string, string> = {};
  const paths = revision
    ? git(root, "ls-tree", "-rz", "--name-only", commit)
    : git(root, "ls-files", "-z");
  for (const path of paths.split("\0").filter(Boolean)) {
    if (!(await allowed(root, path))) continue;
    try {
      const content = revision
        ? execFileSync("git", ["-C", root, "show", commit + ":" + path], {
            maxBuffer: 8 * 1024 * 1024,
            timeout: 2000,
          })
        : await readFile(resolve(root, path));
      files[path] = hash(content);
      if (includeEvidence && content.length <= 16000 && !content.includes(0)) {
        const { redact } = await import("./core.ts");
        excerpts[path] = redact(content.toString());
      }
    } catch {
      files[path] = "missing";
    }
  }
  return api(c, "git/sync", {
    branch,
    commit,
    files,
    excerpts,
    dirty: !revision && git(root, "diff", "--binary", "HEAD") !== "",
  });
}
export async function watchGit(
  root: string,
  c: Config,
  interval = 5000,
  signal?: AbortSignal,
) {
  let previous = "";
  while (!signal?.aborted) {
    try {
      await flush(root, c);
      // Manifests are sent on changes only. Polling catches edits, deletions and branch switches.
      const signature =
        git(root, "rev-parse", "HEAD") +
        "\n" +
        git(root, "branch", "--show-current") +
        "\n" +
        git(root, "diff", "--binary", "HEAD");
      if (signature !== previous) {
        await syncGit(root, c);
        previous = signature;
      }
    } catch {
      /* Service outages never terminate watching or agent execution. */
    }
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, interval);
      signal?.addEventListener("abort", done, { once: true });
    });
  }
}
