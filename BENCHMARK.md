# Retrieval benchmark

Measured on this workstation against the real loopback API and PostgreSQL. Three synthetic projects contain eight topics each. Literal and paraphrase queries give 48 labelled retrieval trials per mode. Each trial has one relevant memory, and precision uses a denominator of five.

| Mode | Recall@5 | Precision@5 | MRR | HTTP p50 ms | HTTP p95 ms |
|---|---|---|---|---|---|
| NONE | 0.000 | 0.000 | 0.000 | 7.780 | 23.025 |
| KEYWORD | 0.500 | 0.100 | 0.500 | 8.583 | 20.978 |
| VECTOR | 1.000 | 0.200 | 0.875 | 11.310 | 22.849 |
| HYBRID | 1.000 | 0.200 | 0.875 | 8.004 | 11.917 |
| GIT | 1.000 | 0.200 | 1.000 | 9.202 | 20.355 |

These fixtures use the offline concept vocabulary. They establish reproducibility, without establishing general retrieval superiority. NONE measures an empty retrieval response rather than an agent task. Explicit category-prefix and single-file staleness checks scored 1.0 on their narrow fixtures. No inference calls were made by this retrieval benchmark.

Real local neural indexing is verified separately by tests/neural.test.ts. EXTRACTION_EVALUATION.json records real Qwen 0.5B inference through FastAPI. It accepted one of four labelled examples, for 25% category accuracy and zero provider charges. Three outputs failed validation. That experiment does not measure coding task completion.

AGENT_VERIFICATION.trusted.json records live local Codex lifecycle capture after normal hook review. The one project-context answer was incorrect. This establishes capture behavior separately from model answer quality.
