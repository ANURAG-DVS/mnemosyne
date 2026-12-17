# Implementation phases and acceptance criteria

## Initial vertical slice

Accept when a synthetic event passes redaction, PostgreSQL persistence, memory creation, duplicate handling, scoped retrieval and a cited budgeted brief.

Verified through HTTP. Lifecycle-only events are retained as events without manufacturing factual memories.

## Queue and privacy hardening

Accept atomic writes, bounded retries and expiry, process recovery, source containment and REST ignore enforcement. Verify interrupted rotation and concurrent duplicate delivery.

Verified with process, filesystem and API tests. Coverage is limited to the documented secret formats.

## Providers and neural indexing

Accept persistent inference jobs, schema/evidence rejection, durable usage accounting, model isolation and atomic reindex. Verify automatic scheduling and stale-worker fencing.

Verified with PostgreSQL fixtures, real all-minilm and the Python/Ollama bridge. The measured Qwen extraction quality was 25% on four labelled samples, so representative extraction quality remains open.

## Git evidence and historical context

Accept automatic change detection, hash/quote validation, deterministic explicit-assertion contradictions, clean snapshots, historical reads and privacy deletion.

Verified with temporary Git repositories and API tests. General semantic contradictions and recovery without Git objects remain open.

## Dashboard and operations

Accept real data tables and relationships, explicit mutation controls, boundary checks, a measured load run and an isolated restore drill.

Verified locally. The load test has 180 requests at concurrency eight. Independent audit and broader workload testing remain open.

## Live agents and evaluation

Accept live observable capture separately from model task correctness. Require independent coding-task tests for a representative task-completion claim.

Local Codex capture was observed after normal hook review. Its one context answer was incorrect. Hosted/Claude runs and meaningful coding-task studies remain open. No paid provider was used during these checks.

