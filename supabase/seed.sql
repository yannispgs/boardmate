-- Local and CI only (`supabase db reset`); never run against a hosted project.

-- SHA-256 of the local login pass secret, `local-login-pass-secret` — the
-- value the tests and the local app send as LOGIN_PASS_SECRET.
select vault.create_secret(
  encode(extensions.digest('local-login-pass-secret', 'sha256'), 'hex'),
  'login_pass_secret_sha256'
);

-- The incident writer's local password (the role itself comes from the hook's
-- migration), and its copy in Vault, which the hook reads to connect with it.
alter role bm_incident_writer password 'local-incident-writer';
select vault.create_secret('local-incident-writer', 'incident_writer_password');
