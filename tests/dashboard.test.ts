import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { readFile } from "node:fs/promises";
import { project } from "./client.ts";

test("built dashboard renders recovery, drift, telemetry and pin actions with API data", async () => {
  const p = await project("dashboard reset");
  await p.call(
    "events",
    p.event("INVARIANT: Always preserve the manifest.", {
      files: { "manifest.ts": "a".repeat(64) },
    }),
  );
  const html = await readFile("src/main/resources/static/index.html", "utf8");
  const script = html.match(/src="([^"]+\.js)"/)![1];
  const dom = new JSDOM(html, {
    runScripts: "outside-only",
    url: "http://localhost/",
  });
  const w = dom.window;
  w.fetch = (path: string, options: any) =>
    fetch(
      (process.env.MNEMOSYNE_URL ?? "http://127.0.0.1:8787") + path,
      options,
    );
  async function until(fn: () => any) {
    for (let i = 0; i < 150; i++) {
      if (fn()) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw Error(
      "Dashboard did not render expected state: " +
        w.document.body.textContent?.slice(-400),
    );
  }
  function click(name: string) {
    const b = [...w.document.querySelectorAll("button")].find(
      (x) => x.textContent?.trim() === name,
    );
    assert.ok(b, name);
    b.click();
  }
  try {
    w.eval(await readFile("src/main/resources/static" + script, "utf8"));
    await until(() => w.document.querySelector("input"));
    const input = w.document.querySelector("input")!;
    Object.getOwnPropertyDescriptor(
      w.HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, p.key);
    input.dispatchEvent(new w.Event("input", { bubbles: true }));
    click("Connect project");
    await until(() => w.document.querySelector("nav"));
    click("Compaction Shield Monitor");
    await until(() =>
      w.document.body.textContent?.includes("Always preserve the manifest."),
    );
    click("Live Staleness & Git Drift Inspector");
    await until(() =>
      w.document
        .querySelector('table[aria-label="Git evidence comparison"]')
        ?.textContent?.includes("manifest.ts"),
    );
    click("ROI & Token Telemetry");
    await until(() =>
      w.document.querySelector('table[aria-label="Recovery telemetry"]'),
    );
    click("Memory explorer");
    await until(() => w.document.querySelector("article"));
    click("Pin as Invariant");
    await until(() => w.document.body.textContent?.includes("Purge (cascade)"));
  } finally {
    w.close();
  }
});
