# Mnemosyne

**Persistent memory infrastructure for AI coding agents**

A local-first project by [ANURAG-DVS](https://github.com/ANURAG-DVS).

[![Verification workflow](https://github.com/ANURAG-DVS/mnemosyne/actions/workflows/ci.yml/badge.svg)](https://github.com/ANURAG-DVS/mnemosyne/actions/workflows/ci.yml)

![Mnemosyne developer dashboard with synthetic verification data](dashboard.png)

Local persistent development memory built with Java 21, Spring Boot, PostgreSQL pgvector, a TypeScript CLI and a React dashboard.

The server workflow captures an observable event, sanitizes it, queues it locally, stores evidence in PostgreSQL, creates a verbatim memory, retrieves it within a project boundary and produces a cited briefing. Optional model extraction accepts an explicitly configured OpenAI-compatible endpoint.

## Project highlights

- Capture observable Codex and Claude events through documented hooks and a durable local queue.
- Preserve technical decisions, errors, fixes and conventions with evidence and Git provenance.
- Search with PostgreSQL full-text ranking, pgvector embeddings and repository isolation.
- Rebuild neural indexes atomically and track model usage without blocking the main database pool.
- Validate changed evidence, retain historical snapshots and expose context through REST and MCP.
- Explore real backend data through the developer dashboard, relationship graph and privacy controls.

The checked local build passed 29 TypeScript tests, 10 Java tests and 3 Python tests, plus browser and isolated recovery checks. The measured four-sample local extraction result was 25% category accuracy. See [verification evidence](VERIFICATION.json) and [remaining acceptance work](TASKS.md) for the exact scope.

## Architecture at a glance

```mermaid
flowchart LR
  Agents[Codex and Claude hooks] --> CLI[TypeScript CLI and private queue]
  CLI --> API[Spring Boot modular monolith]
  API --> DB[(PostgreSQL and pgvector)]
  API --> AI[Optional local inference]
  DB --> Retrieval[Scoped hybrid retrieval]
  Retrieval --> Context[Cited context and MCP]
  API --> Dashboard[React developer dashboard]
```

## Explore the project

| Area | Documentation |
|---|---|
| System design and database relationships | [Architecture](ARCHITECTURE.md) |
| Setup and operational recovery | [Operations](OPERATIONS.md) |
| REST contract | [API guide](API.md) |
| Reproducible retrieval results | [Benchmark](BENCHMARK.md) |
| Security boundaries and self-review | [Security](SECURITY.md), [privacy review](PRIVACY_REVIEW.md) |
| Development and phase status | [Contributing](CONTRIBUTING.md), [tasks](TASKS.md), [changelog](CHANGELOG.md) |

![Memory relationships using synthetic verification data](dashboard-relationships.png)

## Start with Node 24

From the Mnemosyne checkout, install dependencies with `npm ci`. Run the CLI from the repository you want to remember.

```sh
cd /path/to/your/repository
node /absolute/path/to/mnemosyne/cli/main.ts init
node /absolute/path/to/mnemosyne/cli/main.ts remember 'INVARIANT: Never rewrite a signed release tag.'
node /absolute/path/to/mnemosyne/cli/main.ts recovery-brief 600
node /absolute/path/to/mnemosyne/cli/main.ts doctor --json
```

With no server configuration, initialization creates a private SQLite database, reads repository direction files and scans Git. For offline use set `MNEMOSYNE_MODEL_DOWNLOAD=false`. Set `MNEMOSYNE_EMBEDDINGS=false` to select lexical retrieval even with a cached model. For the embedded dashboard, run `npm run build` once in the Mnemosyne checkout, then run the CLI's `dashboard` command in your project. Connect with the project token from its private config.

## Run the Spring server on Apple Silicon

Install an ARM Java 21 JDK, Maven 3.9+, Node 24 and Docker or Colima. The development setup runs Java natively and only PostgreSQL in a VM. With Colima, a two CPU, 2 GB VM is sufficient for this small test workload.

```sh
colima start --cpu 2 --memory 2
sh scripts/dev.sh
```

Open [the dashboard](http://127.0.0.1:8787). API documentation is at [Swagger UI](http://127.0.0.1:8787/swagger-ui.html). The API binds to loopback. PostgreSQL binds to port 55439 on loopback. The JVM heap is capped at 320 MB, the pool has five connections and the database container has a 512 MB limit. A local inference model is optional and may exceed the remaining memory budget.

The setup script generates independent database and operator credentials in a permission-restricted .env file. Keep that file outside version control. A project token is generated during initialization and is separate from the operator token.

## Initialize a server-backed repository

Use the absolute CLI path from this checkout. Node 24 executes the TypeScript directly.

```sh
cd /path/to/your/repository
export MNEMOSYNE_TOKEN='operator-token-from-the-server-env'
node /absolute/path/to/mnemosyne/cli/main.ts init my-project
node /absolute/path/to/mnemosyne/cli/main.ts install codex
node /absolute/path/to/mnemosyne/cli/main.ts install claude
node /absolute/path/to/mnemosyne/cli/main.ts remember 'DECISION: PostgreSQL stores session records'
node /absolute/path/to/mnemosyne/cli/main.ts search database
node /absolute/path/to/mnemosyne/cli/main.ts sync
```

The project token in .mnemosyne/config.json connects the dashboard to that repository. The CLI adds .mnemosyne/ to .gitignore. The installer merges project hooks without replacing existing entries, and repeated installation does not duplicate its command. Restart the coding agent after installation. In Codex, open /hooks to review and trust the exact installed definitions. Project trust and hook trust are separate requirements.

Prompt capture defaults to false. To enable it, set capturePrompts to true in the local config and rerun installation. Removing a previously installed prompt hook is a manual settings edit. The adapter still drops prompt events while capturePrompts is false.

Supported commands include init, install, status, search, remember, forget, sync, snapshot, watch, doctor, ingest, flush, retry, queue-clean, rotate-token and mcp. A failed hook exits successfully so agent execution can continue. Files in .mnemosyne/queue are sanitized before writing. Each flush processes at most 50 events with a two second request timeout. After five delivery failures an event is retained with a .failed suffix. The retry command reactivates it. Run flush after an outage to drain more than 50 queued events.

## MCP

Configure your agent's supported stdio MCP settings to execute Node with arguments pointing to cli/main.ts and mcp, with the repository as its working directory. Seven tools are exposed. Memory content is wrapped as untrusted data. Modification and deletion use the authenticated REST API or the explicit CLI forget command.

## Optional inference

The default extractor preserves evidence verbatim and recognizes category prefixes. It makes no inference calls. To request model extraction, configure MNEMOSYNE_AI_URL with the complete chat completions URL and MNEMOSYNE_AI_MODEL, then explicitly POST to /api/v1/events/{event}/extract. The response identifies a durable job, whose state is available from /api/v1/processing/jobs. Set MNEMOSYNE_AUTO_EXTRACT=true to schedule events automatically. Non-loopback endpoints require MNEMOSYNE_EXTERNAL_AI=true. HTTPS is required externally and redirects are disabled. Set MNEMOSYNE_AI_KEY only when needed.

Each returned claim must carry an exact supporting quote. Invalid output rejects the transaction. Exact substring matching establishes provenance, while a person must still assess whether the quote supports the claim. Confidence is capped at 0.8 and automatic claims have no verification timestamp.

The optional Python bridge in ai/app.py forwards to Ollama on loopback. Install ai/requirements.txt in a virtual environment, then run uvicorn app:app --host 127.0.0.1 --port 8789 from ai/. The bridge requires a locally available Ollama model. The bridge was verified with real local Qwen 0.5B inference and three Python unit tests. The four-sample extraction experiment accepted one claim and rejected three. These results do not establish general extraction quality.

## Verification

```sh
npm ci
npm run build
mvn verify
# With the API running and operator token exported
npm test
MNEMOSYNE_TEST_NEURAL=true node --test tests/neural.test.ts
python -m unittest ai.test_app
node scripts/benchmark.ts
# macOS with Google Chrome installed
node tests/ui.smoke.ts
```

To use neural embeddings, run ollama pull all-minilm and POST {"model":"ollama:all-minilm"} to /api/v1/embeddings/reindex, or use the dashboard privacy settings. Reindex is atomic and preserves the current index on failure. Run mnemosyne watch to poll Git changes and deliver queued events. snapshot COMMIT reconstructs a source manifest from existing Git objects without changing the working tree.

Maven runs the real pgvector migrations in Testcontainers. The TypeScript suite exercises API isolation, duplicates, evidence, historical reads, invalidation, deletion, offline recovery, installers and MCP. Browser smoke checks cover tables, relationship navigation, evidence, verified edits and privacy writes. CI reproduces the Java and API suites on Ubuntu. The [hosted verification workflow](https://github.com/ANURAG-DVS/mnemosyne/actions/runs/50135735513) passed on GitHub Actions. A local Codex run captured lifecycle events after normal hook review, while its single context answer was incorrect. See AGENT_VERIFICATION.trusted.json.

See [OPERATIONS.md](OPERATIONS.md), [PRIVACY_REVIEW.md](PRIVACY_REVIEW.md), [TASKS.md](TASKS.md), [BENCHMARK.json](BENCHMARK.json), [ARCHITECTURE.md](ARCHITECTURE.md), [API.md](API.md) and [SECURITY.md](SECURITY.md) for the exact verification boundary and remaining work. This is a tested initial implementation. It has not completed production qualification.
