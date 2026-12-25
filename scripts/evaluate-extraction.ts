import { project } from "../tests/client.ts";
import { writeFile } from "node:fs/promises";
if(!process.env.MNEMOSYNE_AI_MODEL||/mock|fixture/i.test(process.env.MNEMOSYNE_AI_MODEL))throw Error("Supply a real model for LLM evaluation");
const p = await project("local-extraction-evaluation");
const samples = [
  ["DEPENDENCY", "DEPENDENCY: The application uses PostgreSQL for persistent storage."],
  ["TODO", "TODO: Add a unit test for invalid authentication credentials."],
  ["DECISION", "DECISION: Keep the application in a modular monolith."],
  ["WARNING", "WARNING: Never persist passwords in application logs."],
  ["ARCHITECTURE", "ARCHITECTURE: The service is a modular monolith with a single Spring Boot process."],
  ["API_CONTRACT", "API_CONTRACT: The search endpoint accepts a JSON body with q, branch and k fields."],
  ["ERROR", "ERROR: The extraction job failed when the model returned malformed JSON."],
  ["FIX", "FIX: Added a fallback parser so invalid JSON no longer drops the memory."],
  ["CONVENTION", "CONVENTION: Use UUID primary keys for all persisted records."],
  ["FACT", "FACT: The dashboard runs on loopback port 8787 by default."],
  ["PREFERENCE", "PREFERENCE: The team prefers local inference over external API calls."],
  ["REJECTED_APPROACH", "REJECTED_APPROACH: Storing secrets in git was rejected for security reasons."],
  ["DEPENDENCY", "DEPENDENCY: The vector index uses pgvector inside PostgreSQL."],
  ["TODO", "TODO: Add integration tests for snapshot recovery."],
  ["DECISION", "DECISION: Use PostgreSQL full-text search together with vector similarity for retrieval."],
  ["WARNING", "WARNING: Do not expose the operator token in client-side code."],
  ["FACT", "FACT: The CLI queues events locally before flushing them to the API."],
  ["CONVENTION", "CONVENTION: Commit messages should be short and descriptive."],
  ["API_CONTRACT", "API_CONTRACT: POST /api/v1/events returns inserted and memory identifiers."],
  ["FIX", "FIX: Increased the HTTP timeout to prevent slow local model requests from failing."],
];
const outcomes: any[] = [];
for (const [category, evidence] of samples) {
  const e = p.event(evidence, { session: "extraction-" + category, agent: "eval", type: "PostToolUse" });
  await p.call("events", e);
  const { job } = await p.call("events/" + e.id + "/extract", {});
  let state = "PENDING";
  const started = performance.now();
  for (let n = 0; n < 120; n++) {
    const rows = await p.call("processing/jobs"),
      j = rows.find((x: any) => Number(x.id) === job);
    state = j?.state;
    if (state === "DONE" || state === "FAILED") break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  const memories = await p.call("search", { q: "", k: 100, budget: 32000 });
  const extracted = memories.filter(
    (m: any) => m.evidence === e.id && m.extraction_model && m.extraction_model !== "deterministic-verbatim",
  );
  outcomes.push({
    category,
    evidence,
    state,
    elapsedMs: performance.now() - started,
    validClaims: extracted.length,
    categoryCorrect: extracted.some((m: any) => m.category === category),
  });
}
const usage = (await p.call("analytics")).usage;
await writeFile(
  "EXTRACTION_EVALUATION.json",
  JSON.stringify(
    {
      llm: {model: process.env.MNEMOSYNE_AI_MODEL,
      provider: "local Ollama through FastAPI",
      samples: outcomes,
      categoryAccuracy:
        outcomes.filter((x) => x.categoryCorrect).length / outcomes.length,
      usage},
      deterministic: {measured:false},
      limits: [
        "Four explicit synthetic statements",
        "Measures validated extraction, not coding task completion",
        "Local inference cost excludes power and hardware",
      ],
    },
    null,
    2,
  ),
);
console.log(outcomes);
