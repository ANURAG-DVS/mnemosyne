import { cp, mkdir, chmod, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";

await rm("dist", { recursive: true, force: true });
execFileSync(
  process.execPath,
  ["node_modules/typescript/bin/tsc", "-p", "tsconfig.dist.json"],
  { stdio: "inherit" },
);
await mkdir("dist", { recursive: true });
await cp("schemas", "dist/schemas", { recursive: true });
await cp("cli/engine/schema.sql", "dist/cli/engine/schema.sql");
await cp("src/main/resources/static", "dist/src/main/resources/static", {
  recursive: true,
});
await chmod("dist/cli/main.js", 0o755);
