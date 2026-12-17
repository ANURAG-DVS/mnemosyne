import { project } from "../tests/client.ts";
import { writeFile } from "node:fs/promises";
const p = await project("local-extraction-evaluation");
const samples = [
  [
    "DEPENDENCY",
    "DEPENDENCY: The application uses PostgreSQL for persistent storage.",
  ],
  ["TODO", "TODO: Add a unit test for invalid authentication credentials."],
  ["DECISION", "DECISION: Keep the application in a modular monolith."],
  ["WARNING", "WARNING: Never persist passwords in application logs."],
];
const outcomes: any[] = [];
for (const [category, evidence] of samples) {
  const e = p.event(evidence, { session: "extraction-" + category });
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
    (m: any) => m.evidence === e.id && m.extraction_model,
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
      model: "qwen2.5:0.5b",
      provider: "local Ollama through FastAPI",
      samples: outcomes,
      categoryAccuracy:
        outcomes.filter((x) => x.categoryCorrect).length / outcomes.length,
      usage,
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
