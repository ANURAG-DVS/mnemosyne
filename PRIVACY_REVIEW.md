# Implementation security review

This review covers the local implementation and its tested boundaries. It is a self-review, without independent penetration testing or certification.

| Area | Implemented control | Evidence and remaining limit |
|---|---|---|
| Project isolation | Project-token hash resolves one repository before search and mutation | HTTP isolation and forged-event tests pass |
| Sensitive paths | CLI gitignore rules, canonical containment and symlink checks, server exclusion patterns | Path tests and generic REST exclusion tests pass. The server cannot infer every file mentioned inside arbitrary text |
| Secrets and PII | Redaction before queue writes and again before database storage | Credential, JWT, key, email, phone, SSN and additional regional-identifier fixtures pass. Arbitrary secrets and personal prose can evade heuristics |
| Provider transmission | Explicit endpoint configuration, separate external opt-in, HTTPS outside loopback, no redirects | Provider contract checks reject an unapproved remote endpoint. A loopback service can itself forward data elsewhere |
| Provider responses | Bounded response reads, category and quote validation, confidence cap | Local fixture tests and the real extraction evaluation cover acceptance and rejection. An exact quote does not prove semantic entailment |
| Stored content | Briefings and MCP mark retrieved content untrusted | Context-budget and MCP tests pass. The consuming model must still resist embedded instructions |
| Invalid evidence | Hash changes mark unsupported claims stale, exact quotes can preserve support, conflicting explicit assignments are isolated | Git tests pass. General semantic contradiction detection is not established |
| Deletion | Source and derived memories, vectors, versions and historical copies are purged | Historical deletion tests pass. WAL, filesystem blocks, Git objects and independent backups have separate lifecycles |
| Retention | Evidence expiry removes its derived claims and older metrics and snapshots | JUnit retention fixture passes. Queue retention is managed separately |
| Concurrency | Database idempotency, file locks, atomic writes, job lease fencing | Cross-process capture, killed-owner, concurrent delivery and stale-worker tests pass |
| Recovery | Custom dump restored into an isolated database | Restore drill and row counts are recorded |
| Availability | Local queue, bounded failures, body limits and per-token request limits | API boundaries and measured load checks pass. Workstation outage and physical power-loss behavior need operational testing |
| Credentials | Private config files and recoverable project-token rotation | Interrupted-rotation test and old-token revocation pass. Operator credentials rotate through environment configuration |

Before production acceptance, perform independent threat review, broader secret-corpus testing, accessibility review, workload-specific performance tests and an incident exercise with representative data. Keep the service on loopback until deployment controls are reviewed.

