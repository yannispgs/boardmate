-- The Claude connector (`/api/mcp`) reads the app on behalf of the account that
-- authorised it. Owner's rule (2026-12-06): only some accounts may use it, and
-- which ones is decided from the roles screen, like any other right.
--
-- Read-only by design: the connector holds no other permission than the ones
-- the account already has, and none of its tools writes. This key only says
-- whether the account may plug Claude in at all; an `is_admin` role holds it
-- without a row, as it holds everything (see `has_permission`).
insert into public.permissions (key, section, action, label, sort_order) values
  ('mcp.use', 'Administration', 'read', 'Consulter Boardmate depuis Claude (connecteur)', 86)
on conflict (key) do nothing;
