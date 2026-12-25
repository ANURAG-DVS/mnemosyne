#!/bin/sh
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT HUP INT TERM
export MNEMOSYNE_EMBEDDINGS=false
unset MNEMOSYNE_TOKEN MNEMOSYNE_URL
cd "$work"
git init -q -b main
git config user.name "Demo"
git config user.email "demo@example.test"
printf 'export function retry() { return 3; }\n' > retry.ts
git add retry.ts
git commit -qm "Initial demo"
printf '\n== Initialize ==\n'
node "$repo/dist/cli/main.js" init
printf '\n== Pin invariant ==\n'
node "$repo/dist/cli/main.js" remember 'INVARIANT: Always validate retry limits.'
printf '\n== Record failure and fix ==\n'
node "$repo/scripts/demo-events.mjs" "$repo"
printf '\n== Status ==\n'
node "$repo/dist/cli/main.js" status
