# Journal du compte, connexions et incidents — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** refuser à la source toute session Supabase délivrée sans passer par le serveur de Boardmate, tracer et notifier les incidents, et donner au propriétaire seul une vue Connexions / Incidents avec blocage de comptes et d'IP ; chaque compte voit son journal dans « Mon compte ».

**Architecture :** un crochet Postgres `custom_access_token` (`public.login_gate`) accepte une session seulement si elle est déjà approuvée ou si le serveur a déposé un laissez-passer (RPC protégée par un secret) juste avant ; sinon il refuse et écrit l'incident par `dblink` (connexion séparée, survit au refus). Une tâche `pg_cron` par minute traite les incidents (blocage, notification `pg_net` → route Next → SMTP). Lectures et actions du propriétaire : RPC `security definer` gardées par `is_owner()`.

**Tech Stack :** Next.js (App Router, server actions, `src/proxy.ts`), Supabase (GoTrue v2.189.0, Postgres, Vault, `dblink`, `pg_cron`, `pg_net`), Vitest (unitaire + `vitest.integration.config.ts`), Playwright, Biome, Yarn 4, `nodemailer`.

**Spec :** `docs/superpowers/specs/2026-12-13-journal-connexions-design.md`

## Global Constraints

- Aucune clé `service_role` côté serveur (le code de `src/`). Les tests peuvent l'utiliser (`serviceClient()`), jamais comme sujet d'une assertion de contrôle d'accès.
- Le crochet n'a **aucune exception** (ni par méthode, ni par environnement) : tests et appli passent par un laissez-passer.
- Laissez-passer : usage unique, valable **60 s**.
- Message de refus renvoyé au client : `"Connexion refusée"`, code HTTP 403.
- Le compte du propriétaire n'est **jamais** bloqué (ni automatiquement, ni à la main) ; ses sessions ne sont pas fermées automatiquement.
- Une IP déjà vue sur une session approuvée par laissez-passer (IP du serveur Vercel) ne peut **jamais** être bloquée, ni automatiquement ni à la main.
- Pays « attendu » : `FR`. Connexion hors FR → incident `foreign_login`, alerte seule.
- Durées de blocage de compte : 1 h, 24 h, 7 jours, jusqu'au déblocage (`'infinity'`).
- Conservation : journal, incidents, laissez-passer, refus signalés : **1 an** puis purge ; IP bloquées : jusqu'au déblocage.
- Seule la prod envoie des e-mails : sans les secrets Vault `security_notify_url` / `security_notify_secret`, aucun appel `pg_net`.
- Toutes les RPC : `security definer`, `set search_path to ''`, refus du connecteur Claude en tête (`if public.is_connector_call() then raise exception 'connector' using errcode = 'BMMCP'`), `grant execute` au strict nécessaire (`revoke ... from public`).
- Codes d'erreur maison : `BMOWN` (pas propriétaire), `BMOWB` (bloquer le propriétaire), `BMSRV` (bloquer une IP serveur), plus `BMNOF` existant (introuvable).
- L'IP montrée dans « Mon compte » : jamais. Pays et ville seulement.
- Textes de l'interface en français, tutoiement, style du lot 1 (`cardClass`, `roseOutlineButtonClass`, `useConfirm`).
- Commits terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Rien n'est appliqué à dev ni à prod par ce plan, sauf la tâche 0 (dev, avec accord). Secrets et branchement du crochet en dev / prod : accord du propriétaire au moment de les poser.

## Limite connue (à rappeler dans la PR)

Sur le chemin direct, l'IP vue par GoTrue peut venir de `X-Forwarded-For` et donc être falsifiable : le **refus** n'en dépend pas, seuls le blocage d'IP et l'IP affichée dans l'incident en dépendent.

## Review Focus

1. **Renouvellement d'une session ouverte avant la mise en prod** : doit passer (sessions existantes approuvées par la migration) — test tâche 2.
2. **Changement d'adresse** : le second code crée une nouvelle session ; elle doit passer avec le laissez-passer `email_change`, le premier code (sans session) ne doit rien consommer d'utile — test tâche 4.
3. **Laissez-passer déposé mais connexion jamais faite** (code faux) : il expire seul, ne laisse pas passer une autre session après 60 s — test tâche 1.
4. **Refus d'une connexion de l'appli** (laissez-passer expiré) : incident `internal_refusal`, ni bannissement ni IP bloquée — test tâche 3.
5. **Le propriétaire visé par une connexion hors appli** : refus, incident, IP bloquée, compte **non** banni, sessions **non** fermées — test tâche 3.

---

### Task 0 : vérifier `dblink` sur le projet hébergé de dev — FAIT le 2026-12-13

Résultat : l'écriture `dblink` survit à l'annulation en hébergé avec `host=host(inet_server_addr())` (IPv6 du serveur) ; `host=localhost` échoue (`2F003`, `localhost` en `trust`). Le rôle d'écriture a besoin d'une **politique RLS d'insertion** sur sa table (sinon `42501`). Dev nettoyé et vérifié. Aucun secret Vault `incident_writer_dsn_host` n'est nécessaire.

Bloquant pour la suite : si `dblink` vers la base elle-même échoue en hébergé, la trace des refus doit changer de design.

- [ ] **Step 1 : demander l'accord** au propriétaire, en nommant `vwhhrolttzpymylokhqn` = Boardmate dev, l'effet (extension `dblink`, rôle temporaire `bm_dblink_probe` avec mot de passe aléatoire, table temporaire `public.bm_dblink_probe`), et le nettoyage complet à la fin.
- [ ] **Step 2 : sonder** via `~/.claude/boardmate-outils/sql-distant.sh dev` : créer l'extension dans le schéma `extensions`, le rôle `login password`, la table, `grant insert`; puis, dans une transaction **annulée** (`begin; select extensions.dblink_exec(format('host=%s dbname=postgres user=bm_dblink_probe password=%s', coalesce(host(inet_server_addr()),'localhost'), '<mdp>'), 'insert into public.bm_dblink_probe default values'); rollback;`), vérifier que la ligne existe après le `rollback`. Si échec, essayer `host=localhost` puis `host=db.vwhhrolttzpymylokhqn.supabase.co` et noter celui qui marche.
- [ ] **Step 3 : nettoyer** (table, rôle, extension si elle n'existait pas) et vérifier qu'il ne reste rien.
- [ ] **Step 4 : consigner** l'hôte qui fonctionne dans le ledger ; la tâche 2 l'utilise (secret Vault `incident_writer_dsn_host`, valeur par défaut `inet_server_addr()`).

---

### Task 1 : schéma, propriétaire, laissez-passer

**Files :**
- Create : `supabase/migrations/20261213120000_login_gate_schema.sql`
- Create : `supabase/seed.sql`
- Create : `docs/superpowers/plans/2026-12-13-journal-connexions-rollback.sql`
- Modify : `src/lib/supabase/database.types.ts` (régénéré)
- Test : `tests/integration/login-pass.test.ts`

**Interfaces :**
- Produces (tables, RLS activé, **aucun** grant à `anon`/`authenticated`) :
  - `public.app_owner(user_id uuid primary key references auth.users on delete cascade, singleton boolean not null default true unique check (singleton))`
  - `public.login_passes(id bigserial pk, user_id uuid not null, via text check (via in ('otp','link','email_change','test')), ip inet, country text, city text, user_agent text, created_at timestamptz default now(), expires_at timestamptz not null, consumed_at timestamptz, session_id uuid)`
  - `public.approved_sessions(session_id uuid pk, user_id uuid not null, pass_id bigint references public.login_passes, approved_at timestamptz default now())`
  - `public.account_events(id bigserial pk, user_id uuid not null, occurred_at timestamptz default now(), kind text check (kind in ('login','email_changed','session_revoked','mcp_connected','mcp_revoked','account_blocked','account_unblocked')), ip inet, country text, city text, user_agent text, session_id uuid, detail jsonb not null default '{}')`
  - `public.security_incidents(id bigserial pk, occurred_at timestamptz default now(), kind text check (kind in ('out_of_app_login','blocked_ip_login','foreign_login','internal_refusal')), user_id uuid, email text, ip inet, country text, city text, user_agent text, auth_method text, session_id uuid, actions_taken text[] not null default '{}', processed_at timestamptz, notified_at timestamptz, handled_at timestamptz, handled_by uuid)`
  - `public.app_refusals(id bigserial pk, user_id uuid not null, occurred_at timestamptz default now())`
  - `public.blocked_ips(ip inet pk, blocked_at timestamptz default now(), until timestamptz, reason text not null, incident_id bigint references public.security_incidents on delete set null, blocked_by uuid)`
- Produces (fonctions) :
  - `public.is_owner() returns boolean` — `exists (select 1 from public.app_owner where user_id = auth.uid())` ; grant `authenticated`.
  - `public.server_ips() returns setof inet` (interne, sans grant) — IP de `auth.sessions` des sessions dont `approved_sessions.pass_id is not null`.
  - `public.is_ip_blocked(p_ip inet) returns boolean` (interne) — ligne `blocked_ips` avec `until is null or until > now()`.
  - `public.check_server_secret(p_secret text) returns void` (interne) — compare `encode(extensions.digest(p_secret,'sha256'),'hex')` au secret Vault `login_pass_secret_sha256` ; sinon `raise exception 'secret' using errcode = '42501'`.
  - `public.issue_login_pass(p_secret text, p_via text, p_email text, p_auth_code text, p_ip inet, p_country text, p_city text, p_user_agent text) returns text` — grant `anon, authenticated`. Retourne `'ok'`, `'blocked_ip'` (IP bloquée : aucun laissez-passer), ou `'unknown'` (aucun compte). Compte trouvé par `p_email` (insensible à la casse) ou, si `p_auth_code` est fourni, par `auth.flow_state.auth_code`. `expires_at = now() + interval '60 seconds'`.
  - `public.report_app_refusal(p_secret text, p_email text, p_auth_code text) returns void` — grant `anon, authenticated` ; insère `app_refusals` pour le compte trouvé de la même façon (silencieux si introuvable).
  - `public.is_ip_blocked_for_server(p_secret text, p_ip inet) returns boolean` — grant `anon, authenticated` ; utilisé par `src/proxy.ts`.
- Migration : amorçage `insert into public.app_owner select id from auth.users where email = 'ysinaynp34@gmail.com' on conflict do nothing` ; extensions `dblink`, `pg_cron`, `pg_net` dans `extensions` (`create extension if not exists`) ; **toutes les sessions existantes** insérées dans `approved_sessions` avec `pass_id` null.
- `supabase/seed.sql` (local et CI seulement) : secret Vault `login_pass_secret_sha256` = sha256 de `local-login-pass-secret` ; rien d'autre pour l'instant (la tâche 2 y ajoute le rôle d'écriture).

- [ ] **Step 1 : écrire les tests qui échouent** (`tests/integration/login-pass.test.ts`) :
  - `issue_login_pass refuses a wrong secret` → erreur code `42501`.
  - `issue_login_pass returns "unknown" for an address with no account`.
  - `issue_login_pass returns "ok" and stores a pass expiring in 60 s` (lecture par `serviceClient()` : `expires_at - created_at` = 60 s, `consumed_at` null, `via` = `"test"`).
  - `issue_login_pass returns "blocked_ip" when the IP is blocked` (insérer `blocked_ips` par service) et ne stocke rien.
  - `is_owner is false for a fresh account` (client authentifié).
  - `authenticated cannot read login_passes, security_incidents, blocked_ips` (select → 0 ligne ou erreur de permission).
  - `existing sessions are approved by the migration` : remplacé par un test SQL dans la tâche 2 (la migration tourne avant les tests).
- [ ] **Step 2 : lancer** `yarn test:integration tests/integration/login-pass.test.ts` → échec (fonction introuvable).
- [ ] **Step 3 : écrire la migration et le seed**, puis `supabase db reset && docker restart supabase_kong_boardmate`.
- [ ] **Step 4 : régénérer les types** (`supabase gen types typescript --local > src/lib/supabase/database.types.ts`) et relancer → PASS.
- [ ] **Step 5 : écrire le script de retour** (`…-rollback.sql`, rejouable : `drop … if exists` dans l'ordre inverse, y compris les tâches suivantes au fil de l'eau ; en tête : « désactiver d'abord le crochet via l'API de gestion »).
- [ ] **Step 6 : commit** `feat(auth): schéma du laissez-passer, du journal et des incidents`.

---

### Task 2 : le crochet `login_gate`, branché en local, et les tests qui se connectent

**Files :**
- Create : `supabase/migrations/20261213130000_login_gate_hook.sql`
- Modify : `supabase/seed.sql`, `supabase/config.toml` (section `[auth.hook.custom_access_token]` : `enabled = true`, `uri = "pg-functions://postgres/public/login_gate"`)
- Modify : `tests/integration/client.ts` (+ les 4 autres appels à `signInWithPassword` dans `tests/`)
- Create : `tests/integration/login-gate.test.ts`
- Create : `scripts/check-login-gate.sh` (contrôle CI) ; Modify : le workflow d'intégration existant pour l'appeler

**Interfaces :**
- Consumes : tâche 1 (tables, `is_ip_blocked`, `server_ips`).
- Produces :
  - `public.login_gate(event jsonb) returns jsonb` — grant `execute` à `supabase_auth_admin` seulement ; `supabase_auth_admin` reçoit `select/insert/update` sur `login_passes`, `approved_sessions`, `account_events`, `security_incidents`, et `select` sur `blocked_ips`, `app_owner`.
  - Rôle `bm_incident_writer` (`login`, mot de passe posé **hors migration** : seed en local, à la main en dev/prod) avec `usage` sur le schéma `public`, `insert` sur `security_incidents`, `usage` sur sa séquence, et une politique `for insert to bm_incident_writer with check (true)` sur `security_incidents` ; rien d'autre.
  - `public.write_incident_autonomously(p_row jsonb) returns void` (interne) — `extensions.dblink_exec` avec la DSN `host=<host(inet_server_addr()), sinon localhost> dbname=postgres user=bm_incident_writer password=<Vault incident_writer_password>`.
  - Helper de test : `depositLoginPass(email: string): Promise<void>` dans `tests/integration/client.ts` (appelle `issue_login_pass` avec `"local-login-pass-secret"`, `via: "test"`, IP `127.0.0.1`, pays `FR`). `createTestUser` l'appelle avant `signInWithPassword`.
- Algorithme du crochet (ordre exact) :
  1. `v_sid := event->'claims'->>'session_id'`, `v_uid := event->>'user_id'`, `v_sess := ligne auth.sessions`.
  2. Si `v_sid` dans `approved_sessions` → renvoyer `{"claims": event->'claims'}`.
  3. Si `public.is_ip_blocked(v_sess.ip)` et `v_sess.ip` n'est pas dans `server_ips()` → incident `blocked_ip_login` par `write_incident_autonomously`, refus.
  4. Laissez-passer non consommé, non expiré, le plus récent pour `v_uid` → le marquer consommé (`consumed_at`, `session_id`), insérer `approved_sessions(pass_id)`, insérer `account_events(kind 'login', ip/pays/ville/appareil du laissez-passer, session_id)`, et si `country is distinct from 'FR'` et `country is not null` → insérer `security_incidents(kind 'foreign_login')` **directement** (la transaction est validée). Renvoyer les claims.
  5. Sinon → incident `out_of_app_login` (ip et user-agent de `v_sess`, `auth_method`, email de `auth.users`) par `write_incident_autonomously`, refus.
  - Refus = `{"error": {"http_code": 403, "message": "Connexion refusée"}}`.

- [ ] **Step 1 : tests qui échouent** (`tests/integration/login-gate.test.ts`, en appelant l'API GoTrue locale directement comme un intrus) :
  - `password sign-in without a pass is refused with 403 "Connexion refusée"` et aucune ligne `auth.sessions` pour ce compte.
  - `the refusal leaves an out_of_app_login incident with ip and user agent` (envoyer `User-Agent: intrus-test`).
  - `password sign-in with a pass succeeds, consumes the pass and writes a login event` (`account_events.kind = 'login'`, `country = 'FR'`).
  - `a pass is single-use` : deux connexions successives, la seconde refusée.
  - `an expired pass does not let a session through` (laissez-passer avec `expires_at` mis dans le passé par service).
  - `refreshing an approved session works` (`refreshSession` avec le refresh token).
  - `a pass with a foreign country lets the session through and records a foreign_login incident` (pays `"DE"`).
  - `a blocked IP is refused with a blocked_ip_login incident` : GoTrue local retient l'IP de l'en-tête `X-Forwarded-For` (vérifié le 2026-12-13) ; bloquer `203.0.113.7` par service et se connecter (avec laissez-passer) en envoyant `X-Forwarded-For: 203.0.113.7` → 403, incident `blocked_ip_login` avec cette IP. Toutes les IP de test sont dans `203.0.113.0/24` (jamais `127.0.0.1`).
  - `sessions that existed before the migration are approved` : la migration appelle `public.approve_existing_sessions()` (interne, idempotente) ; test : session créée avec laissez-passer, sa ligne `approved_sessions` supprimée par service, appel de `approve_existing_sessions()` par service, puis `refreshSession` → accepté.
- [ ] **Step 2 : lancer** → échec.
- [ ] **Step 3 : implémenter** migration, seed (`create role`/`alter role bm_incident_writer password 'local-incident-writer'` + secret Vault `incident_writer_password`), `config.toml`, `depositLoginPass`, et passer les 5 appels à `signInWithPassword` des tests par `depositLoginPass`. `supabase stop && supabase start`, `docker restart supabase_kong_boardmate`.
- [ ] **Step 4 : lancer toute l'intégration** `yarn test:integration` → tout PASS (les anciennes suites comprises).
- [ ] **Step 5 : contrôle CI** `scripts/check-login-gate.sh` : échoue si `config.toml` n'a pas le bloc activé sur `public/login_gate`, ou si `select to_regprocedure('public.login_gate(jsonb)')` est null sur la base locale. L'ajouter au workflow d'intégration (PR → label `configuration`).
- [ ] **Step 6 : commit** `feat(auth): crochet login_gate — refus des sessions hors appli`.

---

### Task 3 : réaction différée, notification, purge

**Files :**
- Create : `supabase/migrations/20261213140000_security_reaction.sql`
- Test : `tests/integration/security-reaction.test.ts`

**Interfaces :**
- Consumes : tâches 1–2.
- Produces :
  - `public.process_security_incidents() returns integer` (interne ; tâche `pg_cron` `'security-incidents'`, `'* * * * *'`) — traite les incidents `processed_at is null` et `occurred_at < now() - interval '45 seconds'`, renvoie leur nombre.
    - `out_of_app_login` : s'il existe `app_refusals` du même `user_id` à ±60 s → `kind := 'internal_refusal'`, aucune action. Sinon : si le compte n'est pas le propriétaire → `auth.users.banned_until = 'infinity'`, suppression de ses `auth.sessions` (et `auth.refresh_tokens` liés), `account_events('account_blocked', detail {"by":"auto","incident_id":…})` ; dans tous les cas, si l'IP n'est pas dans `server_ips()` → `blocked_ips` (`reason 'auto'`, `incident_id`). `actions_taken` liste ce qui a été fait (`'account_blocked'`, `'sessions_closed'`, `'ip_blocked'`).
    - Tous types : si les secrets Vault `security_notify_url` et `security_notify_secret` existent → `net.http_post(url, body {"incident_id": id}, headers {"Authorization": "Bearer <secret>"})`, `notified_at := now()`.
    - `processed_at := now()`.
  - `public.purge_security_history() returns void` (tâche `pg_cron` `'security-purge'`, `'17 3 * * *'`) — supprime ce qui a plus d'un an dans `account_events`, `security_incidents`, `login_passes`, `app_refusals` (pas `blocked_ips`).
- [ ] **Step 1 : tests qui échouent** (insérer les incidents par service avec `occurred_at` antidaté, puis `rpc('process_security_incidents')` par service) :
  - `out-of-app incident bans the account, closes its sessions and blocks the IP`.
  - `a matching app refusal turns it into internal_refusal with no action` (Review Focus 4).
  - `the owner is never banned and keeps sessions; the IP is still blocked` (Review Focus 5 ; insérer le compte de test dans `app_owner` puis l'en retirer en `finally`).
  - `an IP seen on a pass-approved session is never blocked`.
  - `without notify secrets no pg_net request is queued` (`net.http_request_queue` vide).
  - `with notify secrets a request is queued to the URL` (poser les secrets Vault dans le test, les retirer en `finally`).
  - `purge removes rows older than a year and keeps blocked IPs`.
- [ ] **Step 2 : lancer** → échec. **Step 3 : implémenter**, `supabase db reset`. **Step 4 : PASS.**
- [ ] **Step 5 : commit** `feat(auth): réaction différée aux incidents et purge annuelle`.

---

### Task 4 : côté serveur — origine du client, dépôt du laissez-passer, IP bloquées

**Files :**
- Create : `src/lib/auth/client-origin.ts` (+ `client-origin.test.ts`)
- Create : `src/lib/auth/login-pass.ts` (`"server-only"`)
- Modify : `src/lib/auth/actions.ts`, `src/app/auth/callback/route.ts`, `src/lib/auth/email-change.ts`, `src/lib/supabase/proxy.ts`
- Create : `src/app/acces-bloque/page.tsx`
- Test : `tests/integration/login-pass-server.test.ts`, `tests/e2e/login.spec.ts` (ajout), `tests/e2e/account-email.spec.ts` (inchangé, doit rester vert)

**Interfaces :**
- Produces :
  - `clientOrigin(h: Headers): { ip: string | null; country: string | null; city: string | null; userAgent: string | null }` — IP : 1er élément de `x-forwarded-for`, sinon `x-real-ip` ; pays : `x-vercel-ip-country` ; ville : `decodeURIComponent(x-vercel-ip-city)` ; en local sans en-têtes Vercel → pays `null`, ville `null`.
  - `depositLoginPass(input: { via: "otp" | "link" | "email_change"; email?: string; authCode?: string }): Promise<"ok" | "blocked_ip" | "unknown">` — lit `LOGIN_PASS_SECRET` (absent → exception explicite), appelle `issue_login_pass`.
  - `reportAppRefusal(input: { email?: string; authCode?: string }): Promise<void>`.
  - `isIpBlocked(ip: string | null): Promise<boolean>` — cache mémoire 60 s par IP.
- Règles :
  - `verifyOtp` (connexion) : dépôt juste avant ; `"blocked_ip"` → redirection `/acces-bloque` sans appeler `verifyOtp`. Si `verifyOtp` renvoie 403 → `reportAppRefusal`, message utilisateur existant « code invalide » inchangé.
  - Lien e-mail : dépôt avec `authCode = code` avant `exchangeCodeForSession` ; refus → `reportAppRefusal` puis `/login?error=link`.
  - Changement d'adresse : dépôt avant **chaque** `verifyOtp` `email_change` (le premier code n'ouvre pas de session ; son laissez-passer expire seul).
  - `src/lib/supabase/proxy.ts` : avant le reste, `isIpBlocked(clientOrigin(req.headers).ip)` → réécriture vers `/acces-bloque` (la page elle-même et les fichiers statiques exclus).
  - Page `/acces-bloque` : « Accès bloqué. Si tu penses que c'est une erreur, contacte l'administrateur de Boardmate. »
- [ ] **Step 1 : tests unitaires qui échouent** `client-origin.test.ts` : en-têtes Vercel complets → valeurs ; `x-vercel-ip-city: "Saint-%C3%89tienne"` → `"Saint-Étienne"` ; `x-forwarded-for: "1.2.3.4, 10.0.0.1"` → `"1.2.3.4"` ; aucun en-tête → tout `null`.
- [ ] **Step 2 : tests d'intégration qui échouent** `login-pass-server.test.ts` (appellent les fonctions serveur avec `LOGIN_PASS_SECRET=local-login-pass-secret`) : dépôt OK ; `"blocked_ip"` ; `reportAppRefusal` insère `app_refusals`. **Review Focus 3** : `a pass deposited for a wrong code expires and does not let a later direct sign-in through` (dépôt, attendre l'expiration simulée en antidatant `expires_at`, connexion directe → 403).
- [ ] **Step 3 : implémenter** ; ajouter `LOGIN_PASS_SECRET=local-login-pass-secret` à la config locale des tests et de l'e2e (fichier d'env de test existant ou `playwright.config.ts` `webServer.env` — CI : variable du workflow ; label `configuration`).
- [ ] **Step 4 : e2e** — `login.spec.ts` : `login through the app still works with the gate on` (déjà couvert par `auth.setup.ts`) et **Review Focus 2** : `account-email.spec.ts` existant doit rester vert sans modification. Lancer `yarn test:e2e`.
- [ ] **Step 5 : commit** `feat(auth): laissez-passer déposé par le serveur et IP bloquées`.

---

### Task 5 : route de notification et e-mail

**Files :**
- Create : `src/app/api/security/notify/route.ts`, `src/lib/security/alert-email.ts` (+ `.test.ts`)
- Modify : `package.json` (`nodemailer`, `@types/nodemailer`), `supabase/config.toml` (`[inbucket] smtp_port = 54325`)
- Test : `tests/integration/security-notify.test.ts`

**Interfaces :**
- Route `POST /api/security/notify`, corps `{"incident_id": number}`, en-tête `Authorization: Bearer <SECURITY_NOTIFY_SECRET>` (comparaison à temps constant ; sinon 401). Lit l'incident et l'adresse du propriétaire via une RPC `public.incident_for_notification(p_secret text, p_incident_id bigint) returns jsonb` (ajoutée à la migration de la tâche 3 par un nouveau fichier `20261213150000_incident_notification.sql`, protégée par `check_server_secret`).
- Envoi SMTP : `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` ; en local Mailpit `127.0.0.1:54325` sans authentification.
- `alertEmail(incident): { subject: string; text: string; html: string }` — sujets exacts :
  - `out_of_app_login` : « Boardmate — connexion hors de l'appli bloquée »
  - `blocked_ip_login` : « Boardmate — tentative depuis une IP bloquée »
  - `foreign_login` : « Boardmate — connexion depuis l'étranger »
  - `internal_refusal` : « Boardmate — connexion refusée par erreur »
  - corps : date (Europe/Paris), compte visé, IP, pays/ville si connus, appareil, actions prises, lien `${NEXT_PUBLIC_SITE_URL}/admin/incidents/<id>`.
- [ ] **Step 1 : tests unitaires** `alert-email.test.ts` : un sujet par type ; le lien contient l'id ; IP absente → « IP inconnue ».
- [ ] **Step 2 : test d'intégration** `security-notify.test.ts` : mauvais secret → 401 ; bon secret → un e-mail dans Mailpit à l'adresse du propriétaire (compte de test placé dans `app_owner`), sujet attendu.
- [ ] **Step 3 : implémenter, PASS, commit** `feat(security): e-mail d'alerte au propriétaire`.

---

### Task 6 : journal du compte dans « Mon compte »

**Files :**
- Create : `supabase/migrations/20261213160000_account_events.sql`
- Modify : `src/lib/supabase/repositories/account.ts`, `src/lib/domain/account.ts`
- Create : `src/app/account/_components/JournalSection.tsx` ; Modify : `src/app/account/page.tsx`
- Test : `tests/integration/account-events.test.ts`, `tests/e2e/account.spec.ts` (ajout)

**Interfaces :**
- Migration :
  - `revoke_my_session` et `revoke_my_mcp_connection` (lot 1) recréées pour insérer `account_events` (`session_revoked` avec `detail {"by":"self"}` ; `mcp_revoked`).
  - Déclencheur `after update of email on auth.users` → `email_changed` (`detail {"from":…,"to":…}`).
  - Insertion `mcp_connected` à l'endroit où le flux OAuth du connecteur crée le premier jeton (fonction de `20261207130000_mcp_oauth_store.sql` concernée, recréée).
  - `public.my_account_events(p_limit integer default 100) returns table (id bigint, occurred_at timestamptz, kind text, country text, city text, user_agent text, detail jsonb)` — sans IP ; refus connecteur ; grant `authenticated`.
- Repository : `listMyEvents(): Promise<AccountEvent[]>` ; `AccountEvent = { id: number; at: Date; kind: AccountEventKind; country: string | null; city: string | null; device: string; detail: Record<string, unknown> }` (`device` via `deviceLabel` existant).
- Libellés exacts : `login` « Connexion », `email_changed` « Adresse modifiée », `session_revoked` « Appareil déconnecté » (+ « par l'administrateur » si `detail.by = 'owner'`), `mcp_connected` « Claude connecté », `mcp_revoked` « Connexion Claude révoquée », `account_blocked` « Compte bloqué », `account_unblocked` « Compte débloqué ». Lieu affiché : « Ville, Pays » ou « Lieu inconnu ».
- [ ] **Step 1 : tests d'intégration qui échouent** : une connexion produit `login` ; `revoke_my_session` produit `session_revoked` ; un changement d'adresse (par service) produit `email_changed` ; `my_account_events` ne renvoie pas les événements d'un autre compte et n'a pas de colonne `ip`.
- [ ] **Step 2 : implémenter, PASS.**
- [ ] **Step 3 : e2e** `account.spec.ts` : `journal lists the current sign-in` (section « Journal » visible, première ligne « Connexion »).
- [ ] **Step 4 : commit** `feat(account): journal du compte`.

---

### Task 7 : Administration › Connexions (propriétaire)

**Files :**
- Create : `supabase/migrations/20261213170000_owner_connections.sql`
- Create : `src/lib/supabase/repositories/owner.ts`, `src/app/admin/connexions/page.tsx`, `src/app/admin/connexions/_components/*`
- Modify : `src/app/admin/page.tsx` (liens visibles si `is_owner()`)
- Test : `tests/integration/owner-connections.test.ts`, `tests/e2e/admin-connexions.spec.ts`

**Interfaces :**
- RPC (chacune : refus connecteur, puis `if not public.is_owner() then raise exception 'owner' using errcode = 'BMOWN'`) :
  - `owner_sessions() returns table (session_id uuid, user_id uuid, email text, created_at timestamptz, last_active_at timestamptz, user_agent text, ip inet, ip_verified boolean, country text, city text, banned_until timestamptz)` — IP, pays, ville du laissez-passer ; à défaut IP de `auth.sessions` avec `ip_verified = false`.
  - `owner_revoke_session(p_session_id uuid) returns void` — `BMNOF` si introuvable ; événement `session_revoked` `{"by":"owner"}` sur le compte concerné.
  - `owner_revoke_all_sessions(p_user_id uuid) returns integer`.
  - `owner_block_account(p_user_id uuid, p_until timestamptz) returns void` — `BMOWB` si `p_user_id` est le propriétaire ; `p_until` doit être `now()+1h`, `+24h`, `+7j` (± 1 min) ou `'infinity'`, sinon `22023` ; ferme ses sessions ; événement `account_blocked` `{"by":"owner","until":…}`.
  - `owner_unblock_account(p_user_id uuid) returns void` — `banned_until = null` ; événement `account_unblocked`.
- Page : liste groupée par compte (compte, puis ses sessions : appareil, IP + « non vérifiée » si besoin, lieu, ouverture, dernière activité) ; boutons « Déconnecter », « Tout déconnecter », « Bloquer… » (choix 1 h / 24 h / 7 jours / Jusqu'au déblocage, confirmation `useConfirm`), « Débloquer » si bloqué. Aucun bouton de blocage sur la carte du propriétaire. Compte non propriétaire → `notFound()`.
- [ ] **Step 1 : tests d'intégration qui échouent** : un admin non propriétaire reçoit `BMOWN` sur chaque RPC ; le propriétaire voit les sessions de tous ; `owner_block_account` sur soi → `BMOWB` ; durée hors liste → `22023` ; un compte bloqué 1 h est refusé à la connexion avec laissez-passer (GoTrue `user_banned`) puis accepté après `owner_unblock_account`.
- [ ] **Step 2 : implémenter, PASS.**
- [ ] **Step 3 : e2e** : un compte non propriétaire ne voit pas le lien et `/admin/connexions` répond 404 ; (propriétaire : compte de test inséré dans `app_owner` via service) bloquer puis débloquer un second compte de test.
- [ ] **Step 4 : commit** `feat(admin): page Connexions du propriétaire`.

---

### Task 8 : Administration › Incidents (propriétaire)

**Files :**
- Create : `supabase/migrations/20261213180000_owner_incidents.sql`
- Create : `src/app/admin/incidents/page.tsx`, `src/app/admin/incidents/[id]/page.tsx`, `_components/*` ; Modify : `src/lib/supabase/repositories/owner.ts`
- Test : `tests/integration/owner-incidents.test.ts`, `tests/e2e/admin-incidents.spec.ts`

**Interfaces :**
- RPC (mêmes gardes) :
  - `owner_incidents(p_limit integer default 200) returns setof public.security_incidents` (plus récents d'abord).
  - `owner_incident(p_id bigint) returns jsonb` — `{incident, events: account_events du compte de occurred_at - 24 h à occurred_at + 24 h, audit: audit_log où actor_id = user_id sur la même fenêtre, account: {email, banned_until}, ip_blocked: boolean}` ; `BMNOF` si introuvable.
  - `owner_mark_incident_handled(p_id bigint) returns void`.
  - `owner_block_ip(p_ip inet, p_until timestamptz, p_incident_id bigint) returns void` — `BMSRV` si `p_ip` est dans `server_ips()` ; mêmes durées que les comptes.
  - `owner_unblock_ip(p_ip inet) returns void`.
- Libellés de type : `out_of_app_login` « Connexion hors de l'appli », `blocked_ip_login` « Tentative depuis une IP bloquée », `foreign_login` « Connexion depuis l'étranger », `internal_refusal` « Refus interne ». État : « À traiter » / « Traité ».
- Fiche : l'incident, actions prises, puis « Journal du compte » et « Modifications » (réutiliser le rendu de ligne de `src/app/admin/history/_components`), boutons « Marquer traité », « Bloquer le compte… » / « Débloquer le compte » (masqués pour le propriétaire), « Bloquer l'IP… » / « Débloquer l'IP », lien « Voir ses sessions » → `/admin/connexions#<user_id>`.
- [ ] **Step 1 : tests d'intégration qui échouent** : `BMOWN` pour un non-propriétaire ; `owner_incident` renvoie les événements et l'audit de la fenêtre seulement ; `owner_block_ip` sur une IP serveur → `BMSRV` ; bloquer puis débloquer une IP met à jour `blocked_ips`.
- [ ] **Step 2 : implémenter, PASS.**
- [ ] **Step 3 : e2e** : un incident inséré par service apparaît « À traiter », la fiche s'ouvre depuis l'URL de l'e-mail, « Marquer traité » le passe en « Traité ».
- [ ] **Step 4 : commit** `feat(admin): page Incidents du propriétaire`.

---

### Task 9 : finitions, documentation, PR

- [ ] **Step 1 :** compléter le script de retour (tous les objets des tâches 1–8, tâches `pg_cron` désinscrites) et l'essayer en local : `psql -f …-rollback.sql` puis `supabase db reset` vert.
- [ ] **Step 2 :** couverture : `yarn test:coverage` à 100 % comme le reste du dépôt (exclure seulement ce que le lot 1 excluait pour les mêmes raisons, avec commentaire).
- [ ] **Step 3 :** `yarn lint`, `yarn typecheck`, `yarn test`, `yarn test:integration`, `yarn test:e2e` → verts ; captures des trois écrans (Journal, Connexions, Incidents) avec `capture.sh --depot /tmp/wt15 --construire`.
- [ ] **Step 4 :** PR selon `docs/CONVENTIONS.md` §8, drapeau CI/CD en première ligne, label `configuration`, section « Mise en prod » listant dans l'ordre les accords à demander : (1) secrets Vercel `LOGIN_PASS_SECRET`, `SECURITY_NOTIFY_SECRET`, `SMTP_*` ; (2) Vault dev puis prod : `login_pass_secret_sha256`, `incident_writer_password` (+ `alter role`), et en prod seulement `security_notify_url` / `security_notify_secret` ; (3) migrations dev ; (4) crochet branché en dev via l'API de gestion, essai complet ; (5) au merge : migrations prod puis crochet prod ; procédure de retour : désactiver le crochet (`PATCH /v1/projects/<ref>/config/auth` `hook_custom_access_token_enabled=false`).
