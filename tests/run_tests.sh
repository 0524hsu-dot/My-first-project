#!/usr/bin/env bash
# 在本機 Postgres 驗證 migration、seed、RLS 與狀態守門。需已安裝 postgresql。
set -euo pipefail
cd "$(dirname "$0")/.."
DB=visitflow_test
P="psql -v ON_ERROR_STOP=1 -q -X -d $DB"
dropdb --if-exists $DB; createdb $DB
$P -f tests/rls_test.sql
$P -f supabase/migrations/0001_core.sql
$P -f supabase/migrations/0002_logistics_lunch.sql
$P -f supabase/migrations/0003_workflow_rpc.sql
$P -c "grant usage on schema public, auth to authenticated; grant all on all tables in schema public to authenticated; grant execute on all functions in schema public to authenticated;"
$P -f supabase/seed/schools.sql
$P -f tests/assertions.sql
echo "ALL TESTS PASSED"
