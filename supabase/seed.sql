-- Local and CI only (`supabase db reset`); never run against a hosted project.

-- SHA-256 of the local login pass secret, `local-login-pass-secret` — the
-- value the tests and the local app send as LOGIN_PASS_SECRET.
select vault.create_secret(
  encode(extensions.digest('local-login-pass-secret', 'sha256'), 'hex'),
  'login_pass_secret_sha256'
);
