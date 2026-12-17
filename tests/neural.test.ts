import test from "node:test";
import assert from "node:assert/strict";
import { project } from "./client.ts";
test(
  "real local neural reindex, ingestion and scoped retrieval",
  { skip: process.env.MNEMOSYNE_TEST_NEURAL !== "true", timeout: 30000 },
  async () => {
    const p = await project("neural-contract"),
      b = await project("neural-isolation");
    const { memory } = await p.call(
      "events",
      p.event("DECISION: Cars use a transmission to change engine torque"),
    );
    await p.call("events", p.event("CONVENTION: bake sourdough bread slowly"));
    const result = await p.call("embeddings/reindex", {
      model: "ollama:all-minilm",
    });
    assert.equal(result.indexed, 2);
    await assert.rejects(
      p.call("embeddings/reindex", { model: "ollama:not-present" }),
      /400/,
    );
    const hits = await p.call("search", {
      q: "automobile gearbox",
      mode: "VECTOR",
      k: 1,
    });
    await Promise.all(
      Array.from({ length: 8 }, () =>
        p.call("search", { q: "automobile gearbox", mode: "VECTOR", k: 1 }),
      ),
    );
    assert.ok(
      (await p.call("analytics")).usage.some(
        (x: any) => x.purpose === "embedding" && Number(x.tokens) > 0,
      ),
    );
    assert.equal(hits[0].id, memory);
    assert.equal(hits[0].model, "ollama:all-minilm");
    assert.equal(
      (await b.call("search", { q: "automobile", mode: "VECTOR" })).length,
      0,
    );
    await p.call("events", p.event("TODO: replace worn vehicle clutch"));
    assert.equal(
      (await p.call("search", { q: "clutch", mode: "VECTOR" })).length,
      3,
    );
    await p.call("embeddings/reindex", { model: "concept-hash-v1" });
    assert.equal(
      (await p.call("search", { q: "clutch" }))[0].model,
      "concept-hash-v1",
    );
  },
);
