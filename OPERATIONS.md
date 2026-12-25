# Local operations

Run the API natively with Java 21 and cap its heap at 320 MB. PostgreSQL runs in the Compose container with a 512 MB memory limit. The application pool has five connections and the durable embedding-usage ledger has one separate connection. Java tests cap their heap at 256 MB. The Node suite limits file-level concurrency to two.

## Capture and outages

Hook capture writes sanitized events to permission-restricted files. Writes sync their contents before atomic rename and sync the directory afterward. A process-owned delivery lock prevents overlapping consumers. Dead owners are detected on recovery. Pending entries back off exponentially, with five delivery attempts before quarantine. Invalid JSON is quarantined. Explicit flush bypasses a pending backoff. retry reactivates failed entries and resets their attempt state.

The default queue holds at most 1000 pending and failed entries. Pending entries expire after 30 days, failed entries after seven days and interrupted temporary writes after one hour. Set queueRetentionDays and failedRetentionDays in the project config to change these periods. queue-clean performs explicit maintenance. watch drains the queue while polling Git changes every five seconds.

A full queue causes capture to fail open. Agent execution continues, and the event may be lost. File and directory sync provide the platform's durability guarantees, which still depend on the filesystem and hardware. The crash tests cover killed lock owners and interrupted temporary files, without simulating physical power loss.

## Jobs and models

Inference is disabled unless an endpoint and model are configured. Explicit extraction enqueues a durable job. MNEMOSYNE_AUTO_EXTRACT=true also schedules observable events in batches of ten. The worker claims one job every five seconds. Leases expire after two minutes and carry an attempt fence so a reclaimed worker cannot commit duplicate claims. Invalid model output fails immediately. Transport failures retry with bounded backoff up to five attempts.

Provider usage is recorded before validating claims. Embedding accounting uses its own connection so usage can survive a rolled-back reindex. Configure MNEMOSYNE_INPUT_USD_PER_MILLION and MNEMOSYNE_OUTPUT_USD_PER_MILLION to record extraction cost from provider token counts. Costs without a configured remote rate remain unknown. Local inference records zero provider charges, excluding power and hardware. Provider errors may leave token counts and costs unknown.

Neural indexing uses Ollama's documented embed API and requires exactly 384 finite dimensions. The tested model is all-minilm. Reindex holds the repository write lock and switches models only after every vector succeeds. A failed reindex preserves the current model. Keep reindex operations small on an 8 GB machine. Other repositories continue to work, and agent hooks retain events if a repository write waits too long.

## Backups and recovery

Set MNEMOSYNE_BACKUP_FILE to an absolute private destination and run scripts/backup.sh. The custom PostgreSQL dump includes evidence, vectors and history. It contains confidential project data. Use disk encryption and a retention policy for backups.

Set MNEMOSYNE_RECOVERY_DIR to a private workspace directory and run scripts/recovery-drill.sh. The drill restores a dump into a uniquely named database in the existing container, compares core row counts, and drops only that temporary database. RECOVERY_VERIFICATION.json records the result. Quiesce writers during a drill so its row-count comparison remains meaningful. The source database is never replaced.

For a real restore, stop application writers, create a new empty database and restore with pg_restore --exit-on-error. Validate it before changing the API connection URL. Restoring into the current database is an explicitly destructive operator action and is outside the automated drill.

## Credentials and HTTP boundaries

rotate-token writes a pending private credential before changing the server hash. Retrying the command recovers a rotation interrupted after the server commit. The old credential is revoked immediately.

API bodies are limited to 1 MiB, with stricter per-event and batch limits. Each bearer identity is limited to 600 requests per minute, and idle tracking entries expire. Security headers restrict browser resources to the same origin. These are local safeguards, without an Internet-facing identity or tenant-management system.

The API and database remain bound to loopback. Configure transport security and an authenticated reverse proxy before exposing them remotely. No automatic external publication or hosted deployment is performed.

## Known verification limits

The local Qwen 0.5B extraction experiment accepted one of four labelled examples. Treat that small model as an optional experiment. The default evidence-preserving path makes no inference requests.

Codex requires review of exact hook definitions through /hooks. The live local Codex question completed after disabling reasoning for Qwen. After normal review of the generated definitions in /hooks, live capture was observed, while the context answer remained incorrect. The hook contracts and executable adapter are tested independently. Authenticated hosted-agent sessions and meaningful coding-task studies remain open.

The [GitHub Actions verification run](https://github.com/ANURAG-DVS/mnemosyne/actions/runs/50135735513) passed build, Java, Python, API, browser, benchmark, load and recovery checks. A security self-review is provided, without independent audit or production qualification.

## Harness configuration

`mnemosyne install --all` writes project-level settings and rules. Installer entries point at the current Node binary and CLI checkout. Review the generated files before sharing them. Existing entries with the Mnemosyne name are preserved. An existing JSONC config requires a manual merge of the generated OpenCode snippet. Windsurf uses its user-scoped MCP configuration, so the installer emits a workspace snippet for manual merge instead of editing the user's home directory. Launch project MCP servers with the intended checkout as their working directory.

- Codex reads project MCP entries from `.codex/config.toml`. Use `/hooks` to review the exact hook commands. [Codex MCP](https://learn.chatgpt.com/docs/extend/mcp)
- Claude uses `.mcp.json` for project MCP and ingests PreCompact stdout while preparing its compaction summary. [Claude hooks](https://code.claude.com/docs/en/hooks), [Claude MCP](https://code.claude.com/docs/en/mcp)
- Cursor uses `.cursor/mcp.json` and workspace rules under `.cursor/rules`. [Cursor MCP](https://cursor.com/guides/coding-agent-mcp), [Cursor rules](https://cursor.com/docs/context/rules)
- In Windsurf, use the MCP settings page to merge `.windsurf/mnemosyne-mcp.json`. The workspace rule is under `.windsurf/rules`. [Windsurf MCP](https://docs.windsurf.com/windsurf/cascade/mcp)
- OpenCode reads the project's MCP block and instruction paths. Use its configuration schema when merging into JSONC. [OpenCode configuration](https://opencode.ai/docs/config/)
- Gemini reads project MCP and hooks from `.gemini/settings.json`. PreCompress captures a lifecycle signal. SessionStart can return context. [Gemini hooks](https://geminicli.com/docs/hooks/reference/), [Gemini MCP](https://geminicli.com/docs/tools/mcp-server/)
