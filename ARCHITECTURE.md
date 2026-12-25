# Architecture

Mnemosyne selects an embedded SQLite engine or a Spring Boot service through the same CLI request function. PostgreSQL provides evidence storage, text search, vectors and referential cleanup. The CLI runs separately inside the agent lifecycle and uses disk to absorb short service outages.

```mermaid
flowchart LR
  A[Codex and Claude hooks] --> B[TypeScript projection]
  G[Generic JSON input] --> B
  B --> C[Redaction and ignore rules]
  C --> Q[Private local queue]
  Q --> I[Authenticated event API]
  I --> R[Server redaction and deduplication]
  R --> P[(PostgreSQL and pgvector)]
  R --> E[Verbatim category extraction]
  E --> P
  L[Explicit optional LLM extraction] --> P
  P --> H[Scoped text and vector ranking]
  H --> J[Cited untrusted briefing]
  J --> A
  H --> M[MCP tools]
  P --> U[React dashboard]
  F[Git source manifest] --> V[Evidence invalidation]
  V --> P
```

## Boundaries

Knowledge owns privacy rules, error fingerprints, category recognition and deterministic offline embeddings. Api owns event transactions and repository authorization. Search owns retrieval and briefing budgets. Lifecycle owns Git checks, explicit revision history, retention and analytics. Extractor owns the optional provider boundary. The CLI owns integrations, durable capture and MCP. These are logical modules in one application package. A larger codebase should separate interfaces and packages further.

The server recomputes content hashes after sanitization. Event identity conflicts and repeated content in the same session are ignored. Batch ingestion is atomic. Files are represented by relative paths and SHA-256 digests. Source text is never automatically read by the server.

Verbatim extraction keeps observable evidence without inventing conclusions. Prefixes recognize explicit categories. Ordinary output defaults to FACT with 0.72 confidence and a null verification timestamp. Manual memories are explicitly verified by the user. Optional inference requires exact quote references, remains unverified and caps confidence at 0.8.

## Retrieval

A materialized nearest-neighbor query applies repository, active model, revision, category and validity filters before a bounded cosine-distance sort. The score stage combines the nearest candidates with matching lexical and Git evidence. Hybrid scoring sums reciprocal ranks with a denominator offset of ten and modest confidence, importance, feedback and recency adjustments. Git mode adds branch and file relevance. Duplicate normalized descriptions are removed, and the result budget is applied after ranking.

The offline embedding uses 384 dimensions, a small explicit concept vocabulary and hashed lexical features. It needs no model process. It has collisions and limited semantic coverage. It is suitable for testing this workflow and should be replaced by a measured model for broader workloads.

A current read excludes stale and superseded rows. An explicit commit queries memories recorded at that revision, including currently stale rows. A Git manifest comparison marks changed evidence stale and snapshots the prior memory. It does not infer that a new implementation supports an old claim.

## Entity relationships

```mermaid
erDiagram
 projects ||--|| repositories : owns
 repositories ||--o{ sessions : contains
 sessions ||--o{ events : emits
 repositories ||--o{ memories : scopes
 memories ||--|| memory_embeddings : indexes
 memories ||--o{ memory_sources : cites
 events ||--o{ memory_sources : supports
 memories ||--o{ memory_versions : preserves
 memories ||--o{ memory_feedback : receives
 memories ||--o{ error_fingerprints : identifies
 memories ||--o{ memory_relationships : relates
 repositories ||--o{ retrieval_history : measures
 repositories ||--o{ token_usage : accounts
 repositories ||--o{ sync_jobs : checks
```

B-tree indexes support repository and status filters and error recurrence. A generated full-text index supports lexical search. pgvector stores vectors with an HNSW index. The nearest-neighbor query orders directly by the cosine distance operator and limits the result to 300 rows. PostgreSQL can select the semantic HNSW index for that query.

## References and integration decisions

The Codex adapter follows [official Codex hooks](https://learn.chatgpt.com/docs/hooks). It installs project-local .codex/hooks.json command hooks and reads documented session, tool input and tool response fields. The Claude adapter follows [official Claude Code hooks](https://code.claude.com/docs/en/hooks) through .claude/settings.local.json. Both return SessionStart additionalContext and exit successfully if memory is unavailable. Failure details are captured only where the agent exposes them.

The original design was informed by the public architectural descriptions of [Claude-Mem](https://github.com/thedotmack/claude-mem) and [MemSearch](https://github.com/zilliztech/memsearch). Their use of lifecycle capture and staged retrieval informed the boundary choices. Mnemosyne uses its own Java transactions, normalized evidence schema and ranking code. No implementation source was copied.



## Additional verified boundaries

Embeddings supports local Ollama models with 384 dimensions. Each repository names its active model, and vectors are versioned by memory and model. Reindex commits all replacement vectors and switches the active model together. New memories use the selected model. A separate one-connection usage ledger survives rollback without consuming the main connection pool.

Processing owns durable extraction jobs, bounded retry, claim validation and attempt fencing. Invalid output fails without repeating the same deterministic inference. Automatic extraction is optional. Provider usage is persisted before validation, and unavailable monetary rates remain unknown.

Evidence recognizes explicit subject.property assignments and detects different values in the same branch. Claims require review when contradictory. A directly observed supported replacement can supersede an unsupported older assignment. General natural-language contradiction detection remains unverified.

Git sync can compare exact file-bound quotes after changes. Supported claims remain active with their verification timestamp cleared. Unsupported claims remain stale. Clean commit checks store immutable source manifests and memory snapshots. Historical retrieval ranks snapshot content with its offline concept index. Privacy deletion also removes historical copies. Source trees are reconstructed from existing local Git objects for manifest generation, and sensitive paths stay excluded.

The dashboard renders native sortable tables and an accessible SVG relationship view backed by authenticated API data. Its edit flow records a verified revision only after explicit user submission.

## Embedded storage and Run 2 entry points

Node 24 opens one mode-0600 SQLite database per repository under the private project directory. Each operation joins the supplied project ID, repository ID and bearer-token digest before reading project data. The CLI projects and redacts before enqueue. The engine validates scope, paths, exclusion rules, hashes and quotes and redacts again before committing. The queue is common to both engines. Local delivery computes symbol hashes outside the hook.

| Module | Exports and responsibilities |
|---|---|
| `cli/core.ts` | `config(root)`, `api(config,path,body?,method?)`, `enqueue` and `flush` select storage and transport |
| `cli/engine/store.ts` | `initialize(config,name)`, `embeddedApi(config,path,body,method)`, `exportEvents(config)` and `migrateToServer(config,target)` |
| `cli/engine/signals.ts` | `extractSignals(root,event)`, `classify`, `fingerprint`, `symbols(path,source)` and `durableFields(category,payload)` |
| `cli/engine/vectors.ts` | `embed(text)` returns a normalized 384-element Float32Array or undefined for lexical fallback |
| `cli/git.ts` | `syncGit(root,config,revision?,includeEvidence?)` records checked file and symbol hashes, and `watchGit` polls for changes |

SQLite FTS5 indexes memory text with insert, update and delete triggers. BM25 and local cosine ranks combine by reciprocal rank. The embedded vector path compares stored vectors in-process. Model files live under the user's `~/.mnemosyne/models` directory. The fixed MiniLM artifact downloads independently of inference inputs. The model runs on CPU. Hosted extraction remains independently opt-in.

| Tables | Stored state |
|---|---|
| projects, repositories, sessions, events | Local token digest and privacy settings, repository ownership, session identity, sanitized idempotent event envelopes |
| memories, memory_fts, memory_embeddings | Typed evidence, structured durability fields, branch, revision, validity, lexical index and per-memory vector |
| memory_sources, memory_versions, memory_feedback | Source path, original SHA-256, exact quote, symbol hash, prior state and votes |
| error_fingerprints, memory_relationships | Normalized recurrence and directed FIX-to-ERROR edges |
| git_snapshots, git_observations | Immutable clean manifests and memory snapshots, latest checked working-tree manifest per branch |
| active_claims, handoff_messages | Expiring sibling path claims and branch-scoped advisory messages |
| retrieval_history, recovery_usage | Retrieval durations, returned counts and disclosure accounting |

The executable SQLite DDL is in `cli/engine/schema.sql`. PostgreSQL migrations V6–V9 introduce recovery, migration receipts, structured durability and the last checked Git manifest. Migration reserves the local writer, uploads sanitized events in order, imports scoped state and replaces the private config after successful completion. A retry uses the same destination and identifiers. Pending hook events stay in the queue. The private pre-migration database remains on disk.

Recovery prioritizes invariants directly from repository state, independently of general search rank or age. Explicit privacy retention and purge still apply. Both engines count the complete rendered brief with cl100k_base BPE. This budget covers injected context, excluding transport JSON and a model's conversation wrapper.

## Run 2 ecosystem boundary

Linked worktrees resolve the primary project using Git's common directory and check the registered worktree backlink. The primary project stores the shared credential and embedded store. File validation runs in the caller's checkout. Events preserve branch, worktree and agent identity. Advisory claims expire automatically from query results, and renewal and release match repository, worktree and owner.

The stdio server in `cli/mcp/index.ts` uses the shared CLI transport and backend routes. `cli/mcp/tools.ts` owns compact projection, exact token accounting, symbol-aware recording and the pre-edit lookup. Dashboard telemetry uses the same coordination rows. Harness settings live in `cli/adapters/`. SQLite schema version 2 and PostgreSQL V10 add claim identity and typed handoff messages.
