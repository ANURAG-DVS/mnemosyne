# Security and privacy

Mnemosyne is designed for a trusted local workstation. Keep its API and database on loopback. Project bearer tokens enforce repository scope for retrieval, read, write, mutation, feedback and analytics. Operator credentials cannot search arbitrary repositories. Project tokens rotate through /api/v1/privacy/token or the recoverable CLI rotate-token command. Operator tokens rotate through environment configuration.

Redaction runs in the CLI before queue persistence and again in the API before database storage. It covers common credential assignments, authorization headers, known token prefixes, JWTs, private keys, database URI passwords, email addresses, US social security numbers, common phone formats and usernames in home paths. These rules are heuristic. They cannot guarantee detection of every secret, jurisdiction-specific identifier or arbitrary personal text. Review allowlists and avoid capturing regulated data.

Default file exclusions cover environment files, private keys, credentials, .git, the local queue and dependency directories. .mnemosyneignore uses gitignore syntax. File paths outside the repository and symbolic links are excluded by the CLI. Shell command strings can mention sensitive paths without structured file metadata. Redaction still applies, but arbitrary shell commands are not parsed to infer every referenced path.

Raw hook input is never logged. Transcript paths, hidden reasoning and system prompts are not opened. Prompt capture requires a local config change. Hook integration records only documented observable fields. Session events and tool output are references, and model-generated assertions retain a null verification timestamp.

External model transmission requires an explicitly configured endpoint and MNEMOSYNE_EXTERNAL_AI=true. Local endpoints can be configured without external consent. Do not configure a loopback service that itself forwards to a remote provider without reviewing its data handling. A local process with access to the project config or environment can read credentials.

Briefings label all retrieved records as untrusted. JSON quoting reduces structural ambiguity, but prompt injection remains a model-level risk. Agent permissions and human verification remain necessary.

Deleting one memory also deletes its source event and sibling derived memories. Foreign-key cascades remove embeddings, versions, feedback, links and fingerprints. Retrieval logs contain counts and timings, without query bodies. PostgreSQL WAL, old disk blocks and independent backups can retain deleted bytes until their normal lifecycle completes. Logical deletion is not a disk erasure guarantee.

Hourly retention removes expired memories, their derived claims, events, snapshots, usage, sync jobs and retrieval aggregates. Queue maintenance expires pending entries after 30 days, failed entries after seven days and temporary writes after one hour by default. Failed entries remain available for explicit retry until expiry. Database encryption at rest relies on the workstation's disk protection.

Before shared or remotely exposed deployment, review transport security, scoped roles, the implemented request limits, abuse controls and a representative backup and load-testing policy. No production security audit has been performed.


Server-side ignoredPaths rules also apply to generic REST file metadata. They use repository-relative Ant-style globs. The full implementation review is in PRIVACY_REVIEW.md.
