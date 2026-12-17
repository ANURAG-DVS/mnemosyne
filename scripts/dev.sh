#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
sh scripts/setup.sh
set -a
. ./.env
set +a
docker compose up -d --wait
npm ci --no-audit --no-fund
npm run build
mvn -q -DskipTests package
exec java -Xms64m -Xmx320m -jar target/mnemosyne-1.0.0.jar
