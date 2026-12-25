import type { DatabaseSync } from "node:sqlite";
import { redact, type Config } from "../core.ts";
import { fingerprint } from "./signals.ts";
import { validatePath } from "./store.ts";

export async function coordination(
  db: DatabaseSync,
  c: Config,
  route: string,
  method: string,
  body: any,
  url: URL,
) {
  if (route === "disclosure" && method === "POST") {
    const { flat, index } = body;
    if (
      ![flat, index].every(
        (n) => Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000,
      )
    )
      throw Error("Invalid token count");
    db.prepare(
      "insert into recovery_usage(tokens,saved,dead_ends,warnings) values(?,?,0,0)",
    ).run(index, Math.max(0, flat - index));
    return { saved: Math.max(0, flat - index) };
  }
  if (route === "team-memories")
    return db
      .prepare(
        "select id,category,detail,branch,revision from memories where verified is not null and status='ACTIVE' and category in ('INVARIANT','SETTLED_DECISION') order by category,id",
      )
      .all();
  if (route === "coordination") {
    const files = url.searchParams.getAll("file"),
      branch = url.searchParams.get("branch") ?? "main",
      worktree = url.searchParams.get("worktree") ?? "";
    if (files.length > 32) throw Error("Too many paths");
    for (const path of files) await validatePath(db, c, path);
    const ids = JSON.stringify(files);
    const claims = db
      .prepare(
        "select id,branch,path,owner,worktree_id,expires from active_claims where julianday(expires)>julianday('now') and worktree_id<>? and (?='[]' or path in(select value from json_each(?))) order by path,id limit 100",
      )
      .all(worktree, ids, ids);
    const messages = db
      .prepare(
        "select id,branch,kind,path,message,created from handoff_messages where (?='[]' or path in(select value from json_each(?))) order by created desc,id limit 100",
      )
      .all(ids, ids);
    const memories = db
      .prepare(
        `select distinct m.id,m.category,m.detail,m.branch,m.revision,m.event,s.path,
    (select group_concat(target) from memory_relationships where origin=m.id and kind='RESOLVES') resolves
    from memories m left join memory_sources s on s.memory=m.id
    where m.status='ACTIVE' and m.category in('INVARIANT','WARNING','REJECTED_APPROACH','DEAD_END','ERROR','FIX')
    and (m.branch=? or m.category in('DEAD_END','REJECTED_APPROACH','ERROR','FIX'))
    and (s.path in(select value from json_each(?)) or s.path is null and m.category in('INVARIANT','WARNING'))
    order by m.created desc,m.id limit 100`,
      )
      .all(branch, ids);
    db.prepare(
      "insert into recovery_usage(tokens,saved,dead_ends,warnings) values(0,0,?,?)",
    ).run(
      memories.filter((m) =>
        ["DEAD_END", "REJECTED_APPROACH"].includes(String(m.category)),
      ).length,
      memories.filter((m) =>
        ["INVARIANT", "WARNING"].includes(String(m.category)),
      ).length,
    );
    return { claims, messages, memories };
  }
  if (route === "memory-timeline") {
    const file = url.searchParams.get("file") ?? "",
      commit = url.searchParams.get("commit") ?? "",
      error = url.searchParams.get("error") ?? "";
    if (file) await validatePath(db, c, file);
    return db
      .prepare(
        `select m.id,m.branch,m.revision,m.category,m.created,m.event,json_extract(e.envelope,'$.session') session
   from memories m join events e on e.id=m.event where (?='' or revision=?) and (?='' or exists(select 1 from memory_sources where memory=m.id and path=?))
   and (?='' or m.id in(select memory from error_fingerprints where fingerprint=? union select origin from memory_relationships r join error_fingerprints f on f.memory=r.target where f.fingerprint=?))
   order by created,id limit 100`,
      )
      .all(
        commit,
        commit,
        file,
        file,
        error,
        fingerprint(error),
        fingerprint(error),
      );
  }
  if (
    method === "POST" &&
    (route === "coordination/claim" || route === "coordination/release")
  ) {
    const { id, path, branch, owner, worktree, ttl } = body;
    if (
      !/^[a-f\d-]{36}$/i.test(id) ||
      ![worktree, owner].every(
        (v) => typeof v === "string" && v.length > 0 && v.length <= 128,
      )
    )
      throw Error("Invalid claim");
    if (route.endsWith("release"))
      return {
        released: db
          .prepare(
            "delete from active_claims where id=? and worktree_id=? and owner=?",
          )
          .run(id, redact(worktree), redact(owner)).changes,
      };
    await validatePath(db, c, path);
    if (!Number.isInteger(ttl) || ttl < 10 || ttl > 3600)
      throw Error("Invalid TTL");
    const expires = new Date(Date.now() + ttl * 1000).toISOString();
    const changed = db
      .prepare(
        "insert into active_claims(id,branch,path,owner,expires,worktree_id) values(?,?,?,?,?,?) on conflict(id) do update set expires=excluded.expires where owner=excluded.owner and worktree_id=excluded.worktree_id and branch=excluded.branch and path=excluded.path",
      )
      .run(
        id,
        redact(branch),
        path,
        redact(owner),
        expires,
        redact(worktree),
      ).changes;
    if (!changed) throw Error("Claim conflict");
    return { id, expires };
  }
  if (route === "coordination/message" && method === "POST") {
    const { id, branch, kind, path, message } = body;
    if (
      !/^[a-f\d-]{36}$/i.test(id) ||
      !["REDIRECT", "COLLISION", "DEAD_END_BROADCAST", "DONE"].includes(kind) ||
      typeof message !== "string" ||
      message.length > 2000
    )
      throw Error("Invalid advisory");
    if (path) await validatePath(db, c, path);
    db.prepare(
      "insert or ignore into handoff_messages(id,branch,message,created,kind,path) values(?,?,?,?,?,?)",
    ).run(
      id,
      redact(branch),
      redact(message),
      new Date().toISOString(),
      kind,
      path ?? "",
    );
    return { id };
  }
}
