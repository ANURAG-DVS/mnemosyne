# Development and verification

Use Java 21, Maven 3.9 or newer, Node 24 and PostgreSQL with pgvector. The local setup and required environment variables are documented in README.md and .env.example.

## Build

Run npm ci, npm run build and mvn verify from the repository root. The dashboard build writes generated assets into Spring Boot's static resource directory. Generated assets are excluded from Git and rebuilt by CI.

The Java suite uses disposable PostgreSQL containers. Export the server credentials and start the API before running npm test. The optional neural test requires local Ollama with all-minilm and is enabled with MNEMOSYNE_TEST_NEURAL=true. Python bridge checks run with python -m unittest ai.test_app after installing ai/requirements.lock.

## Record evidence

Keep TASKS.md accurate about completed checks and open acceptance gates. VERIFICATION.json records the latest local check inventory. BENCHMARK.json, EXTRACTION_EVALUATION.json, LOAD_VERIFICATION.json and RECOVERY_VERIFICATION.json contain measured results.

Run the relevant checks after behavioral changes. Distinguish a functioning provider or adapter from the quality of a model's answers. Preserve failed experiment results when they explain an important limitation.

## Source control

Commit source code, migrations, test fixtures, Markdown documentation, configuration examples and verification reports. Exclude credentials, .env files, local project tokens, queues, Python environments, downloaded models, dependencies, compiled assets and build directories.

Review staged changes for confidential project data before committing. The project's security and privacy boundaries are documented in SECURITY.md and PRIVACY_REVIEW.md.
