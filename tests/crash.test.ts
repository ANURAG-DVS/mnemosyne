import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { enqueue, flush } from "../cli/core.ts";
const c = {
  project: "p",
  repo: "r",
  key: "x",
  url: "http://127.0.0.1:1",
  capturePrompts: false,
};
test("delivery lock recovers after its owner is killed", async () => {
  const root = await mkdtemp(join(tmpdir(), "mnemo-kill-")),
    dir = join(root, ".mnemosyne/queue");
  await enqueue(root, { payload: "sanitized" });
  const source =
    "import {mkdir,writeFile} from 'node:fs/promises';await mkdir(" +
    JSON.stringify(join(dir, "delivery.lock")) +
    ");await writeFile(" +
    JSON.stringify(join(dir, "delivery.lock/owner")) +
    ",String(process.pid));process.stdout.write('ready');setInterval(()=>{},1000)";
  const child = spawn(process.execPath, ["--input-type=module", "-e", source], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    await once(child.stdout!, "data");
    const exit = once(child, "exit");
    child.kill("SIGKILL");
    await exit;
    assert.equal(await flush(root, c), 0);
    assert.ok(!(await readdir(dir)).includes("delivery.lock"));
  } finally {
    child.kill("SIGKILL");
  }
});
test("separate capture processes preserve every completed event", async () => {
  const root = await mkdtemp(join(tmpdir(), "mnemo-process-")),
    url = pathToFileURL(resolve("cli/core.ts")).href;
  await Promise.all(
    Array.from({ length: 4 }, async (_, i) => {
      const source =
        "import {enqueue} from " +
        JSON.stringify(url) +
        ";for(let n=0;n<5;n++)await enqueue(" +
        JSON.stringify(root) +
        ",{payload:" +
        JSON.stringify("process " + i) +
        "+n})";
      const child = spawn(
        process.execPath,
        ["--input-type=module", "-e", source],
        { stdio: "ignore" },
      );
      assert.equal((await once(child, "exit"))[0], 0);
    }),
  );
  assert.equal(
    (await readdir(join(root, ".mnemosyne/queue"))).filter((x) =>
      x.endsWith(".json"),
    ).length,
    20,
  );
});
