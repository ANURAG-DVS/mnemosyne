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
| GET | /projects/{id}/context | Cited briefing with a byte-based token upper bound |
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

Briefing budget accepts 500, 1000, 2000 or 4000. UTF-8 byte length is used as a conservative token bound. This overestimates usage for typical model tokenizers. It is not a provider-specific token count.

Modification is deliberately explicit. PATCH supplies summary, detail and status, and records the prior memory in memory_versions. A person marks a memory ACTIVE after verifying its source evidence. DELETE removes the underlying event and all memories derived from that event so residual copies are not left behind.


Privacy updates accept days and optional ignoredPaths, a list of repository-relative Ant-style globs. Git sync accepts branch, commit, a complete files hash manifest, optional sanitized excerpts and dirty. Dirty working-tree checks invalidate current evidence without creating a commit snapshot. Clean snapshots are immutable. Historical queries use their stored memory state with offline concept-hash ranking and preserve citations.

Extraction enqueues a job. Invalid claim output fails immediately. Transport failures retry with a bounded lease. Analytics distinguish configured-rate, local-inference and unknown costs. Unknown costs are never converted into a known zero.
