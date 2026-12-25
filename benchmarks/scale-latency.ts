import { performance } from "node:perf_hooks";
import { api } from "../cli/core.ts";
import { compactIndex, envelope, tokens } from "../cli/mcp/tools.ts";
import { fixture } from "./fixture.ts";

for (const backend of process.env.MNEMOSYNE_BENCH_SERVER === "true"
  ? (["embedded", "server"] as const)
  : (["embedded"] as const)) {
  const f = await fixture(backend);
  try {
    const count = 10000,
      event = f.event("");
    const size = backend === "server" ? 25 : 40;
    for (let i = 0; i < count; i += size) {
      const batch = Array.from({ length: size }, (_, j) => ({
        ...event,
        id: crypto.randomUUID(),
        payload:
          `FACT: shard${(i + j) % 100} observation ${i + j}. ` +
          "Fixture artifact includes a repository build report, a deployment log, an application trace and file revision metadata. ".repeat(
            10,
          ),
      }));
      const result = await api(f.c, "events/batch", batch);
      if (result.some((r: any) => r.inserted !== 1))
        throw Error("Incomplete fixture");
      if (i % 1000 === 0)
        process.stderr.write(backend + " seeded " + (i + size) + "\n");
    }
    const times: number[] = [];
    let flat = 0,
      index = 0,
      selected = 0;
    for (let i = 0; i < 65; i++) {
      const start = performance.now();
      const rows = await api(f.c, "search", {
        q: "shard" + i,
        k: 8,
        mode: backend === "server" ? "HYBRID" : "KEYWORD",
        budget: 32000,
      });
      const elapsed = performance.now() - start;
      if (rows.length !== 8) throw Error("Incomplete search result");
      if (i < 5) continue;
      times.push(elapsed);
      flat += tokens(envelope(rows));
      index += tokens(envelope(compactIndex(rows)));
      selected += tokens(envelope([await api(f.c, "memories/" + rows[0].id)]));
    }
    times.sort((a, b) => a - b);
    const percentile = (p: number) =>
      Number(times[Math.ceil(p * times.length) - 1].toFixed(3));
    console.log(
      JSON.stringify({
        backend,
        count,
        queries: times.length,
        p50: percentile(0.5),
        p95: percentile(0.95),
        p99: percentile(0.99),
        flat,
        index,
        selected,
        indexSavings: 1 - index / flat,
        oneEvidenceSavings: 1 - (index + selected) / flat,
      }),
    );
  } finally {
    await f.close();
  }
}
