import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
assert.equal(pkg.engines.node, ">=20");
assert.equal(pkg.bin.mnemosyne, "dist/cli/main.js");
assert.equal(pkg.exports["."], "./dist/cli/core.js");
assert.ok(pkg.scripts.prepack);
const [pack] = JSON.parse(
  execFileSync("npm", ["pack", "--dry-run", "--ignore-scripts", "--json"], {
    encoding: "utf8",
  }),
);
const paths = pack.files.map((file) => file.path);
for (const required of [
  pkg.bin.mnemosyne,
  "dist/cli/core.js",
  "dist/cli/capture-worker.js",
  "dist/cli/engine/schema.sql",
  "dist/schemas/signals.json",
  "dist/src/main/resources/static/index.html",
]) {
  assert.ok(paths.includes(required), `Missing ${required}`);
}
for (const path of paths) {
  assert.ok(
    !/(^|\/)(?:\.env(?:\.|$)|\.mnemosyne(?:\/|$)|node_modules(?:\/|$)|models(?:\/|$)|\.git(?:\/|$))|\.(?:db|sqlite|sqlite3|log|map)(?:$|-)/i.test(
      path,
    ),
    `Forbidden package entry ${path}`,
  );
  assert.ok(
    path.startsWith("dist/") || ["README.md", "package.json"].includes(path),
    `Unexpected package entry ${path}`,
  );
}
console.log(
  JSON.stringify({
    entries: paths.length,
    size: pack.size,
    unpackedSize: pack.unpackedSize,
    forbidden: 0,
  }),
);
