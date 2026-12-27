#!/bin/sh
# E2E: test bazasini tayyorlaydi (migratsiyalar) va Node test runner bilan ketma-ket ishga tushiradi.
# Kerak: PostgreSQL va Redis (TEST_DATABASE_URL, TEST_REDIS_URL — test/setup-env.ts).
set -eu
cd "$(dirname "$0")/.."
TS="-r ts-node/register/transpile-only -r ./test/setup-env.ts"
# shellcheck disable=SC2086
node $TS test/global-setup.ts
# E2E_SHARD=1/3 — fayllarning shu bo'lagi (CI parallel ishga tushiradi)
SHARD="${E2E_SHARD:+--test-shard=$E2E_SHARD}"
if [ "$#" -eq 0 ]; then set -- "test/**/*.e2e-spec.ts"; fi
# shellcheck disable=SC2086
exec node $TS --test $SHARD --test-concurrency=1 --test-timeout=60000 "$@"
