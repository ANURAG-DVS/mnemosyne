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
