# API

All application routes are under /api/v1. Authenticate with an Authorization header containing a Bearer project token. The operator token authorizes only project registration. Other tokens are hashed before storage. A project token grants access to one repository.

The generated OpenAPI document is committed as openapi.json. Regenerate it from /v3/api-docs after starting the server.

| Method | Path | Purpose |
|---|---|---|
| POST | /projects | Register project and repository with operator token |
| GET | /projects | Current authorized project |
| POST | /events | Ingest an event |
| POST | /events/batch | Atomically ingest up to 50 events |
| POST | /memories | Record a memory using a manual event envelope |
| GET | /memories/{id} | Read content, evidence and versions |
| PATCH | /memories/{id} | Explicitly revise and verify, or supersede |
| DELETE | /memories/{id} | Purge source event and its derived memories |
| POST | /search | Run scoped retrieval |
| GET | /projects/{id}/context | Cited briefing with a cl100k_base token budget |
| POST | /feedback | Record a +1 or -1 vote |
| POST | /git/sync | Submit complete allowed source hash manifest |
| POST | /events/{event}/extract | Explicit optional model extraction |
| POST | /privacy/token | Rotate project credential using a SHA-256 token hash |
| POST | /embeddings/reindex | Atomically select and rebuild a 384-dimensional model index |
| GET | /processing/jobs | Read durable extraction job states |
| GET | /git/snapshots/{revision} | Read a stored source manifest and memory state |
| GET | /analytics | Category counts, retrieval latency and briefing usage |
| GET | /sessions | Latest sessions |
| GET | /timeline | Latest Git checks |
| GET | /relationships | Error resolution relationships |
| PUT | /privacy | Set retention between 1 and 3650 days |

An event requires id, project, repo, session, agent, timestamp, type, branch, commit and payload. Optional files maps repository-relative paths to SHA-256 digests. Optional category must be an enum from Knowledge.Category. Optional resolves links a FIX to an ERROR in the same repository. Optional sourceQuotes maps source paths to exact payload substrings used for later file-evidence checking. The server recomputes its canonical content hash after redaction.

Search accepts q, branch, commit, file, category, k, budget, mode, error and status. Modes are NONE, KEYWORD, VECTOR, HYBRID and GIT. Status defaults to ACTIVE. An explicit commit allows a historical source revision, including memories currently marked stale. Historical retrieval does not reconstruct the full state of every file at that revision.

Briefing budget accepts 500, 1000, 2000 or 4000. The legacy tokenUpperBound field reports the rendered context count with cl100k_base BPE.

Modification is deliberately explicit. PATCH supplies summary, detail and status, and records the prior memory in memory_versions. A person marks a memory ACTIVE after verifying its source evidence. DELETE removes the underlying event and all memories derived from that event so residual copies are not left behind.


Privacy updates accept days and optional ignoredPaths, a list of repository-relative Ant-style globs. Git sync accepts branch, commit, a complete files hash manifest, optional sanitized excerpts and dirty. Dirty working-tree checks invalidate current evidence without creating a commit snapshot. Clean snapshots are immutable. Historical queries use their stored memory state with offline concept-hash ranking and preserve citations.

Extraction enqueues a job. Invalid claim output fails immediately. Transport failures retry with a bounded lease. Analytics distinguish configured-rate, local-inference and unknown costs. Unknown costs are never converted into a known zero.

## Run 1 contracts

| Method and route | Request and response |
|---|---|
| GET /projects/{id}/recovery-brief | `branch` defaults to main. `budget` accepts 300, 600, 1200 or 2400 and defaults to 600. Repeated `file` parameters prioritize relevant pins and filter dead ends. Optional `head` identifies the caller's current revision and `preEdit=true` records a pre-edit delivery. Returns `{context,tokens,tokenUpperBound,budget}`. |
| GET /git/drift | Optional `branch`. Rows contain memory ID, source event, path, recorded and checked revisions, recorded and observed hashes, evidence state and validation reason. |
| GET /telemetry | Returns `warnings,dead_ends,saved_tokens,p50_ms,p95_ms,active_claims`. Percentiles are null before the first retrieval. Saved tokens count candidate content omitted during briefing. |
| POST /claims | Send `{id,branch,path,owner,expires}` with UUID and ISO timestamp. A repeat renews the same claim. |
| POST /handoff-messages | Send `{id,branch,message}`. Repeated message IDs are idempotent. |
| POST /migration/state | Server import for authenticated, previously ingested events. Up to 50 records with `kind,key,data`. Types include current, version, snapshot, feedback, retrieval and recovery. The server validates ownership and stores import receipts. |

The first line of `context` frames all records as untrusted. The remainder is JSON with six ordered arrays named Pinned invariants, Active handoff, Dead ends and fixes, Git state, Worktree advisories and Repository directions. Empty sections remain present. Oversized pins may return a shortened cited preview. Budgets apply to the whole string. Server rows identify source events through `evidence` or `event`, and embedded rows use `event`. The dashboard and terminal treat the returned text as data.

Use explicit event categories or a leading category label. For a structured checkpoint send `ACTIVE_HANDOFF: {"goal":"…","completedSteps":[],"modifiedFiles":[],"openBlockers":[],"exactNextStep":"…","settledDoubts":[]}` as payload. The other structured field contracts are in `schemas/durability.json`. Existing prose memories remain readable. Failed techniques can record an unknown root cause as null. `symbolHashes` maps file paths with exact source quotes to SHA-256 hashes of declaration blocks. Git sync accepts `symbols`, a path-to-hash-list manifest. A changed anchored block requires review even if a different block contains the old quote.

PATCH /memories/{id} additionally accepts optional category. Pin sets INVARIANT, Verify sets ACTIVE and Supersede sets SUPERSEDED. Source-event cascade deletion uses DELETE. Embedded config specifies mode, project, repo and key. Existing configs without mode use the server. The server-only operator token registers projects. `migrate --to-server URL` accepts HTTPS or loopback HTTP and retries against the original destination after interruption.

## Run 2 coordination and disclosure

| Route | Contract |
|---|---|
| GET /coordination | Optional branch and worktree plus repeated file paths. Returns active advisory claims, typed messages and relevant active constraints and failure evidence. A claim belonging to the caller's worktree is omitted. |
| POST /coordination/claim | Send `id,branch,path,owner,worktree,ttl`. TTL is 10–3600 seconds. An identical claim renews the expiry. |
| POST /coordination/release | Send `id,owner,worktree`. Returns the number of matching leases removed. |
| POST /coordination/message | Send `id,branch,kind,path?,message`. Kinds are REDIRECT, COLLISION, DEAD_END_BROADCAST and DONE. |
| GET /memory-timeline | Optional file, commit and error filters. Error text is normalized to the same fingerprint used at ingestion. |
| POST /disclosure | Send measured cl100k_base token counts `flat,index` for the same result set. The difference contributes to recovery telemetry. |
| GET /team-memories | Active, verified INVARIANT and SETTLED_DECISION records for review and export. |

Event envelopes accept optional `worktreeId` and `agentId`. MCP reads local workspace identity at launch and redacts and validates paths through the common engine API. Every MCP result is framed as untrusted. The eight tool names are `mnemosyne_recover_context`, `mnemosyne_search_index`, `mnemosyne_get_evidence`, `mnemosyne_check_before_edit`, `mnemosyne_record`, `mnemosyne_timeline`, `mnemosyne_handoff`, and `mnemosyne_verify_or_forget`. Explicit mutation requires a human-confirmation parameter. Resources live at `mnemosyne://repo/invariants`, `mnemosyne://repo/handoff/latest` and `mnemosyne://repo/dead-ends`.
