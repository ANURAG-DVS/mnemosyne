import test from "node:test";
import assert from "node:assert/strict";
import { project } from "./client.ts";
test("sanitized event becomes an evidence-backed memory exactly once", async () => {
  const p = await project(),
    e = p.event("DECISION: Store sessions in PostgreSQL password=sensitive123");
  const { memory } = await p.call("events", e);
  assert.equal((await p.call("events", e)).inserted, 0);
  const hits = await p.call("search", { q: "database" });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].id, memory);
  assert.equal(hits[0].category, "DECISION");
  assert.ok(!JSON.stringify(hits).includes("sensitive123"));
  const b = await p.call("projects/" + p.project + "/context?budget=500");
  assert.ok(
    b.context.includes(e.id) &&
      b.context.includes("PostgreSQL") &&
      b.tokenUpperBound <= 500,
  );
});

test("lifecycle capture persists without manufacturing a factual memory", async () => {
  const p = await project();
  await p.call("events", p.event("{}", { type: "SessionStart" }));
  assert.equal((await p.call("sessions")).length, 1);
  assert.equal((await p.call("search", { q: "" })).length, 0);
});
