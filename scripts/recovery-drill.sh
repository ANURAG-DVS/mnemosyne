#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
: "${MNEMOSYNE_RECOVERY_DIR:?Set a private directory for the temporary drill dump}"
mkdir -p "$MNEMOSYNE_RECOVERY_DIR"
chmod 700 "$MNEMOSYNE_RECOVERY_DIR"
umask 077
destination="$MNEMOSYNE_RECOVERY_DIR/drill.dump"
database="mnemo_drill_$(date +%s)_$$"
case "$database" in *[!a-z0-9_]*) exit 2;; esac
database_created=false
cleanup() {
 if [ "$database_created" = true ]; then
  docker compose -p "${MNEMOSYNE_COMPOSE_PROJECT:-mnemosyne}" exec -T db dropdb -U postgres --if-exists "$database"
 fi
}
trap cleanup EXIT INT TERM
docker compose -p "${MNEMOSYNE_COMPOSE_PROJECT:-mnemosyne}" exec -T db pg_dump -U postgres -d mnemo -Fc > "$destination"
docker compose -p "${MNEMOSYNE_COMPOSE_PROJECT:-mnemosyne}" exec -T db createdb -U postgres "$database"
database_created=true
docker compose -p "${MNEMOSYNE_COMPOSE_PROJECT:-mnemosyne}" exec -T db pg_restore -U postgres -d "$database" --exit-on-error --no-owner < "$destination"
query="select (select count(*) from projects)||','||(select count(*) from events)||','||(select count(*) from memories)||','||(select count(*) from memory_embeddings)"
source_counts=$(docker compose -p "${MNEMOSYNE_COMPOSE_PROJECT:-mnemosyne}" exec -T db psql -U postgres -d mnemo -Atc "$query")
restored_counts=$(docker compose -p "${MNEMOSYNE_COMPOSE_PROJECT:-mnemosyne}" exec -T db psql -U postgres -d "$database" -Atc "$query")
[ "$source_counts" = "$restored_counts" ]
printf '{"verified":true,"counts":"%s","method":"custom dump restored into isolated database"}\n' "$restored_counts" > RECOVERY_VERIFICATION.json
echo "Isolated database restore verified"

