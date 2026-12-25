# Mnemosyne

**Give coding agents repository memory that survives context resets.** Pin constraints, resume from a handoff, and check decisions against the Git evidence that supported them. Start locally with Node and SQLite. Use Spring Boot and pgvector for a shared service.

```mermaid
flowchart LR
  A[Codex, Claude Code, Cursor and other harnesses] --> M[MCP and lifecycle hooks]
  M --> Q[Redaction and private queue]
  Q --> S{Repository engine}
  S --> L[SQLite FTS5 and local MiniLM]
  S --> P[Spring Boot and PostgreSQL with pgvector]
  L --> R[Recovery brief, search index and selected evidence]
  P --> R
  G[Git file and symbol checks] --> S
  W[Worktree claims and handoffs] --> S
  R --> A
```

## 30-second quickstart

The quickstart assumes Node 24 and Git. Embedded mode uses the built-in SQLite module. Run the one-time setup from a checkout of this project.

```sh
npm ci
npm run build:package
npm link
```

Then, from a repository you want Mnemosyne to remember:

```sh
mnemosyne init
mnemosyne install --all
mnemosyne status
```

The local package supplies the `mnemosyne` binary. The package remains private and is distributed from a checkout or local npm tarball. Its Node engine floor is 20, while Node 24 is recommended for embedded SQLite and the development test suite. Embedded mode is the default without server settings. Set `MNEMOSYNE_MODEL_DOWNLOAD=false` to restrict model loading to cache, or `MNEMOSYNE_EMBEDDINGS=false` to use FTS5 alone. A small synthetic Run 1 fixture initialized and completed its first offline search in 0.568 seconds after dependencies were installed. [Verification ledger](TASKS.md)

For a temporary terminal walkthrough, run `sh scripts/demo.sh` after building the package. It creates and removes a synthetic Git repository.

```sh
mnemosyne remember 'INVARIANT: Keep the signed manifest with the release.'
mnemosyne recovery-brief 600
mnemosyne watch --tui
```

For the embedded dashboard, run `npm run build` in the Mnemosyne checkout and `mnemosyne dashboard` in the project. Connect with that project's token from its private configuration.

## What survives a context reset

| Capability                       | Raw conversation compaction     | Naive vector memory                | Mnemosyne                                                   |
| -------------------------------- | ------------------------------- | ---------------------------------- | ----------------------------------------------------------- |
| Constraint and decision recovery | Depends on the retained summary | Depends on retrieval rank          | Pinned constraints and a separate handoff checkpoint        |
| Symbol and Git invalidation      | Manual recheck                  | Requires a separate evidence layer | Checks file and declaration hashes against Git observations |
| Cross-harness sharing            | Session-local                   | Depends on the integration         | Shared MCP protocol and linked worktree storage             |
| Zero-infrastructure local mode   | Depends on the harness          | Depends on the vector store        | SQLite and FTS5 with optional local MiniLM                  |
| Secret redaction                 | Depends on the harness          | Depends on ingestion               | CLI and storage redaction stages with path exclusions       |
| Progressive disclosure           | Summary only                    | Often returns matched chunks       | Recovery brief, compact index, and selected evidence        |

## Harnesses and Git worktrees

| Harness       | Install behavior                                                                                                                                   |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code   | Project MCP config and local lifecycle hooks, including PreCompact.                                                                                |
| Codex CLI     | Project MCP config and hooks. Review the generated hooks with `/hooks`.                                                                            |
| Cursor        | Project MCP config and a workspace rule.                                                                                                           |
| Windsurf      | Workspace rule and a snippet to merge into the user MCP config.                                                                                    |
| OpenCode      | Project MCP and instructions. For an existing JSONC configuration, merge the generated snippet and add `.opencode/mnemosyne.md` to `instructions`. |
| Gemini CLI    | Project MCP, lifecycle hooks and a starter `GEMINI.md` if absent.                                                                                  |
| Generic or CI | `mnemosyne install generic` creates a wrapper. Pipe observable JSON to `mnemosyne hook generic` or run the wrapper with `sh`.                      |

The MCP tools cover recovery, index search, selected evidence, pre-edit checks, recording, timeline, handoffs and explicit verification or purge. See the [MCP and HTTP contracts](API.md) and [harness configuration references](OPERATIONS.md#harness-configuration).

Linked worktrees in a standard Git checkout share the primary checkout's project config and memory. A claim has a path, owner, worktree and TTL. Reuse the claim ID to renew it, and release it when the work is complete. Claims are advisory. Before editing, check target paths for sibling work and relevant failure history.

Run `mnemosyne sync-docs --managed` to export reviewed invariants and settled decisions to `.mnemosyne/team.jsonl` and refresh managed blocks in AGENTS.md and CLAUDE.md. Review the diff before committing. The private directory is ignored by default. To share the JSONL itself, explicitly stage just `.mnemosyne/team.jsonl` after review.

## Measured results

| Fixture                          | Result                                                                                                                                | Reproduce                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Simulated compaction             | Mnemosyne retained each of the three signals in 30/30 turns. Static Markdown retained the pinned rule in 30/30.                       | `node benchmarks/compaction-survival.ts`                                                |
| Real Git staleness               | File and symbol grounding matched 4/4 expected states. The ungrounded baseline matched 2/4.                                           | `node benchmarks/staleness-precision.ts`                                                |
| 10,000-memory embedded retrieval | 3.958 ms p50, 4.835 ms p95, 5.363 ms p99. Index plus one evidence record used 73.3% fewer tokens than the flat eight-result response. | `node benchmarks/scale-latency.ts`                                                      |
| 10,000-memory server retrieval   | 481.026 ms p50, 541.761 ms p95, 599.831 ms p99. Index plus one evidence record used 73.1% fewer tokens.                               | `MNEMOSYNE_BENCH_SERVER=true node benchmarks/scale-latency.ts` with a configured server |

The compaction exercise is deterministic and uses simulated context truncation. The retrieval data is synthetic. See [hardware, commands and exact outputs](BENCHMARK.md).

## Enterprise and scale server

Run Java 21, Spring Boot and PostgreSQL with pgvector. The development launcher provisions the local database and builds the application.

```sh
sh scripts/dev.sh
```

Use `mnemosyne init --server` with `MNEMOSYNE_TOKEN` from the server operator environment, or migrate an existing embedded project with `mnemosyne migrate --to-server URL`. Project access uses one repository-scoped bearer token. Hosted extraction requires an explicit provider and `MNEMOSYNE_EXTERNAL_AI=true`.

Read [Security](SECURITY.md), [Privacy Review](PRIVACY_REVIEW.md), [Operations](OPERATIONS.md), [Architecture](ARCHITECTURE.md), and [Verification and open gates](TASKS.md).
