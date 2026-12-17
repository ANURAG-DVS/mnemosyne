# Architecture

Mnemosyne uses a single Spring Boot application. PostgreSQL provides evidence storage, text search, vectors and referential cleanup. The CLI runs separately inside the agent lifecycle and uses disk to absorb short service outages.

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

A materialized CTE first selects authorized repository rows and requested validity. Keyword and cosine ranks are calculated over this scope. Hybrid scoring sums reciprocal ranks with a denominator offset of ten and modest confidence, importance, feedback and recency adjustments. Git mode adds branch and file relevance. Duplicate normalized descriptions are removed, and the result budget is applied after ranking.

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

B-tree indexes support repository and status filters and error recurrence. A generated full-text index supports lexical search. pgvector stores vectors with an HNSW index. The current exact scoped ranking computes similarities over scoped rows, so the benchmark does not demonstrate approximate-index speedups.

## References and integration decisions

The Codex adapter follows [official Codex hooks](https://learn.chatgpt.com/docs/hooks). It installs project-local .codex/hooks.json command hooks and reads documented session, tool input and tool response fields. The Claude adapter follows [official Claude Code hooks](https://code.claude.com/docs/en/hooks) through .claude/settings.local.json. Both return SessionStart additionalContext and exit successfully if memory is unavailable. Failure details are captured only where the agent exposes them.

The original design was informed by the public architectural descriptions of [Claude-Mem](https://github.com/thedotmack/claude-mem) and [MemSearch](https://github.com/zilliztech/memsearch). Their use of lifecycle capture and staged retrieval informed the boundary choices. Mnemosyne uses its own Java transactions, normalized evidence schema and ranking code. No implementation source was copied.



## Additional verified boundaries

Embeddings supports local Ollama models with 384 dimensions. Each repository names its active model, and vectors are versioned by memory and model. Reindex commits all replacement vectors and switches the active model together. New memories use the selected model. A separate one-connection usage ledger survives rollback without consuming the main connection pool.

Processing owns durable extraction jobs, bounded retry, claim validation and attempt fencing. Invalid output fails without repeating the same deterministic inference. Automatic extraction is optional. Provider usage is persisted before validation, and unavailable monetary rates remain unknown.

Evidence recognizes explicit subject.property assignments and detects different values in the same branch. Claims require review when contradictory. A directly observed supported replacement can supersede an unsupported older assignment. General natural-language contradiction detection remains unverified.

Git sync can compare exact file-bound quotes after changes. Supported claims remain active with their verification timestamp cleared. Unsupported claims remain stale. Clean commit checks store immutable source manifests and memory snapshots. Historical retrieval ranks snapshot content with its offline concept index. Privacy deletion also removes historical copies. Source trees are reconstructed from existing local Git objects for manifest generation, and sensitive paths stay excluded.

The dashboard renders native sortable tables and an accessible SVG relationship view backed by authenticated API data. Its edit flow records a verified revision only after explicit user submission.
