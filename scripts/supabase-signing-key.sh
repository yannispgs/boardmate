#!/usr/bin/env bash
# Provides the ES256 key the local Supabase stack signs JWTs with
# (supabase/config.toml: [auth] signing_keys_path = "./signing_keys.json").
#
# The key is never committed. One key per machine lives outside the repo, in
# ${BOARDMATE_SIGNING_KEYS:-$HOME/.config/boardmate/signing_keys.json}, and
# supabase/signing_keys.json is a symlink to it, so every worktree on the
# machine uses the one key the single local stack was started with.
#
#   - shared key missing           -> generated (`supabase gen signing-key`), mode 600
#   - supabase/signing_keys.json missing -> symlinked to the shared key
#   - supabase/signing_keys.json differs from the shared key -> error, nothing touched
#
# Idempotent: run it before every `supabase start` (`yarn supabase:key`).
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
shared="${BOARDMATE_SIGNING_KEYS:-$HOME/.config/boardmate/signing_keys.json}"
local_key="$repo_root/supabase/signing_keys.json"

fail() {
  echo "✗ $*" >&2
  exit 1
}

# 1. The shared key: generate it once per machine.
if [[ -e "$shared" ]]; then
  echo "✓ shared signing key present: $shared"
else
  command -v supabase >/dev/null || fail "supabase CLI not found on PATH (needed to generate the key)."
  command -v node >/dev/null || fail "node not found on PATH (needed to format the key)."
  mkdir -p -m 700 "$(dirname "$shared")"
  tmp_dir="$(mktemp -d)"
  trap 'rm -rf "$tmp_dir"' EXIT
  # Run from an empty directory so the CLI never touches a project's own files.
  # It prints one JWK object on stdout (with a UUID kid) and hints on stderr.
  if ! (cd "$tmp_dir" && supabase gen signing-key --algorithm ES256 >jwk.json 2>gen.log); then
    cat "$tmp_dir/gen.log" >&2 || true
    fail "supabase gen signing-key failed (output above)."
  fi
  # config.toml expects a JSON array of JWKs; Supabase requires a UUID kid.
  (umask 077 && node - "$tmp_dir/jwk.json" "$shared.tmp" <<'NODE'
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const [src, dest] = process.argv.slice(2);
const raw = fs.readFileSync(src, "utf8").trim();
let jwk;
try {
  jwk = JSON.parse(raw);
} catch (error) {
  console.error(`Unexpected output from supabase gen signing-key:\n${raw}`);
  throw error;
}
if (Array.isArray(jwk)) jwk = jwk[0];
if (jwk?.kty !== "EC" || jwk.alg !== "ES256" || !jwk.d) {
  console.error(`Not a private ES256 JWK:\n${raw}`);
  process.exit(1);
}
// GoTrue refuses a P-256 key whose coordinates are not exactly 32 bytes, but the
// generator drops leading zero bytes (about one key in 256 per coordinate), so
// pad them back: the encoded number is the same.
for (const field of ["d", "x", "y"]) {
  const bytes = Buffer.from(jwk[field] ?? "", "base64url");
  if (bytes.length > 32 || bytes.length === 0) {
    console.error(`Unexpected ${bytes.length}-byte "${field}" in the generated key.`);
    process.exit(1);
  }
  jwk[field] = Buffer.concat([Buffer.alloc(32 - bytes.length), bytes]).toString("base64url");
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
if (!uuid.test(jwk.kid ?? "")) jwk.kid = randomUUID();
fs.writeFileSync(dest, `${JSON.stringify([jwk], null, 2)}\n`, { mode: 0o600 });
NODE
  ) || fail "could not write the generated key to $shared."
  chmod 600 "$shared.tmp"
  mv "$shared.tmp" "$shared"
  echo "✓ generated a new ES256 signing key: $shared"
fi

# 2. The project's key file: a symlink to the shared key, never overwritten.
if [[ -L "$local_key" && ! -e "$local_key" ]]; then
  fail "$local_key is a broken symlink (-> $(readlink "$local_key")). Remove it and run this again."
elif [[ ! -e "$local_key" ]]; then
  ln -s "$shared" "$local_key"
  echo "✓ linked supabase/signing_keys.json -> $shared"
elif cmp -s "$local_key" "$shared"; then
  echo "✓ supabase/signing_keys.json matches the shared key"
else
  echo "⚠ supabase/signing_keys.json differs from the shared key ($shared)." >&2
  echo "⚠ Which one the running local stack was started with is unknown; nothing was changed." >&2
  fail "Keep one key: delete the one you do not want (supabase/signing_keys.json, or $shared), run this again, then restart the stack (supabase stop && supabase start)."
fi
