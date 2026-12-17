import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  readdir,
  writeFile,
  readFile,
  mkdir,
  utimes,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enqueue, flush, retryQueue, maintainQueue } from "../cli/core.ts";
const config = {
  project: "p",
  repo: "r",
  key: "x",
  url: "http://127.0.0.1:1",
  capturePrompts: false,
};
test("concurrent append is atomic and stale delivery lock recovers", async () => {
  const root = await mkdtemp(join(tmpdir(), "mnemo-concurrent-"));
  await Promise.all(
    Array.from({ length: 24 }, (_, i) =>
      enqueue(root, { payload: "test " + i }),
    ),
  );
  const dir = join(root, ".mnemosyne/queue"),
    files = (await readdir(dir)).filter((f) => f.endsWith(".json"));
  assert.equal(files.length, 24);
  for (const f of files)
    assert.ok(JSON.parse(await readFile(join(dir, f), "utf8")).payload);
  await mkdir(join(dir, "delivery.lock"));
  await writeFile(join(dir, "delivery.lock/owner"), "99999999");
  assert.equal(await flush(root, config), 0);
  assert.ok(!(await readdir(dir)).includes("delivery.lock"));
});
test("bounded retries quarantine and explicit retry resets attempts", async () => {
  const root = await mkdtemp(join(tmpdir(), "mnemo-retries-"));
  await enqueue(root, { payload: "test" });
  for (let i = 0; i < 5; i++) await flush(root, config, { force: true });
  const dir = join(root, ".mnemosyne/queue");
  assert.equal(
    (await readdir(dir)).filter((f) => f.endsWith(".failed")).length,
    1,
  );
  assert.equal(await retryQueue(root), 1);
  assert.equal(
    (await readdir(dir)).filter((f) => f.endsWith(".attempt")).length,
    0,
  );
});
test("corrupt entries and interrupted writes never become transmitted JSON", async () => {
  const root = await mkdtemp(join(tmpdir(), "mnemo-corrupt-")),
    dir = join(root, ".mnemosyne/queue");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "broken.json"), "{");
  await writeFile(join(dir, "partial.tmp"), "{");
  await utimes(join(dir, "partial.tmp"), new Date(0), new Date(0));
  await flush(root, config);
  assert.ok((await readdir(dir)).includes("broken.json.failed"));
  assert.ok(!(await readdir(dir)).includes("partial.tmp"));
});
test("retention expires pending and failed payloads", async () => {
  const root = await mkdtemp(join(tmpdir(), "mnemo-expire-"));
  await enqueue(root, { payload: "test" });
  const dir = join(root, ".mnemosyne/queue"),
    file = (await readdir(dir)).find((f) => f.endsWith(".json"))!;
  await utimes(join(dir, file), new Date(0), new Date(0));
  assert.equal(await maintainQueue(root, config), 1);
});
