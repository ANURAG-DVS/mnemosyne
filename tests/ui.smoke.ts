import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { project } from "./client.ts";
const p = await project("UI verification");
await p.call("events", p.event("DECISION: PostgreSQL persists project memory"));
const failure = await p.call("events", p.event("ERROR: Synthetic timeout"));
await p.call(
  "events",
  p.event("FIX: Extend the timeout", {
    category: "FIX",
    resolves: failure.memory,
  }),
);
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ||
    (process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : "/usr/bin/google-chrome"),
  headless: true,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:8787");
  await page.getByLabel("Project access token").fill(p.key);
  await page.getByRole("button", { name: "Connect project" }).click();
  await page.getByText("Stored memories", { exact: true }).waitFor();
  await page.screenshot({ path: "dashboard.png", fullPage: true });
  await page
    .getByRole("button", { name: "Memory explorer", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Evidence", exact: true })
    .first()
    .click();
  await page.getByRole("heading", { name: "Evidence and history" }).waitFor();
  await page.getByRole("table", { name: "Evidence sources" }).waitFor();
  await page.getByRole("button", { name: "Edit memory", exact: true }).click();
  await page
    .getByLabel("Summary", { exact: true })
    .fill("Verified synthetic memory");
  await page.getByRole("button", { name: "Save verified revision" }).click();
  await page.getByText("Verified synthetic memory", { exact: true }).waitFor();
  for (const name of [
    "Projects",
    "Sessions",
    "Architecture decisions",
    "Error history",
    "Memory relationships",
    "Git timeline",
    "Stale memories",
    "Token usage",
    "Retrieval analytics",
    "Privacy settings",
  ]) {
    await page
      .getByRole("navigation")
      .getByRole("button", { name, exact: true })
      .click();
    await page.getByRole("heading", { name, exact: true }).waitFor();
    await page.waitForTimeout(100);
    assert.equal(await page.getByRole("alert").count(), 0, name);
  }
  await page.getByLabel("Ignored source paths").fill("private/**");
  await page.getByLabel("Retention days").fill("30");
  await page.getByRole("button", { name: "Save retention" }).click();
  await page
    .getByText("Current retention is 30 days.", { exact: false })
    .waitFor();
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("table", { name: "Projects" }).waitFor();
  await page
    .getByRole("button", { name: "Memory relationships", exact: true })
    .click();
  await page.getByRole("img", { name: "Memory relationship graph" }).waitFor();
  await page.screenshot({
    path: "dashboard-relationships.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: /Open memory/ })
    .first()
    .click();
  await page.getByRole("heading", { name: "Evidence and history" }).waitFor();
  assert.equal(errors.length, 0, errors.join("\n"));
  console.log("Dashboard navigation, evidence and retention passed");
} finally {
  await browser.close();
}
