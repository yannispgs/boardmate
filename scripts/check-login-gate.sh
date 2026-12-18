#!/usr/bin/env bash
# CI check: the login gate is wired. Fails if supabase/config.toml does not
# enable the custom_access_token hook on public/login_gate, or if the local
# database (`supabase start`) has no public.login_gate(jsonb).
set -euo pipefail

cd "$(dirname "$0")/.."

# The [auth.hook.custom_access_token] section, up to the next section header.
section=$(awk '
  /^\[/ { inside = ($0 == "[auth.hook.custom_access_token]") ; next }
  inside && !/^[[:space:]]*#/ { print }
' supabase/config.toml)

if ! grep -Eq '^[[:space:]]*enabled[[:space:]]*=[[:space:]]*true[[:space:]]*$' <<<"$section" ||
  ! grep -Eq '^[[:space:]]*uri[[:space:]]*=[[:space:]]*"pg-functions://postgres/public/login_gate"[[:space:]]*$' <<<"$section"; then
  echo "check-login-gate: supabase/config.toml must enable [auth.hook.custom_access_token] with uri \"pg-functions://postgres/public/login_gate\"." >&2
  echo "Found:" >&2
  printf '%s\n' "${section:-<no such section>}" >&2
  exit 1
fi

# The local stack's database container is named after the project id.
project_id=$(sed -n 's/^project_id[[:space:]]*=[[:space:]]*"\([^"]*\)".*/\1/p' supabase/config.toml)
found=$(docker exec "supabase_db_${project_id}" psql -U postgres -d postgres -Atqc \
  "select to_regprocedure('public.login_gate(jsonb)') is not null" 2>&1) || {
  echo "check-login-gate: could not query the local database (is \`supabase start\` done?):" >&2
  echo "$found" >&2
  exit 1
}

if [[ "$found" != "t" ]]; then
  echo "check-login-gate: public.login_gate(jsonb) does not exist in the local database (got: $found)." >&2
  exit 1
fi

echo "check-login-gate: ok"
