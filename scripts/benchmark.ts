import { project, hash } from "../tests/client.ts";
import { writeFile, mkdir } from "node:fs/promises";
const cases = [
  [
    "auth",
    "DECISION: Login sessions use signed cookies",
    "authentication identity",
    "src/auth.ts",
  ],
  [
    "storage",
    "ARCHITECTURE: PostgreSQL stores durable project records",
    "database persistence",
    "src/store.ts",
  ],
  [
    "retry",
    "FIX: Retry failures with exponential backoff",
    "reconnect retries",
    "src/client.ts",
  ],
  [
    "cache",
    "CONVENTION: Redis caches read results",
    "caching memoization",
    "src/cache.ts",
  ],
  [
    "queue",
    "ARCHITECTURE: Kafka carries background messages",
    "broker messaging",
    "src/queue.ts",
  ],
  [
    "tls",
    "WARNING: TLS encrypts API transport",
    "encryption cipher",
    "src/tls.ts",
  ],
  [
    "quota",
    "API_CONTRACT: Throttle clients above the quota",
    "limit throttling",
    "src/limits.ts",
  ],
  [
    "deploy",
    "TODO: Roll back a failed release",
    "rollback deployment",
    "src/deploy.ts",
  ],
];
const output: any = {
  generated: new Date(),
  dataset: {
    repositories: 3,
    cases: cases.length,
    description:
      "Three synthetic projects with identical tasks, irrelevant active memories, experimental branch alternatives. Each query has one labelled relevant item. No agent task completion experiment.",
  },
  results: [],
};
await mkdir("examples", { recursive: true });
const trials: any[] = [];
for (let r = 0; r < 3; r++) {
  const p = await project("benchmark-" + r),
    ids: string[] = [];
  const dir = "examples/repository-" + r;
  await mkdir(dir + "/src", { recursive: true });
  for (const [name, body, , path] of cases) {
    await writeFile(
      dir + "/" + path,
      "// Synthetic evidence for " + name + "\n",
    );
    const h = hash("v1");
    const { memory } = await p.call(
      "events",
      p.event(body, { session: "session-" + name, files: { [path]: h } }),
    );
    ids.push(memory);
    await p.call(
      "events",
      p.event("FACT: experimental alternative " + name + " under review", {
        branch: "experiment",
        session: "experiment-" + name,
      }),
    );
  }
  await writeFile(dir + "/sessions.json", JSON.stringify(cases, null, 2));
  for (let i = 0; i < cases.length; i++) {
    trials.push({ p, i, id: ids[i], query: cases[i][2] });
    trials.push({
      p,
      i,
      id: ids[i],
      query: cases[i][1].split(": ")[1].split(" ").slice(0, 2).join(" "),
    });
  }
}
for (const mode of ["NONE", "KEYWORD", "VECTOR", "HYBRID", "GIT"]) {
  let recall = 0,
    precision = 0,
    mrr = 0;
  const lat: number[] = [];
  for (const { p, i, id, query } of trials) {
    const start = performance.now();
    const rows = await p.call("search", {
      q: query,
      file: cases[i][3],
      branch: "main",
      mode,
      k: 5,
    });
    lat.push(performance.now() - start);
    const rank = rows.findIndex((x: any) => x.id === id);
    if (rank >= 0) {
      recall++;
      precision += 0.2;
      mrr += 1 / (rank + 1);
    }
  }
  lat.sort((a, b) => a - b);
  output.results.push({
    mode,
    recallAt5: recall / trials.length,
    precisionAt5: precision / trials.length,
    mrr: mrr / trials.length,
    latencyP50Ms: lat[Math.floor(lat.length * 0.5)],
    latencyP95Ms: lat[Math.floor(lat.length * 0.95)],
  });
}
let staleCorrect = 0,
  extractionCorrect = 0,
  tokenBound = 0;
for (const { p, i, id } of trials) {
  const memory = await p.call("memories/" + id);
  if (memory.category === cases[i][1].split(":")[0]) extractionCorrect++;
  // Only first trial per repository performs whole-repository sync.
  if (i === 0 && !(p as any).benchSynced) {
    (p as any).benchSynced = true;
    const files = Object.fromEntries(
      cases.map((x, j) => [x[3], hash(j === 0 ? "v2" : "v1")]),
    );
    const result = await p.call("git/sync", {
      branch: "main",
      commit: "new-revision",
      files,
    });
    if (result.stale === 1) staleCorrect++;
    tokenBound += (
      await p.call("projects/" + p.project + "/context?budget=1000")
    ).tokenUpperBound;
  }
}
output.extraction = {
  method: "explicit category prefix, verbatim evidence",
  accuracy: extractionCorrect / trials.length,
};
output.staleness = {
  method: "one changed source per repository",
  accuracy: staleCorrect / 3,
};
output.context = { averageByteTokenUpperBound: tokenBound / 3 };
output.llm = { calls: 0, costUSD: 0 };
output.taskCompletionAccuracy = null;
output.limits = [
  "Small synthetic corpus with known vocabulary",
  "Concept-hash embeddings are not neural embeddings",
  "Latency includes HTTP on this host",
  "No summarization or inference calls made",
  "Task completion requires a separately executed agent study",
];
await writeFile("BENCHMARK.json", JSON.stringify(output, null, 2));
console.log(JSON.stringify(output.results, null, 2));
