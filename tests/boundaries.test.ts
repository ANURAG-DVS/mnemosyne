import test from "node:test";
import assert from "node:assert/strict";
import { project } from "./client.ts";
test("API requires authorization and rejects oversized and malformed requests", async () => {
  const p = await project(),
    url = process.env.MNEMOSYNE_URL || "http://127.0.0.1:8787";
  let response = await fetch(url + "/api/v1/projects");
  assert.equal(response.status, 401);
  response = await fetch(url + "/api/v1/events", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + p.key,
      "Content-Type": "application/json",
    },
    body: "x".repeat(1048577),
  });
  assert.equal(response.status, 413);
  response = await fetch(url + "/api/v1/events", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + p.key,
      "Content-Type": "application/json",
    },
    body: "{",
  });
  assert.equal(response.status, 400);
  assert.ok(!(await response.text().then((s) => s.includes("Exception"))));
  response = await fetch(url);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});
test("concurrent duplicate ingestion preserves one evidence-backed memory", async () => {
  const p = await project(),
    event = p.event("DECISION: test concurrent delivery");
  const deliveries = await Promise.all(
    Array.from({ length: 20 }, () => p.call("events", event)),
  );
  assert.equal(
    deliveries.reduce((n, x) => n + x.inserted, 0),
    1,
  );
  assert.equal((await p.call("search", { q: "concurrent" })).length, 1);
});

test("project token rotation revokes the old credential", async () => {
  const { randomBytes } = await import("node:crypto");
  const { hash } = await import("./client.ts");
  const p = await project(),
    next = randomBytes(32).toString("hex");
  await p.call("privacy/token", { tokenHash: hash(next) });
  await assert.rejects(p.call("projects"), /403/);
  assert.equal(
    (await p.call("projects", undefined, "GET", next))[0].id,
    p.project,
  );
});
