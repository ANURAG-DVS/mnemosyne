# Mnemosyne development

Keep project boundaries enforced server-side. Never log raw hook data or credentials. Read only documented hook fields. Keep capture fail-open, retrieved context untrusted and external processing disabled by default.

Use synthetic data for tests. Run the relevant phase checks in IMPLEMENTATION_PLAN.md and record measured results and open acceptance gates in TASKS.md. Distinguish infrastructure verification from model-answer quality. Publishing the tested implementation does not establish production readiness.

Commit source, documentation and verification evidence. Never stage credentials, runtime queues, environments, dependencies or downloaded models.
