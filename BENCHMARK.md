# Retrieval benchmark

Measured on this workstation against the real loopback API and PostgreSQL. Three synthetic projects contain eight topics each. Literal and paraphrase queries give 48 labelled retrieval trials per mode. Each trial has one relevant memory, and precision uses a denominator of five.

| Mode    | Recall@5 | Precision@5 | MRR   | HTTP p50 ms | HTTP p95 ms |
| ------- | -------- | ----------- | ----- | ----------- | ----------- |
| NONE    | 0.000    | 0.000       | 0.000 | 7.780       | 23.025      |
| KEYWORD | 0.500    | 0.100       | 0.500 | 8.583       | 20.978      |
| VECTOR  | 1.000    | 0.200       | 0.875 | 11.310      | 22.849      |
| HYBRID  | 1.000    | 0.200       | 0.875 | 8.004       | 11.917      |
| GIT     | 1.000    | 0.200       | 1.000 | 9.202       | 20.355      |

These fixtures use the offline concept vocabulary. They establish reproducibility, without establishing general retrieval superiority. NONE measures an empty retrieval response rather than an agent task. Explicit category-prefix and single-file staleness checks scored 1.0 on their narrow fixtures. No inference calls were made by this retrieval benchmark.

Real local neural indexing is verified separately by tests/neural.test.ts. EXTRACTION_EVALUATION.json records real Qwen 0.5B inference through FastAPI. It accepted one of four labelled examples, for 25% category accuracy and zero provider charges. Three outputs failed validation. That experiment does not measure coding task completion.

AGENT_VERIFICATION.trusted.json records live local Codex lifecycle capture after normal hook review. The one project-context answer was incorrect. This establishes capture behavior separately from model answer quality.

## Run 2 reproducible benchmarks

Measured on an Apple MacBook Air (Mac15,12), Apple M3 with 8 CPU cores and 8 GB memory, macOS 27.0 (26A428), Node 24.18.0 and OpenJDK 21.0.13.1. PostgreSQL 16 with pgvector ran through Colima on arm64 (2 vCPUs and 2 GB VM memory). The Spring process had a 320 MB maximum heap and used a loopback HTTP connection.

```sh
npm ci
node benchmarks/compaction-survival.ts
node benchmarks/staleness-precision.ts
node benchmarks/scale-latency.ts
```

To measure both engines, start the server first. Supply the operator token through the environment and use a disposable benchmark database. The server run stores synthetic projects, so repeated runs accumulate data until retention or operator cleanup.

```sh
MNEMOSYNE_BENCH_SERVER=true MNEMOSYNE_URL=http://127.0.0.1:8787 node benchmarks/scale-latency.ts
```

### Compaction survival

The script executes 30 simulated turns. Raw compaction keeps the latest two utterances. Static Markdown supplies one fixed constraint. Mnemosyne requests a real 300-token recovery brief after every turn. A signal counts as retained when its exact text is present in that turn's context.

| Mode                   | Constraint retention | Settled decision stable | Dead end visible |
| ---------------------- | -------------------: | ----------------------: | ---------------: |
| Raw context truncation |                 0/30 |                    0/30 |             1/30 |
| Static Markdown        |                30/30 |                    0/30 |             0/30 |
| Mnemosyne              |                30/30 |                   30/30 |            30/30 |

The static file represents a rule-only setup. A Markdown file that also included the decision and failed approach would retain those entries. The simulation measures availability for avoidance, with actual agent behavior outside this fixture.

### Staleness precision

| Git change                                                    | Expected current evidence | Ungrounded memory | File and symbol grounding |
| ------------------------------------------------------------- | ------------------------- | ----------------- | ------------------------- |
| Edit unrelated function                                       | Active                    | Active            | Active                    |
| Refactor anchored function                                    | Stale                     | Active            | Stale                     |
| Delete source file                                            | Stale                     | Active            | Stale                     |
| Switch to branch with independently recorded unchanged source | Active                    | Active            | Active                    |

The ungrounded baseline keeps a previously matching document eligible after Git changes. The script isolates validity and does not benchmark vector ranking quality.

### Scale and token cost

Each engine ingested 10,000 synthetic memories. After five warmup queries, 60 queries requested eight matches each. The embedded query used FTS5 with embeddings disabled. The server query used hybrid retrieval with its default offline vectors. Latency covers the initial engine request and excludes selected-evidence reads. Token counts use cl100k_base on the same result rows with the same untrusted JSON envelope. The selected-evidence scenario includes the cost of the first full evidence response.

| Engine              |  p50 ms |  p95 ms |   p99 ms | Flat tokens | Index tokens | One evidence response | Index + evidence savings |
| ------------------- | ------: | ------: | -------: | ----------: | -----------: | --------------------: | -----------------------: |
| Embedded SQLite     |   3.467 |   3.821 |    4.174 |     204,130 |       28,728 |                26,072 |                   73.15% |
| PostgreSQL/pgvector | 607.406 | 696.512 | 1050.072 |     222,334 |       28,860 |                30,968 |                   73.09% |

Index-only savings were 85.93% on embedded and 87.02% on the server. Actual savings depend on memory length and the number of evidence reads. PostgreSQL shared the verification VM with earlier synthetic imports. Its measured hybrid latency is a Run 3 investigation target. These figures do not establish comparative production performance.

## Run 3 release sweep

The same synthetic scripts produced 30/30 for each Mnemosyne compaction signal and 4/4 expected Git validity states. The raw compaction baseline scored 0/30, 0/30 and 1/30. The static Markdown baseline scored 30/30, 0/30 and 0/30.

| Engine          |  p50 ms |  p95 ms |  p99 ms | Flat tokens | Index tokens | One evidence response | Index + evidence savings |
| --------------- | ------: | ------: | ------: | ----------: | -----------: | --------------------: | -----------------------: |
| Embedded SQLite |   3.958 |   4.835 |   5.363 |      205133 |        28741 |                 26096 |                   73.27% |
| PostgreSQL      | 481.026 | 541.761 | 599.831 |      222298 |        28843 |                 30944 |                   73.11% |

Each backend used 10,000 synthetic memories and 60 measured queries after five warmups. The server used the offline vector path. Timings reflect the local verification environment and do not measure agent task quality.
