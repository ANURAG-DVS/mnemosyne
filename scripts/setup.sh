#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ ! -f .env ]; then
 umask 077
 printf 'DB_PASSWORD=%s\nMNEMOSYNE_TOKEN=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env
fi
echo "Created local credentials in .env"
