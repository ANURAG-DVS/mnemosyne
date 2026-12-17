import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { project } from "../tests/client.ts";
const p = await project("synthetic-load"),
  other = await project("load-isolation");
const events = Array.from({ length: 120 }, (_, i) =>
  p.event("FACT: Synthetic load item " + i),
);
const latencies: number[] = [];
async function pool<T>(items: T[], f: (value: T) => Promise<void>) {
  let index = 0;
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (index < items.length) {
        const value = items[index++];
        const t = performance.now();
        await f(value);
        latencies.push(performance.now() - t);
      }
    }),
  );
}
await pool(events, async (e) => {
  await p.call("events", e);
});
await pool(events.slice(0, 20), async (e) =>
  assert.equal((await p.call("events", e)).inserted, 0),
);
await pool(Array.from({ length: 40 }), async () => {
  assert.ok((await p.call("search", { q: "Synthetic load", k: 5 })).length);
});
assert.equal((await other.call("search", { q: "Synthetic load" })).length, 0);
latencies.sort((a, b) => a - b);
await writeFile(
  "LOAD_VERIFICATION.json",
  JSON.stringify(
    {
      requests: latencies.length,
      concurrency: 8,
      p50Ms: latencies[Math.floor(latencies.length * 0.5)],
      p95Ms: latencies[Math.floor(latencies.length * 0.95)],
      duplicatesRejected: 20,
      crossProjectIsolation: true,
      limits: [
        "Small synthetic workstation test",
        "No production throughput or durability guarantee",
      ],
    },
    null,
    2,
  ),
);
console.log("Synthetic load and isolation verified");
