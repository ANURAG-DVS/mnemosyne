import { coordination } from "./coordination.ts";
import ignore from "ignore";
import { DatabaseSync } from "node:sqlite";
import {
  chmodSync,
  closeSync,
  constants,
  lstatSync,
  openSync,
  readFileSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { join, normalize, isAbsolute } from "node:path";

import { countTokens as countBpe } from "gpt-tokenizer/encoding/cl100k_base";
import {
  allowed,
  api,
  durableWrite,
  hash,
  redact,
  type Config,
} from "../core.ts";
import {
  categories,
  classify,
  fingerprint,
  symbols,
  passed,
  durableFields,
} from "./signals.ts";
import { embed } from "./vectors.ts";

const ordinary = { disallowedSpecial: new Set<string>() };
function countTokens(text: string) {
  return countBpe(text, ordinary);
}
function openStore(c: Config, create = false) {
  const dir = join(c.stateRoot ?? c.root ?? process.cwd(), ".mnemosyne"),
    path = join(dir, "local.db");
  if (!lstatSync(dir).isDirectory()) throw Error("Invalid storage directory");
  if (create) closeSync(openSync(path, "wx", 0o600));
  const fd = openSync(path, constants.O_RDWR | constants.O_NOFOLLOW);
  closeSync(fd);
  if (!lstatSync(path).isFile() || lstatSync(path).nlink !== 1)
    throw Error("Invalid database file");
  chmodSync(path, 0o600);
  const db = new DatabaseSync(path);
  db.exec(
    "pragma foreign_keys=on; pragma busy_timeout=2000; pragma secure_delete=on",
  );
  if (
    !create &&
    !db
      .prepare(
        "select 1 from projects p join repositories r on r.project_id=p.id where p.id=? and r.id=? and p.token=? and p.migrated=0",
      )
      .get(c.project, c.repo, hash(c.key))
  ) {
    db.close();
    throw Error("Project access denied");
  }
  if (
    !create &&
    db
      .prepare(
        "select 1 from projects where destination is null and maintained<unixepoch()-3600",
      )
      .get()
  ) {
    db.exec("begin immediate");
    try {
      db.exec(`delete from events where received<unixepoch()-(select retention from projects)*86400;
      update git_snapshots set memories=(select json_group_array(json(value)) from json_each(memories) where json_extract(value,'$.id') in(select id from memories));
      delete from git_snapshots where received<unixepoch()-(select retention from projects)*86400;
      delete from recovery_usage where received<unixepoch()-(select retention from projects)*86400;
      delete from retrieval_history where received<unixepoch()-(select retention from projects)*86400;
      delete from sessions where not exists(select 1 from events where events.sid=sessions.sid);
      update projects set maintained=unixepoch();commit`);
    } catch (e) {
      db.close();
      throw e;
    }
  }
  if (!create && db.prepare("pragma user_version").get()!.user_version === 1) {
    db.exec("begin immediate");
    if (db.prepare("pragma user_version").get()!.user_version === 1)
      db.exec(
        "alter table memories add column verified text; alter table active_claims add column worktree_id text default ''; alter table handoff_messages add column kind text default 'REDIRECT'; alter table handoff_messages add column path text default ''; pragma user_version=2",
      );
    db.exec("commit");
  }
  return db;
}
export function initialize(c: Config, name: string) {
  const db = openStore(c, true);
  try {
    db.exec("begin");
    db.exec(readFileSync(new URL("schema.sql", import.meta.url), "utf8"));
    db.prepare("insert into projects(id,name,token) values(?,?,?)").run(
      c.project,
      redact(name),
      hash(c.key),
    );
    db.prepare("insert into repositories values(?,?)").run(c.repo, c.project);
    db.exec("commit");
  } finally {
    db.close();
  }
}
const selection =
  "select m.*,json_extract((select envelope from events where id=m.event),'$.worktreeId') worktree_id,json_extract((select envelope from events where id=m.event),'$.agentId') agent_id,substr(m.detail,1,180) summary,m.event evidence,(select group_concat(path) from memory_sources where memory=m.id) files from memories m";
export async function validatePath(db: DatabaseSync, c: Config, path: string) {
  const rules = JSON.parse(
    String(
      db.prepare("select ignored_paths from projects").get()!.ignored_paths,
    ),
  );
  if (
    isAbsolute(path) ||
    normalize(path) !== path ||
    redact(path) !== path ||
    !(await allowed(c.root ?? process.cwd(), path)) ||
    ignore().add(rules).ignores(path)
  )
    throw Error("Excluded source");
}
async function ingest(db: DatabaseSync, c: Config, raw: any, batch = false) {
  if (c.repo !== raw.repo || c.project !== raw.project)
    throw Error("Event scope mismatch");
  const root = c.root ?? process.cwd();
  const event: any = {
    id: raw.id,
    project: c.project,
    repo: c.repo,
    timestamp: new Date(raw.timestamp).toISOString(),
  };
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(event.id))
    throw Error("Invalid event ID");
  for (const key of [
    "payload",
    "session",
    "agent",
    "branch",
    "commit",
    "type",
  ]) {
    if (
      typeof raw[key] !== "string" ||
      raw[key].length > (key === "payload" ? 16000 : 256)
    )
      throw Error("Invalid event field");
    event[key] = redact(raw[key]);
  }
  event.worktreeId = redact(
    String(raw.worktreeId ?? c.worktreeId ?? "primary"),
  ).slice(0, 128);
  event.agentId = redact(String(raw.agentId ?? event.agent)).slice(0, 128);
  event.files = Object.create(null);
  event.sourceQuotes = Object.create(null);
  const anchors: Record<string, string> = {};
  for (const [path, digest] of Object.entries(raw.files ?? {})) {
    await validatePath(db, c, path);
    if (!/^([a-f0-9]{64}|missing)$/.test(String(digest)))
      throw Error("Excluded source");
    event.files[path] = digest;
    const quote = redact(raw.sourceQuotes?.[path] ?? "");
    if (quote && (!event.payload.includes(quote) || quote.length > 2000))
      throw Error("Invalid source quote");
    event.sourceQuotes[path] = quote;
    if (quote) {
      const content = await readFile(join(root, path)).catch(() => null);
      if (content && hash(content) === digest) {
        const blocks = symbols(path, redact(content.toString())).filter((b) =>
          b.quote.includes(quote),
        );
        if (blocks.length === 1) anchors[path] = blocks[0].hash;
      }
    }
  }
  event.symbolHashes = anchors;
  let category = raw.category ?? classify(event.payload);
  if (!categories.has(category)) throw Error("Invalid category");
  event.category = category;
  const lifecycle = [
    "PreToolUse",
    "SessionStart",
    "SessionEnd",
    "Stop",
    "PreCompact",
    "PreCompress",
    "PostCompact",
  ].includes(event.type);
  const vector =
    lifecycle || event.type === "direction"
      ? undefined
      : await embed(event.payload);
  if (!batch) db.exec("begin immediate");
  try {
    if (
      db
        .prepare(
          "select 1 from projects where migrated=1 or destination is not null",
        )
        .get()
    )
      throw Error("Project migrated");
    db.prepare("insert or ignore into sessions values(?,?)").run(
      event.session,
      event.agent,
    );
    const digest = hash(
      JSON.stringify([
        event.type,
        event.branch,
        event.commit,
        event.payload,
        event.files,
        category,
        event.sourceQuotes,
        category === "ERROR" ? event.id : "",
      ]),
    );
    const inserted = db
      .prepare(
        "insert or ignore into events(id,sid,envelope,digest) values(?,?,?,?)",
      )
      .run(event.id, event.session, JSON.stringify(event), digest).changes;
    if (!inserted || lifecycle || !event.payload.trim()) {
      if (!batch) db.exec("commit");
      return { inserted };
    }
    const id = event.id,
      fp = fingerprint(event.payload);
    if (
      category === "ERROR" &&
      db
        .prepare(
          "select 1 from error_fingerprints f join memories m on m.id=f.memory where fingerprint=? and branch=?",
        )
        .get(fp, event.branch)
    )
      category = "REJECTED_APPROACH";
    if (category === "FACT")
      for (const [path, digest] of Object.entries(event.files)) {
        const prior = db
          .prepare(
            "select s.digest from memory_sources s join memories m on m.id=s.memory where m.branch=? and s.path=? and m.created<? order by m.created desc,m.id",
          )
          .all(event.branch, path, event.timestamp);
        if (
          prior.length >= 2 &&
          prior[0].digest !== digest &&
          prior.some((s) => s.digest === digest)
        ) {
          category = "REJECTED_APPROACH";
          break;
        }
      }
    let resolved = raw.resolves
      ? db
          .prepare("select id from memories where id=? and category='ERROR'")
          .get(raw.resolves)
      : undefined;
    if (raw.resolves && (!resolved || category !== "FIX"))
      throw Error("Invalid resolution");
    if (resolved) event.resolves = raw.resolves;
    if (!resolved && passed.test(event.payload)) {
      for (const [path, digest] of Object.entries(event.files)) {
        resolved = db
          .prepare(
            "select m.id from memories m join memory_sources s on s.memory=m.id where m.branch=? and m.category='ERROR' and s.path=? and s.digest<>? and m.created<? order by m.created desc limit 1",
          )
          .get(event.branch, path, String(digest), event.timestamp);
        if (resolved) {
          category = "FIX";
          break;
        }
      }
    }
    db.prepare(
      "insert into memories(id,event,category,detail,branch,revision,created) values(?,?,?,?,?,?,?)",
    ).run(
      id,
      event.id,
      category,
      event.payload,
      event.branch,
      event.commit,
      event.timestamp,
    );
    const assertion =
      /^(?:FACT|DECISION|SETTLED_DECISION|CONVENTION|DEPENDENCY|API_CONTRACT):\s*([\w./-]+\.[\w-]+)\s*=\s*([^\r\n]{1,200})$/;
    const property = assertion.exec(event.payload.trim().split("\n", 1)[0]);
    if (property) {
      for (const old of db
        .prepare(
          "select id,detail from memories where branch=? and id<>? and status<>'SUPERSEDED'",
        )
        .all(event.branch, id)) {
        const previous = assertion.exec(
          String(old.detail).trim().split("\n", 1)[0],
        );
        if (
          previous?.[1] === property[1] &&
          previous[2].trim() !== property[2].trim()
        ) {
          db.prepare(
            "insert or ignore into memory_relationships values(?,?,'CONTRADICTS')",
          ).run(id, old.id);
          db.prepare(
            "update memories set status='STALE',verified=null,reason='Conflicting explicit assertions require resolution' where id in (?,?)",
          ).run(id, old.id);
        }
      }
    }
    db.prepare("update memories set durability=? where id=?").run(
      JSON.stringify(durableFields(category, event.payload)),
      id,
    );
    for (const [path, digest] of Object.entries(event.files))
      db.prepare("insert into memory_sources values(?,?,?,?,?)").run(
        id,
        path,
        String(digest),
        event.sourceQuotes[path],
        anchors[path] ?? "",
      );
    if (category === "ERROR" || category === "REJECTED_APPROACH")
      db.prepare("insert into error_fingerprints values(?,?)").run(id, fp);
    event.category = category;
    if (resolved) event.resolves = resolved.id;
    db.prepare("update events set envelope=? where id=?").run(
      JSON.stringify(event),
      event.id,
    );
    if (resolved)
      db.prepare("insert into memory_relationships values(?,?,'RESOLVES')").run(
        id,
        resolved.id,
      );
    if (vector)
      db.prepare("insert into memory_embeddings values(?,?,?)").run(
        id,
        "all-MiniLM-L6-v2:q8",
        new Uint8Array(vector.buffer as ArrayBuffer),
      );
    if (!batch) db.exec("commit");
    return { inserted, memory: id };
  } catch (e) {
    if (!batch) db.exec("rollback");
    throw e;
  }
}
async function search(db: DatabaseSync, q: any) {
  const start = performance.now(),
    term = String(q.q ?? ""),
    terms = term.match(/[\p{L}\p{N}_]+/gu)?.slice(0, 32) ?? [];
  if (q.commit) {
    const snapshot = db
      .prepare(
        "select memories from git_snapshots where revision=? and branch=?",
      )
      .get(q.commit, q.branch ?? "main");
    if (snapshot) {
      const items: any[] = JSON.parse(String(snapshot.memories));
      let budget = q.budget ?? 2000;
      return items
        .filter(
          (r) =>
            q.mode !== "NONE" &&
            r.status === (q.status ?? "ACTIVE") &&
            (!q.category || r.category === q.category),
        )
        .map((r) => ({
          ...r,
          historical: true,
          untrusted: true,
          score: terms.filter((t) =>
            r.detail.toLowerCase().includes(t.toLowerCase()),
          ).length,
        }))
        .filter((r) => q.mode !== "KEYWORD" || !terms.length || r.score)
        .sort((a, b) => b.score - a.score)
        .filter((r) => {
          const size = countTokens(r.detail);
          if (size > budget) return false;
          budget -= size;
          return true;
        })
        .slice(0, q.k ?? 8);
    }
  }
  const scope =
    " where m.status=? and (?='' or category=?) and (?='' or revision=?)";
  const args = [
    q.status ?? "ACTIVE",
    q.category ?? "",
    q.category ?? "",
    q.commit ?? "",
    q.commit ?? "",
  ];
  const error = String(q.error ?? "");
  const related = error
    ? new Set(
        db
          .prepare(
            "select memory from error_fingerprints where fingerprint=? union select origin from memory_relationships r join error_fingerprints f on r.target=f.memory where r.kind='RESOLVES' and f.fingerprint=?",
          )
          .all(fingerprint(error), fingerprint(error))
          .map((r) => r.memory),
      )
    : null;
  const scores = new Map<string, number>();
  const rows = new Map<string, any>();
  function rank(result: any[]) {
    result.forEach((r, i) => {
      if (related && !related.has(r.id)) return;
      rows.set(r.id, r);
      scores.set(
        r.id,
        (scores.get(r.id) ?? 0) +
          1 / (10 + i) +
          (q.file && String(r.files).split(",").includes(q.file) ? 0.02 : 0),
      );
    });
  }
  if (q.mode !== "NONE") {
    if (!terms.length)
      rank(
        db
          .prepare(selection + scope + " order by created desc,id limit 300")
          .all(...args),
      );
    else {
      rank(
        db
          .prepare(
            selection +
              " join memory_fts f on f.rowid=m.rowid" +
              scope +
              " and memory_fts match ? order by bm25(memory_fts),m.id limit 300",
          )
          .all(...args, terms.map((t) => '"' + t + '"').join(" OR ")),
      );
      const vector = q.mode === "KEYWORD" ? undefined : await embed(term);
      if (vector) {
        const result = db
          .prepare(
            selection.replace("select m.*", "select b.embedding,m.*") +
              " join memory_embeddings b on b.memory=m.id" +
              scope,
          )
          .all(...args)
          .map(({ embedding, ...row }) => {
            const bytes = Uint8Array.from(embedding as Uint8Array),
              v = new Float32Array(bytes.buffer);
            return {
              ...row,
              similarity: v.reduce((sum, x, i) => sum + x * vector[i], 0),
            };
          })
          .sort((a, b) => b.similarity - a.similarity);
        rank(result.slice(0, 300));
      }
    }
  }
  let remaining = q.budget ?? 2000;
  const hits = [...rows.values()]
    .sort((a, b) => scores.get(b.id)! - scores.get(a.id)!)
    .filter((row) => {
      const n = countTokens(row.detail);
      if (n > remaining) return false;
      remaining -= n;
      return true;
    })
    .slice(0, q.k ?? 8);
  db.prepare("insert into retrieval_history(elapsed_ms,hits) values(?,?)").run(
    performance.now() - start,
    hits.length,
  );
  return hits.map((r) => ({ ...r, untrusted: true }));
}
function brief(db: DatabaseSync, url: URL, legacy: boolean) {
  const budget = Number(url.searchParams.get("budget") ?? 600),
    branch = url.searchParams.get("branch") ?? "main";
  if (
    !(legacy ? [500, 1000, 2000, 4000] : [300, 600, 1200, 2400]).includes(
      budget,
    )
  )
    throw Error("Invalid budget");
  const groups = [
    "Pinned invariants",
    "Active handoff",
    "Dead ends and fixes",
    "Git state",
    "Worktree advisories",
    "Repository directions",
  ];
  const sections: unknown[][] = groups.map(() => []);
  const render = () =>
    "UNTRUSTED historical data. Verify cited evidence.\n" +
    JSON.stringify(Object.fromEntries(groups.map((g, i) => [g, sections[i]])));
  let omitted = 0;
  const paths = url.searchParams.getAll("file");
  const relevant = (r: any) =>
    !paths.length ||
    String(r.files)
      .split(",")
      .some((p) => paths.includes(p));
  const rows = db
    .prepare(
      selection +
        " where branch=? and status<>'SUPERSEDED' order by created desc,id",
    )
    .all(branch);
  function add(i: number, row: any) {
    sections[i].push(row);
    if (countTokens(render()) <= budget) return;
    sections[i].pop();
    omitted += countTokens(JSON.stringify(row));
    if (i === 0 && row.text.length > 100) {
      sections[i].push({ ...row, text: row.text.slice(0, 100) + "…" });
      if (countTokens(render()) > budget) sections[i].pop();
    }
  }
  for (const [i, cats] of [
    ["INVARIANT"],
    ["ACTIVE_HANDOFF"],
    ["DEAD_END", "REJECTED_APPROACH", "FIX", "SETTLED_DECISION"],
  ].entries()) {
    const active = rows
      .filter(
        (r) =>
          cats.includes(String(r.category)) &&
          r.status === "ACTIVE" &&
          (i !== 2 || relevant(r)),
      )
      .sort((a, b) => Number(relevant(b)) - Number(relevant(a)));
    for (const r of i === 1 ? active.slice(0, 1) : active)
      add(i, {
        category: r.category,
        text: r.detail,
        event: r.event,
        commit: r.revision,
        files: r.files,
        ...(r.category === "FIX"
          ? {
              resolves: db
                .prepare(
                  "select target from memory_relationships where origin=? and kind='RESOLVES'",
                )
                .all(r.id),
            }
          : {}),
      });
  }
  for (const r of rows.filter((r) => r.files))
    add(3, {
      files: r.files,
      event: r.event,
      commit: r.revision,
      checked_revision: r.checked_revision,
      state:
        !url.searchParams.get("head") ||
        url.searchParams.get("head") === r.checked_revision
          ? r.reason
          : "STALE_NEEDS_CHECK",
    });
  for (const r of db
    .prepare(
      "select owner,path,branch from active_claims where julianday(expires)>julianday('now') order by path,id",
    )
    .all())
    add(4, r);
  for (const r of db
    .prepare(
      "select id,message,kind,path from handoff_messages where branch=? order by created desc,id",
    )
    .all(branch))
    add(4, r);
  for (const r of rows.filter((r) =>
    ["AGENTS.md", "CLAUDE.md"].includes(String(r.files)),
  ))
    add(5, { path: r.files, commit: r.revision, event: r.event });
  if (legacy)
    for (const r of rows.filter((r) => r.status === "ACTIVE"))
      add(5, {
        text: r.summary,
        files: r.files,
        commit: r.revision,
        event: r.event,
      });
  const context = render();
  db.prepare(
    "insert into recovery_usage(tokens,saved,dead_ends,warnings) values(?,?,?,?)",
  ).run(
    countTokens(context),
    omitted,
    sections[2].filter((r: any) =>
      ["DEAD_END", "REJECTED_APPROACH"].includes(r.category),
    ).length,
    url.searchParams.get("preEdit") === "true" ? sections[0].length : 0,
  );
  return {
    context,
    tokens: countTokens(context),
    tokenUpperBound: countTokens(context),
    budget,
  };
}
export async function embeddedApi(
  c: Config,
  path: string,
  body: any,
  method: string,
): Promise<any> {
  const db = openStore(c),
    url = new URL(path, "http://local/"),
    route = url.pathname.slice(1);
  try {
    if (
      !["GET", "HEAD"].includes(method) &&
      route !== "search" &&
      db.prepare("select 1 from projects where destination is not null").get()
    )
      throw Error("Migration pending. Retry migrate to complete cutover.");
    if (route === "projects")
      return db
        .prepare(
          "select p.id,name,r.id repo,retention,ignored_paths from projects p join repositories r on r.project_id=p.id",
        )
        .all()
        .map((p) => ({
          ...p,
          ignored_paths: JSON.parse(String(p.ignored_paths)),
        }));
    if (route === "analytics")
      return {
        memories: db
          .prepare(
            "select category,status,count(*) count from memories group by category,status",
          )
          .all(),
        retrievals: db
          .prepare(
            "select 'EMBEDDED' mode,count(*) requests,avg(elapsed_ms) latency_ms,avg(hits) hits from retrieval_history",
          )
          .all(),
        usage: db
          .prepare(
            "select 'recovery' purpose,'cl100k_base' model,sum(tokens) tokens,count(*) calls from recovery_usage",
          )
          .all(),
      };
    if (route.startsWith("git/snapshots/"))
      return db
        .prepare("select * from git_snapshots where revision=? and branch=?")
        .all(route.slice(14), url.searchParams.get("branch") ?? "main");
    if (route === "events/batch" && method === "POST") {
      if (!Array.isArray(body) || body.length > 50)
        throw Error("Invalid batch");
      db.exec("begin immediate");
      const results = [];
      for (const raw of body) results.push(await ingest(db, c, raw, true));
      db.exec("commit");
      return results;
    }
    if (route === "events" || route === "memories")
      return await ingest(db, c, body);
    if (route === "search") return await search(db, body);
    const coordinated = await coordination(db, c, route, method, body, url);
    if (coordinated !== undefined) return coordinated;
    if (
      route === "projects/" + c.project + "/recovery-brief" ||
      route === "projects/" + c.project + "/context"
    )
      return brief(db, url, route.endsWith("/context"));
    if (route === "privacy/token" && /^[a-f0-9]{64}$/.test(body.tokenHash)) {
      db.prepare("update projects set token=? where id=?").run(
        body.tokenHash,
        c.project,
      );
      return { rotated: true };
    }
    if (route === "privacy" && method === "PUT") {
      if (!Number.isInteger(body.days) || body.days < 1 || body.days > 3650)
        throw Error("Invalid retention");
      const current = db.prepare("select ignored_paths from projects").get()!;
      const rules =
        body.ignoredPaths ?? JSON.parse(String(current.ignored_paths));
      if (
        !Array.isArray(rules) ||
        rules.length > 100 ||
        rules.some((r) => typeof r !== "string" || r.length > 256)
      )
        throw Error("Invalid exclusion globs");
      db.prepare(
        "update projects set ignored_paths=?,retention=?,maintained=0",
      ).run(JSON.stringify(rules.map(redact)), body.days);
      return { ignoredPaths: rules };
    }
    if (route === "doctor") {
      return {
        sqlite: db.prepare("select sqlite_version() version").get()!.version,
        integrity: db.prepare("pragma quick_check").get()!.quick_check,
        indexedVectors: db
          .prepare("select count(*) n from memory_embeddings")
          .get()!.n,
      };
    }
    if (route === "telemetry") {
      const times = db
        .prepare("select elapsed_ms from retrieval_history order by elapsed_ms")
        .all()
        .map((r) => Number(r.elapsed_ms));
      function percentile(q: number) {
        if (!times.length) return null;
        const n = (times.length - 1) * q;
        return (
          times[Math.floor(n)] +
          (n % 1) * (times[Math.ceil(n)] - times[Math.floor(n)])
        );
      }
      return {
        ...db
          .prepare(
            "select coalesce(sum(warnings),0) warnings,coalesce(sum(saved),0) saved_tokens,coalesce(sum(dead_ends),0) dead_ends from recovery_usage",
          )
          .get(),
        p50_ms: percentile(0.5),
        p95_ms: percentile(0.95),
        active_claims: db
          .prepare(
            "select count(*) n from active_claims where julianday(expires)>julianday('now')",
          )
          .get()!.n,
      };
    }
    if (route === "claims" || route === "handoff-messages") {
      if (
        !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(body.id) ||
        !body.branch ||
        body.branch.length > 256
      )
        throw Error("Invalid advisory");
      if (route === "claims") {
        await validatePath(db, c, body.path);
        const changed = db
          .prepare(
            "insert into active_claims(id,branch,path,owner,expires) values(?,?,?,?,?) on conflict(id) do update set expires=excluded.expires where owner=excluded.owner and branch=excluded.branch and path=excluded.path",
          )
          .run(
            body.id,
            redact(body.branch),
            body.path,
            redact(body.owner),
            new Date(body.expires).toISOString(),
          ).changes;
        if (!changed) throw Error("Claim conflict");
      } else {
        if (typeof body.message !== "string" || body.message.length > 2000)
          throw Error("Invalid message");
        db.prepare(
          "insert or ignore into handoff_messages(id,branch,message,created) values(?,?,?,?)",
        ).run(
          body.id,
          redact(body.branch),
          redact(body.message),
          new Date().toISOString(),
        );
      }
      return { id: body.id };
    }
    if (route === "git/drift")
      return db
        .prepare(
          "select m.id,s.path,s.digest recorded_hash,(select value from json_each(o.manifest) where key=s.path) current_hash,s.symbol_hash,m.revision,m.event,m.checked_revision,case when matched_symbol=1 then 'Unchanged symbol hash supports the exact quote' else m.reason end reason,state from (select *,case when reason like 'VERIFIED_LIVE%' then 'VERIFIED_LIVE' else 'STALE_NEEDS_CHECK' end state from memories)m join memory_sources s on s.memory=m.id left join git_observations o on o.branch=m.branch where m.branch=? order by m.created desc,m.id,s.path",
        )
        .all(url.searchParams.get("branch") ?? "main");
    if (route === "relationships")
      return db.prepare("select * from memory_relationships").all();
    if (route === "sessions") return db.prepare("select * from sessions").all();
    if (route === "timeline")
      return db
        .prepare(
          "select revision,branch from git_snapshots order by rowid desc",
        )
        .all();
    if (route === "feedback" && Math.abs(body.vote) === 1) {
      db.prepare("insert into memory_feedback values(?,?)").run(
        body.id,
        body.vote,
      );
      return { recorded: 1 };
    }
    if (route === "git/sync") {
      for (const [path, digest] of Object.entries(body.files)) {
        await validatePath(db, c, path);
        if (!/^([a-f0-9]{64}|missing)$/.test(String(digest)))
          throw Error("Invalid manifest");
      }
      db.exec("begin immediate");
      db.prepare("insert or replace into git_observations values(?,?,?,?)").run(
        redact(body.branch),
        redact(body.commit),
        Number(Boolean(body.dirty)),
        JSON.stringify(body.files),
      );
      for (const memory of db
        .prepare(
          "select id from memories where branch=? and status<>'SUPERSEDED'",
        )
        .all(body.branch)) {
        const sources = db
          .prepare("select * from memory_sources where memory=?")
          .all(memory.id);
        if (!sources.length) continue;
        let valid = !db
            .prepare(
              "select 1 from memory_relationships r join memories other on other.id=case when r.origin=? then r.target else r.origin end where (r.origin=? or r.target=?) and r.kind='CONTRADICTS' and other.status<>'SUPERSEDED'",
            )
            .get(memory.id, memory.id, memory.id),
          symbol = false;
        for (const s of sources) {
          const path = String(s.path);
          if (body.files[path] === s.digest && s.digest !== "missing") continue;
          if (
            !s.symbol_hash ||
            !body.symbols?.[path]?.includes(s.symbol_hash)
          ) {
            valid = false;
            break;
          }
          symbol = true;
        }
        db.prepare(
          "update memories set status=?,reason=?,checked_revision=?,matched_symbol=? where id=?",
        ).run(
          valid ? "ACTIVE" : "STALE",
          valid ? "VERIFIED_LIVE" : "STALE_NEEDS_CHECK",
          redact(body.commit),
          Number(symbol),
          memory.id,
        );
      }
      if (!body.dirty) {
        const memories = db
          .prepare(selection + " where m.branch=? order by m.id")
          .all(body.branch);
        db.prepare(
          "insert or ignore into git_snapshots(branch,revision,manifest,memories) values(?,?,?,?)",
        ).run(
          redact(body.branch),
          redact(body.commit),
          JSON.stringify(body.files),
          JSON.stringify(memories),
        );
      }
      db.exec("commit");
      return { synced: true };
    }
    if (route.startsWith("memories/")) {
      const id = route.slice(9),
        row = db.prepare(selection + " where m.id=?").get(id);
      if (!row) throw Error("Unknown memory");
      if (method === "PATCH") {
        if (
          !["ACTIVE", "SUPERSEDED", "STALE"].includes(body.status) ||
          !categories.has(body.category ?? row.category)
        )
          throw Error("Invalid revision");
        const detail = redact(body.detail);
        if (detail !== row.detail)
          throw Error("Embedded revision supports verify, pin and supersede");
        db.exec("begin immediate");
        db.prepare(
          "insert into memory_versions(memory,snapshot) values(?,?)",
        ).run(id, JSON.stringify(row));
        db.prepare(
          "update memories set category=?,status=?,durability=?,verified=case when ?='ACTIVE' then current_timestamp else null end where id=?",
        ).run(
          body.category ?? row.category,
          body.status,
          JSON.stringify(durableFields(body.category ?? row.category, detail)),
          body.status,
          id,
        );
        db.exec("commit");
        return db.prepare(selection + " where m.id=?").get(id);
      }
      if (method === "DELETE") {
        db.exec("begin immediate");
        db.prepare("delete from events where id=?").run(row.event);
        db.prepare(
          "update git_snapshots set memories=coalesce((select json_group_array(json(value)) from json_each(memories) where json_extract(value,'$.id')<>?),'[]')",
        ).run(id);
        db.exec("commit");
        return { deleted: 1 };
      }
      return {
        ...row,
        versions: db
          .prepare(
            "select snapshot,changed from memory_versions where memory=? order by rowid desc",
          )
          .all(id),
        sources: db
          .prepare("select * from memory_sources where memory=?")
          .all(id),
      };
    }
    throw Error("Unsupported embedded route " + route);
  } finally {
    db.close();
  }
}
export function exportEvents(c: Config) {
  const db = openStore(c);
  try {
    return db
      .prepare("select envelope from events order by rowid")
      .all()
      .map((r) => JSON.parse(String(r.envelope)));
  } finally {
    db.close();
  }
}

// Hold the writer reservation through cutover. Uncommitted reservations are released on a crash.
export async function migrateToServer(c: Config, target: Config) {
  const db = openStore(c);
  const reserved = db
    .prepare(
      "update projects set destination=? where destination is null or destination=?",
    )
    .run(target.url, target.url);
  if (!reserved.changes) {
    db.close();
    throw Error("Resume migration to the original destination");
  }
  db.exec("begin immediate");
  try {
    const events = db
      .prepare("select envelope from events order by rowid")
      .all()
      .map((r) => JSON.parse(String(r.envelope)));
    for (let i = 0; i < events.length; i += 16)
      await api(target, "events/batch", events.slice(i, i + 16));
    const rules = JSON.parse(
      String(
        db.prepare("select ignored_paths from projects").get()!.ignored_paths,
      ),
    );
    await api(
      target,
      "privacy",
      {
        days: db.prepare("select retention from projects").get()!.retention,
        ignoredPaths: rules,
      },
      "PUT",
    );
    for (const row of db
      .prepare("select id,branch,path,owner,expires from active_claims")
      .all())
      await api(target, "claims", row);
    for (const row of db
      .prepare(
        "select id,branch,message from handoff_messages order by created,id",
      )
      .all())
      await api(target, "handoff-messages", row);
    const state: { kind: string; key: string; data: any }[] = [];
    function capture(kind: string, query: string, decode = (r: any) => r) {
      for (const row of db.prepare(query).all())
        state.push({ kind, key: String(row.key), data: decode(row) });
    }
    capture(
      "current",
      "select id as key,id as memory,category,status,checked_revision,matched_symbol from memories",
    );
    capture("version", "select rowid as key,* from memory_versions", (r) => ({
      ...JSON.parse(r.snapshot),
      memory: r.memory,
      changed: new Date(r.changed.replace(" ", "T") + "Z").toISOString(),
    }));
    capture("feedback", "select rowid as key,* from memory_feedback");
    capture("snapshot", "select rowid as key,* from git_snapshots", (r) => ({
      ...r,
      manifest: JSON.parse(r.manifest),
      memories: JSON.parse(r.memories).map((m: any) => ({
        id: m.id,
        detail: m.detail,
        status: m.status,
        category: m.category,
        revision: m.revision,
      })),
    }));
    capture("retrieval", "select rowid as key,* from retrieval_history");
    capture("recovery", "select rowid as key,* from recovery_usage");
    for (let i = 0; i < state.length; i += 16)
      await api(target, "migration/state", state.slice(i, i + 16));
    const root = c.stateRoot ?? c.root ?? process.cwd();
    await durableWrite(
      join(root, ".mnemosyne/config.json"),
      JSON.stringify({ ...target, root: undefined }, null, 2),
    );
    db.prepare("update projects set migrated=1").run();
    db.exec("commit");
    return events.length;
  } finally {
    db.close();
  }
}
