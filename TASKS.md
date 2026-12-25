# Verification ledger

Updated on 18 December 2026. Each completed phase below has executable checks. Production qualification remains open where noted.

## Phase A — queue and privacy controls checked locally

- Atomic synced queue writes, process-owned delivery locks, dead-owner recovery and cross-process capture.
- Bounded delivery retries, exponential backoff, quarantine, explicit reactivation and configurable expiry.
- Canonical source containment, symlink escape checks, client ignore files and server-side exclusion globs for generic REST clients.
- Additional credential and regional-identifier redaction fixtures.
- Recoverable project-token rotation with immediate old-token revocation.
- Tests cover concurrent appends, a killed lock owner, interrupted files, expired entries, REST exclusions and interrupted token rotation.

## Phase B — provider and neural indexing pipeline checked locally

- Durable extraction jobs with optional automatic scheduling.
- Atomic job claims, attempt fencing, bounded transport retry and immediate rejection of invalid deterministic output.
- Provider token counts and configured monetary rates, with explicit unknown costs when information is unavailable.
- Embedding usage accounting survives a rolled-back reindex through a separate one-connection ledger.
- Model-versioned 384-dimensional neural vectors and atomic repository reindexing.
- Real all-minilm tests cover semantic retrieval, new ingestion, concurrent queries, failed reindex rollback and repository isolation.
- The FastAPI bridge passes three Python tests and real local Qwen inference.
- The local four-sample extraction evaluation accepted one claim and rejected three. Category accuracy was 25%. Provider charges were zero. This pipeline is functional, while general extraction quality remains an open acceptance gate.

## Phase C — deterministic Git validation checked locally

- Automatic working-tree polling and queue delivery.
- Source manifests reconstructed from existing local Git objects without altering the working tree.
- Immutable clean-commit memory snapshots and historical retrieval.
- File-hash and exact file-quote evidence checks.
- Contradiction isolation for explicit subject.property assignments in the same branch.
- Superseding an unsupported assignment when a directly observed replacement is supported.
- Historical versions, validation reasons and deletion of stored historical copies.
- Four HTTP/Git tests cover these behaviors. General semantic contradiction detection and reconstruction from missing Git objects remain outside this checked subset.

## Phase D — dashboard and operational controls checked locally

- Sortable tables for projects, sessions, Git checks, usage and retrieval analytics.
- Real relationship graph with keyboard navigation and evidence selection.
- Explicit verified memory editing, deletion, feedback, retention rules, source exclusions and model reindex controls.
- Request authentication, body limits, response headers and rate limits.
- Separate low-memory settings for application, ledger, tests and the database.
- An isolated PostgreSQL backup/restore drill passes and records matching row counts.
- A 180-request synthetic load run at concurrency eight passes duplicate and isolation assertions.
- Browser checks cover table navigation, relationship selection, evidence, memory edits and privacy writes.
- A security self-review is in PRIVACY_REVIEW.md. Independent audit and broader accessibility testing remain open.

## Phase E — agent verification boundaries

- Codex and Claude hook fixtures, installers, executable capture and MCP contracts pass.
- A real Codex CLI run through local Ollama captured lifecycle sessions after reviewing the four generated hook definitions in the supported /hooks UI.
- No hook-trust bypass flag was used.
- The small local model answered the single project-context question incorrectly. This is recorded separately from successful live capture in AGENT_VERIFICATION.trusted.json.
- Authenticated hosted Codex and live Claude sessions have not been exercised.
- Meaningful multi-task coding experiments with representative models remain open. The single local context question is insufficient to claim task-completion accuracy.

## Final verification inventory

- Ten JUnit tests cover redaction, fingerprints, dimensions, Flyway/pgvector, provider validation, durable jobs, usage, automatic scheduling, lease fencing and source retention.
- The default TypeScript suite passes 28 tests covering API behavior, boundaries, queue recovery, processes, adapters, Git, MCP, lifecycle filtering and token rotation. One optional neural test is skipped there and passes separately.
- The neural integration test is opt-in and was run separately against real local all-minilm.
- Three Python bridge tests pass.
- TypeScript checks, Vite production build and headless Chrome checks pass.
- The CI workflow includes Java, Python, API, benchmark, load, browser and recovery commands. Hosted CI passed on GitHub Actions. See [the verified run](https://github.com/ANURAG-DVS/mnemosyne/actions/runs/50135735513).

## Remaining acceptance work

- Representative extraction evaluation and better provider/model selection. The measured local 0.5B model is inadequate for reliable general extraction.
- General natural-language contradiction and entailment evaluation.
- Broader coding-task experiments with real agents, multiple repositories and independent task tests.
- Live Claude and authenticated hosted-agent validation.
- Physical power-loss durability, larger workload and longer failure-injection studies.
- Broader secret/PII corpora, accessibility checks and independent security review.
- Representative deployment incident exercises beyond the isolated restore drill.

The local implementation has passed the phase checks described above. These remaining gates prevent a production-readiness claim.

## Run 1 handoff — 25 December 2026

| Verification                     | Result on this checkout                                                                                                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run build`                  | TypeScript check and production dashboard build passed on Node 24.                                                                                                                    |
| `npm test`                       | 37 passed, one opt-in Ollama integration test skipped. The built React bundle ran in a DOM against the authenticated Spring API.                                                      |
| `mvn verify`                     | 10 passed on Java 21, including Flyway V1–V9 against real PostgreSQL/pgvector Testcontainers.                                                                                         |
| `python -m unittest ai.test_app` | Four bridge tests passed in the project virtual environment.                                                                                                                          |
| Embedded startup                 | With dependencies installed, a one-commit synthetic repository initialized in 0.454 seconds. Initialization plus first lexical search took 0.568 seconds with embeddings disabled.    |
| Local model                      | Quantized MiniLM returned 384 dimensions for synthetic input on CPU.                                                                                                                  |
| PostgreSQL plan                  | With 5,000 synthetic rows, EXPLAIN selected `Index Scan using semantic on memory_embeddings` for the scoped cosine-distance candidate query. The fixture transaction was rolled back. |

The recovery tests reopen the project across CLI processes, check all four BPE limits, and reject wrong project credentials. They cover a retry after simulated migration failure, a real SQLite-to-Spring migration, isolated sibling claims, repeated errors, error-to-fix links, and changed versus unchanged symbol bodies. The DOM smoke test loads all three new dashboard views and invokes the pin control. It does not exercise browser layout.

Run 2 can call `api` from `cli/core.ts` for either backend. The exported engine entry points and table inventory are in ARCHITECTURE.md. The recovery envelope, mutation routes and advisory schemas are in API.md, openapi.json and schemas/durability.json. The CLI capture worker bounds local hook capture at 150 ms and leaves indexing to delivery workers.

The deterministic signal fixture passed 12 labeled examples. Representative engineering-memory recall, compaction survival rates across real agents and end-to-end task accuracy remain open. No new LLM accuracy measurement was made. The previous provider-contract fixture and the historical real-model evaluation are separately identified in EXTRACTION_EVALUATION.json. Cold dependency-install time, bootstrap time on large repositories, multi-tenant HNSW recall and large migration throughput remain unmeasured.

## Run 2 handoff

- `npm run build` passed. `npm test` reported 39 passed and one opt-in Ollama test skipped. `mvn verify` reported 10 passing Java tests with PostgreSQL/pgvector, including the V10 upgrade. The built dashboard ran in the DOM smoke test.
- The six-harness fixture reruns `install --all` and compares generated files byte for byte. The real Git fixture runs `git worktree add`, checks shared SQLite reads and per-branch contradiction isolation, and verifies sibling claim visibility, release, dead-end discovery and deterministic reviewed export.
- The stdio fixture checks eight tools, three resources, index projection, full evidence retrieval, claims and disclosure telemetry using Spring. Embedded CLI and workspace paths are exercised independently.
- All three benchmark scripts ran. At 10,000 memories, index plus one evidence read reduced measured tokens by 73.15% on embedded SQLite and 73.09% on PostgreSQL. See BENCHMARK.md for timings, methodology and dataset limitations.
- `npm pack --dry-run` confirmed the private package contains the CLI worker, schemas and built UI. The README uses a locally linked binary. Public registry publication and a clean-machine installation test remain Run 3 work.
- Follow-up fixtures include live trust prompts in each harness, symbol-specific claim matching beyond file-level locks, Git layouts with a separate common directory or bare primary repository, and representative real-agent compaction tasks. Windsurf user configuration and existing OpenCode JSONC configuration use documented snippet merges. PostgreSQL hybrid latency on shared synthetic data is a Run 3 profiling target.

## Run 3 release verification

| Check                            | Measured result                                                                                                                                                                                                                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run build`                  | Passed TypeScript and Vite production build.                                                                                                                                                                                                |
| `npm test`                       | 43 passed, 0 failed, 1 opt-in neural test skipped. The built dashboard passed the DOM smoke test against the local API.                                                                                                                     |
| `mvn verify`                     | 10 passed, 0 failures, 0 errors, 0 skipped with PostgreSQL/pgvector Testcontainers.                                                                                                                                                         |
| `python -m unittest ai.test_app` | 4 passed, 0 failures in the project virtual environment.                                                                                                                                                                                    |
| Signal corpus                    | 100 synthetic samples, 80/80 correctly classified signals, 20 noise samples, 0 LLM calls. All 20 fix patches applied with Git.                                                                                                              |
| Staleness and redaction          | 56/56 committed Git mutations passed. All 12 synthetic redaction vectors passed.                                                                                                                                                            |
| Packaging                        | `npm pack --dry-run --json` contained 23 entries and 0 forbidden paths. A temporary offline install of the tarball with optional dependencies omitted passed initialization, remembering, recovery and status. The package remains private. |
| Demo                             | `sh scripts/demo.sh` passed in a temporary Git repository, including both MCP calls.                                                                                                                                                        |
| Documentation                    | Prettier checked modified files. `node scripts/audit-docs.mjs` checked 7 documents, 10 relative links and 6 shell snippets with 0 broken paths.                                                                                             |
| Browser                          | `node tests/ui.smoke.ts` skipped. The user selected automated DOM smoke only. No Chrome profile was selected.                                                                                                                               |

All three benchmark scripts completed. Mnemosyne retained each simulated compaction signal in 30/30 turns. Git validity matched 4/4 scenarios. At 10,000 synthetic memories, embedded p50/p95/p99 was 3.958/4.835/5.363 ms and server p50/p95/p99 was 481.026/541.761/599.831 ms. Index plus one evidence read saved 73.27% and 73.11% of tokens respectively. See [BENCHMARK.md](BENCHMARK.md) for methodology.

The synthetic classifier result measures deterministic category recognition. It does not establish general extraction quality or agent task success. Public publication, live browser layout checks, representative agent experiments, authenticated hosted agents, independent security review and production durability/load validation remain open.
