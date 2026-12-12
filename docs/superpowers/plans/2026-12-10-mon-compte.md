# Page « Mon compte » Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `/account` page where each user sees and manages their own account: email (changed with two codes), held roles, signed-in devices, Claude connections.

**Architecture:** Five `security definer` RPCs scoped to `auth.uid()` (approach A of the spec) behind a new `AccountRepository`; email change and « sign out the others » through Supabase Auth (`updateUser`, `verifyOtp`, `signOut({ scope: "others" })`) in server actions. A client page in `src/app/account/` composes four sections.

**Tech Stack:** Next.js App Router, Supabase (Postgres RPCs, GoTrue), Vitest (unit + integration against the local stack), Playwright e2e with Mailpit.

**Spec:** `docs/superpowers/specs/2026-12-10-mon-compte-design.md`

## Global Constraints

- UI copy in French, code/comments/test names in English (`docs/CONVENTIONS.md`); mobile first.
- Coverage stays at 100 % for `src/lib/**/*.ts` (`yarn test:coverage`); server actions are excluded in `vitest.coverage.config.ts` like `src/lib/auth/actions.ts` and are covered by e2e.
- Every RPC: `security definer`, `set search_path = ''`, `auth.uid()` hard-wired, `revoke all … from public, anon` then `grant execute … to authenticated`; refuses the MCP internal token via `public.is_connector_call()` with `errcode = 'BMMCP'`.
- No `service_role` in app code for these screens; no token or token hash ever returned to the browser; no `ip` returned.
- Login codes have no fixed length: accept 6–10 digits (prod/dev send 8, local 6), as `verifyCode` does.
- Copy fixed by the spec: « Mon compte », « Cet appareil », « Appareil inconnu », « Aucun rôle », « Aucune connexion Claude », « Déconnecter tous les autres appareils », « Renvoyer les codes », « Code reçu sur l'ancienne adresse », « Code reçu sur la nouvelle adresse ».
- After any device sign-out the screen says the device may keep access up to one hour (`jwt_exp` = 3600).
- Each migration ships with its reverse SQL in the PR body (« Retour arrière »), checked locally in a transaction.
- ⚠️ Changing the hosted email template (dev and prod) needs the owner's explicit OK at that moment (Task 6).

## Review Focus

1. A user passing another account's session id or MCP family to a revoke RPC → refused, nothing touched (Task 1, Task 2 tests).
2. Revoking the session the request itself runs on → refused with `BMCUR`, the user stays signed in (Task 1 test).
3. A MCP family whose refresh token was rotated (old one `used_at` set) → still listed once, by its live refresh token; a family with only expired/used tokens → not listed (Task 2 test).
4. Email change where only one of the two codes is entered → address unchanged, screen still asks for the other code (Task 4 e2e).
5. An account holding no role, and an admin currently simulating a role → « Aucun rôle » / real roles, not simulated ones (Task 1 test).

---

### Task 1: Roles and sessions RPCs

**Files:**
- Create: `supabase/migrations/20261210120000_account_sessions.sql`
- Modify: `src/lib/supabase/database.types.ts` (regenerate: `yarn supabase gen types typescript --local > src/lib/supabase/database.types.ts`, keep the file's header if any)
- Test: `tests/integration/account-sessions.test.ts`

**Interfaces:**
- Produces (SQL):
  - `public.my_roles() returns table (id uuid, label text, description text)` — roles in `public.user_roles` for `auth.uid()`, ordered by `label`; reads the real assignment table, never the simulation.
  - `public.my_sessions() returns table (id uuid, created_at timestamptz, last_active_at timestamptz, user_agent text, current boolean)` — `last_active_at = coalesce(refreshed_at, updated_at, created_at)`; `current = id = (auth.jwt() ->> 'session_id')::uuid`; ordered `current desc, last_active_at desc`.
  - `public.revoke_my_session(p_session uuid) returns void` — `delete from auth.sessions where id = p_session and user_id = auth.uid()`; raises `BMCUR` if `p_session` is the current session, `BMNOF` if no row was deleted.

- [ ] **Step 1: Write the failing tests** in `tests/integration/account-sessions.test.ts`, with two users from `createTestUser()` (A and B), each signed in twice (two sessions) through `anonClient().auth.signInWithPassword` or the helper's token:
  - `it("lists only the caller's sessions and marks the current one")` → A sees 2 rows, all with A's ids, exactly one `current: true`.
  - `it("revokes another session of the caller")` → after `revoke_my_session(otherA)`, `my_sessions()` has 1 row; the revoked session's refresh token fails `auth.refreshSession`.
  - `it("refuses to revoke the current session")` → error code `BMCUR`, still 2 rows.
  - `it("refuses to revoke a session of another account")` → A revoking B's session: error code `BMNOF`; B's own `my_sessions()` still returns 2 rows.
  - `it("lists the roles the account really holds")` → user with one assigned role gets `[{ label }]`; user with none gets `[]`; an admin under `start_role_simulation` still gets their real roles.
  - `it("refuses the connector token")` → with `signInternalToken(A.id)` client (see `tests/integration/mcp-read-only.test.ts`), each of the three RPCs fails with code `BMMCP`.
- [ ] **Step 2: Run** `yarn test:integration tests/integration/account-sessions.test.ts` → FAIL (functions missing).
- [ ] **Step 3: Write the migration** with the three functions per the Interfaces block and the Global Constraints (grants, `is_connector_call()` guard first: `raise exception 'connector' using errcode = 'BMMCP'`). Apply with `supabase migration up`, regenerate types.
- [ ] **Step 4: Run** the test file → PASS. Write the reverse SQL (`drop function …` ×3) into `docs/superpowers/plans/2026-12-10-mon-compte-rollback.sql` and run it inside `begin; … rollback;` on local.
- [ ] **Step 5: Commit** `feat(account): roles and sessions of the signed-in account`.

### Task 2: Claude connections RPCs

**Files:**
- Create: `supabase/migrations/20261210130000_account_mcp_connections.sql`
- Modify: `src/lib/supabase/database.types.ts` (regenerate), `docs/superpowers/plans/2026-12-10-mon-compte-rollback.sql` (append `alter table public.mcp_tokens drop column created_at;` and the two `drop function`)
- Test: `tests/integration/account-mcp-connections.test.ts`

**Interfaces:**
- Produces (SQL):
  - Column `public.mcp_tokens.created_at timestamptz not null default now()` (added by this migration; existing rows take the migration time — acceptable, the table is days old).
  - `public.my_mcp_connections() returns table (family uuid, client_name text, granted_at timestamptz, last_used_at timestamptz)` — one row per family of `auth.uid()` that has a `refresh` token with `revoked_at is null and used_at is null and expires_at > now()`; `granted_at = min(created_at)`, `last_used_at = max(created_at)` over the family's tokens; ordered `last_used_at desc`.
  - `public.revoke_my_mcp_connection(p_family uuid) returns void` — `update public.mcp_tokens set revoked_at = now() where family = p_family and user_id = auth.uid() and revoked_at is null`; raises `BMNOF` when the family has no token of `auth.uid()`.

- [ ] **Step 1: Write the failing tests**, using `connectorToken(accessToken)` from `tests/integration/connector.ts` to create real families:
  - `it("lists one row per live consent, named after its client")` → two consents for A → 2 rows with `client_name: "Claude intégration"`; B sees 0.
  - `it("still lists a consent whose refresh token was rotated")` → after one `mcp_refresh`, still 1 row for that family.
  - `it("drops a consent with no live refresh token")` → set its refresh `expires_at` in the past with `serviceClient()` → not listed.
  - `it("revokes a consent: its tokens no longer resolve")` → after `revoke_my_mcp_connection`, `mcp_resolve_token(access)` returns no row and the family is not listed.
  - `it("refuses to revoke another account's consent")` → `BMNOF`, B's token still resolves.
  - `it("refuses the connector token")` → both RPCs fail with `BMMCP`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Write the migration** per Interfaces and Global Constraints; apply; regenerate types; append reverse SQL and check it in a rolled-back transaction.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(account): list and revoke the account's Claude connections`.

### Task 3: Account repository and device label

**Files:**
- Create: `src/lib/domain/account.ts`, `src/lib/domain/device-label.ts`, `src/lib/domain/device-label.test.ts`, `src/lib/supabase/repositories/account.ts`
- Modify: `src/lib/domain/index.ts` (export), `src/lib/repositories/types.ts` (interface), `src/lib/repositories/index.ts` (`getAccountRepository()`)
- Test: `src/lib/domain/device-label.test.ts`, `tests/integration/account-adapter.test.ts`

**Interfaces:**
- Consumes: the five RPCs of Tasks 1–2.
- Produces:
  - `src/lib/domain/account.ts`: `interface HeldRole { id: RoleId; label: string; description: string | null }`, `interface DeviceSession { id: string; createdAt: Date; lastActiveAt: Date; userAgent: string | null; current: boolean }`, `interface ClaudeConnection { family: string; clientName: string; grantedAt: Date; lastUsedAt: Date }`, `class CurrentSessionError extends Error`, `class NotFoundError extends Error` (reuse an existing domain `NotFoundError` if one exists).
  - `deviceLabel(userAgent: string | null): string` — `"iPhone · Safari"`, `"Android · Chrome"`, `"Mac · Firefox"`, `"Windows · Edge"`, `"Appareil inconnu"` for `null`/empty/unrecognised; device part from `iPhone|iPad|Android|Macintosh|Windows|Linux`, browser part from `Edg/`, `Firefox/`, `CriOS/|Chrome/`, `Safari/` checked in that order; regexes, no dependency.
  - `AccountRepository` in `src/lib/repositories/types.ts`: `heldRoles(): Promise<HeldRole[]>`, `sessions(): Promise<DeviceSession[]>`, `revokeSession(id: string): Promise<void>` (maps `BMCUR` → `CurrentSessionError`, `BMNOF` → `NotFoundError`), `signOutOthers(): Promise<void>` (`supabase.auth.signOut({ scope: "others" })`), `claudeConnections(): Promise<ClaudeConnection[]>`, `revokeClaudeConnection(family: string): Promise<void>`.
  - `createAccountRepository(supabase: SupabaseClient<Database>): AccountRepository`; `getAccountRepository(): AccountRepository` in the composition root, same singleton pattern as `getAccessRepository`.

- [ ] **Step 1: Write `device-label.test.ts`** with one `it` per row: the five labels above from real UA strings (iPhone Safari, Android Chrome, Mac Firefox, Windows Edge — Edge UA contains `Chrome/` and `Safari/` too — and iPhone Chrome `CriOS/` → `"iPhone · Chrome"`), plus `null`, `""` and `"curl/8.0"` → `"Appareil inconnu"`.
- [ ] **Step 2: Run** `yarn test src/lib/domain/device-label.test.ts` → FAIL; implement; → PASS.
- [ ] **Step 3: Write `tests/integration/account-adapter.test.ts`** against `createAccountRepository(authedClient(token))`: rows mapped to the domain types (dates are `Date`); `revokeSession(current)` rejects with `CurrentSessionError`; unknown id rejects with `NotFoundError`; `signOutOthers()` leaves exactly the current session; a generic RPC error rethrows as `Error` (pattern of `games-adapter.test.ts` « error mapping »).
- [ ] **Step 4: Implement** the adapter and wiring; run unit + this integration file → PASS; `yarn test:coverage` → 100 %.
- [ ] **Step 5: Commit** `feat(account): account repository and device labels`.

### Task 4: Email change

**Files:**
- Create: `src/lib/auth/email-change.ts` (server actions), `supabase/templates/email-change.html`
- Modify: `supabase/config.toml` (add `[auth.email.template.email_change]` with `subject = "Confirme ton changement d'adresse Boardmate"` and `content_path = "./supabase/templates/email-change.html"`), `vitest.coverage.config.ts` (exclude `src/lib/auth/email-change.ts`, same reason as `actions.ts`), `tests/e2e/utils/mailpit.ts` (export `waitForCodeTo(email, sinceMs)` if `waitForLoginCode` cannot target the email-change message)
- Test: the e2e `tests/e2e/account-email.spec.ts` is written in Task 5, once the page exists; this task is checked through Mailpit (Step 2).

**Interfaces:**
- Produces:
  - `interface EmailChangeState { step: "idle" | "codes" | "done"; newEmail?: string; error?: string; confirmedOld?: boolean; confirmedNew?: boolean }`
  - `requestEmailChange(prev: EmailChangeState, form: FormData): Promise<EmailChangeState>` — field `email`; validates with the `EMAIL_RE` of `actions.ts` (export it rather than copy), refuses the current address, checks `authRateLimitError()`, calls `updateUser({ email })`; → `{ step: "codes", newEmail }`. Also serves « Renvoyer les codes ».
  - `confirmEmailCode(prev: EmailChangeState, form: FormData): Promise<EmailChangeState>` — fields `which` (`"old" | "new"`) and `code` (6–10 digits); `verifyOtp({ email: which === "old" ? currentEmail : newEmail, token, type: "email_change" })`; sets `confirmedOld`/`confirmedNew`; when both are true reads `getUser()` and returns `{ step: "done" }` if `email === newEmail`.
  - Error copy: « Adresse e-mail invalide. », « C'est déjà ton adresse. », « Cette adresse est déjà utilisée. », « Code invalide ou expiré. Vérifie l'e-mail reçu. », and the rate-limit message from `authRateLimitError`.
- Template body (French, code shown like the magic-link template, `{{ .Token }}` and `{{ .NewEmail }}`): « Changement d'adresse Boardmate », « Ton code pour confirmer le passage à {{ .NewEmail }} : », the code in the same 28 px style, « Code valable 1 heure. Si tu n'as rien demandé, ignore cet e-mail et ton adresse ne changera pas. »

- [ ] **Step 1: Implement** the actions, template and config; restart the local stack (`supabase stop && yarn supabase:key && supabase start`) so the template loads.
- [ ] **Step 2: Check** with a throwaway local user and supabase-js: `updateUser({ email })` puts one mail in Mailpit for each address, each showing a code in the French template; `verifyOtp` with both codes changes the email. `yarn lint && yarn tsc --noEmit` pass.
- [ ] **Step 3: Commit** `feat(account): change the account email with a code to each address`.

### Task 5: The page

**Files:**
- Create: `src/app/account/page.tsx`, `src/app/account/_components/AccountScreen.tsx`, `EmailSection.tsx`, `RolesSection.tsx`, `DevicesSection.tsx`, `ClaudeSection.tsx` (same folder)
- Modify: `src/components/MoreSheet.tsx` (link « Mon compte » to `/account`, just above the sign-out form, a user icon from the set already imported there)
- Test: `tests/e2e/account.spec.ts`, `tests/e2e/account-email.spec.ts`

**Interfaces:**
- Consumes: `getAccountRepository()` (Task 3), `deviceLabel` (Task 3), `requestEmailChange` / `confirmEmailCode` (Task 4), the current email from the server (`page.tsx` reads `getUser()` like other server pages and passes `email` down).
- Layout follows `src/app/feedback/page.tsx` (header `h1` « Mon compte ») and existing cards (`AccountCard` look), `ConfirmDialog` for every sign-out/revoke.
- Devices: one card per session — `deviceLabel`, « Connecté le {date} · actif {relative} », badge « Cet appareil » on the current one (no « Déconnecter » button on it); « Déconnecter » per other card; « Déconnecter tous les autres appareils » shown only with ≥ 2 sessions; after any sign-out, the note « L'appareil peut garder l'accès jusqu'à une heure. ».
- Claude: one card per connection — client name, « Autorisée le {date} · utilisée {relative} », « Révoquer »; empty → « Aucune connexion Claude », followed by a link to the FAQ entry about the Claude connector if one exists in the `faq` table at build time (search its questions for « Claude »); no link otherwise.
- Roles: list of labels with descriptions; empty → « Aucun rôle ».
- Errors through the existing `ErrorText` pattern; dates with the app's existing French date helpers.

- [ ] **Step 1: Write `account.spec.ts`**:
  - `test("opens from « Plus » and shows the account")` → « Plus » → « Mon compte » → heading « Mon compte », the e2e user's email, a card with « Cet appareil », the e2e user's role label.
  - `test("signs out another device")` → create a second session for the e2e user (second browser context logged in with `loginViaOtp`), reload: two cards; « Déconnecter » on the other one + confirm → one card and the one-hour note.
  - `test("revokes a Claude connection")` → create a connection through the authorize flow used in `tests/e2e/mcp-connector.spec.ts` (reuse its helper; extract one into `tests/e2e/utils/` if needed); « Révoquer » + confirm → « Aucune connexion Claude ».
- [ ] **Step 1b: Write `account-email.spec.ts`** (its own fresh user via `uniqueEmail` + `loginViaOtp`; add `waitForCodeTo(email, sinceMs)` to `tests/e2e/utils/mailpit.ts` if `waitForLoginCode` would pick the login mail):
  - `test("changes the address once both codes are entered")` → « Changer », new address, submit; code for the old address entered → the address shown is unchanged and the new-address code is still asked; new-address code entered → the new address is shown; signing out and in with the new address works.
  - `test("refuses a wrong code and keeps the address")` → « Code invalide ou expiré. Vérifie l'e-mail reçu. », address unchanged.
- [ ] **Step 2: Run** → FAIL; **implement** the page and the link; run both account specs on chromium and webkit → PASS.
- [ ] **Step 3: Screenshots** with `~/.claude/boardmate-outils/capture.sh /account` (light and `--sombre`) for the PR.
- [ ] **Step 4: Run** `~/.claude/boardmate-outils/verifier.sh --complet --depot <worktree>` (reset the local DB first with `base-locale.sh --reinit` if old parties linger) → all green.
- [ ] **Step 5: Commit** `feat(account): « Mon compte » page`.

### Task 6: Hosted configuration (owner's OK required)

Not code: done by the controller, never by a subagent.

- [ ] **Step 1:** Ask the owner for the OK to replace the email-change template (subject + body of Task 4) on **Boardmate dev** (`vwhhrolttzpymylokhqn`) then **Boardmate prod** (`eoateljqcdvwrqthwlma`), through `PATCH /v1/projects/<ref>/config/auth` with `mailer_subjects_email_change` and `mailer_templates_email_change_content` only; state before each call what changes and what does not.
- [ ] **Step 2:** On dev: apply both migrations with `sql-distant.sh dev -f`, then change the email of a throwaway dev account through the preview to check both codes arrive.
- [ ] **Step 3:** Prod at merge time, per the merge rules: backup < 26 h, no live game, migrations with `sql-distant.sh prod -f` + `insert into supabase_migrations.schema_migrations`, template PATCH, then check the five functions exist and `/account` answers.
