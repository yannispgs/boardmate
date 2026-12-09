# Connecteur Claude — jetons propres à Boardmate : plan de mise en œuvre

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objectif :** Boardmate devient son propre serveur d'autorisation OAuth pour `/api/mcp`. Le jeton remis à Claude n'ouvre que le connecteur ; aucune session Supabase ne quitte le serveur.

**Architecture :**
- **Clients, codes et jetons** : dans trois tables illisibles par l'API. On n'y accède que par des fonctions SQL `security definer`, qui hachent tout avec pgcrypto.
- **Routes Next** : elles exposent les métadonnées OAuth, l'inscription, l'échange de jetons et la page d'autorisation.
- **`/api/mcp`** :
  - il résout le jeton Boardmate vers un compte ;
  - il signe un jeton Supabase interne de 5 minutes, en ES256, avec la revendication `mcp: true` ;
  - il lit la base avec ce jeton, sous les règles d'accès du compte, que la base restreint à la lecture.

**Tech :** Next 16 (App Router, server actions), Supabase (Postgres 17, pgcrypto dans le schéma `extensions`), `mcp-handler`, `node:crypto` (aucune nouvelle dépendance), Vitest (unitaires et intégration sur la vraie base), Playwright.

**Spécification :** `docs/superpowers/specs/2026-12-07-mcp-jetons-boardmate-design.md`

**Branche :** `feat/mcp-server` (PR #236), worktree `/tmp/wt11`.

## Contraintes globales

- **Durées de vie :**
  - code d'autorisation : **60 s**, usage unique ;
  - jeton d'accès : **3 600 s** ;
  - jeton de renouvellement : **30 jours**, avec rotation à chaque usage. Un jeton déjà utilisé qui revient révoque toute sa lignée ;
  - jeton interne : **300 s**.
- **Stockage** : codes et jetons seulement hachés, en SHA-256 hex via `extensions.digest`. Jamais en clair en base, jamais dans les journaux.
- **Préfixes** des jetons, générés par 32 octets aléatoires encodés en base64url : `bm_code_`, `bm_at_`, `bm_rt_`.
- **PKCE** : `S256` obligatoire ; `plain` est refusé.
- **Inscription automatique (DCR)** : ouverte, avec ces limites :
  - `client_name` de 1 à 100 caractères ;
  - de 1 à 5 `redirect_uris`, chacune de 500 caractères au plus ;
  - schéma `https:`, ou `http:` seulement vers `localhost` ou `127.0.0.1` ;
  - pas de fragment ;
  - au plus **1 000** clients en tout.
- **Pas de secret client** : `token_endpoint_auth_method` vaut `none`.
- **Jeton interne :**
  - en-tête `{alg:"ES256", typ:"JWT", kid}` ;
  - revendications `{iss:"boardmate-mcp", sub, role:"authenticated", aud:"authenticated", iat, exp, mcp:true}` ;
  - clé privée JWK lue dans `process.env.MCP_SIGNING_KEY`, sous forme de chaîne JSON qui contient `kid`.
- **Lecture seule en base** : `is_connector_call()` devient `coalesce((auth.jwt() ->> 'mcp')::boolean, false)`. Le reste de la migration `20261207120000_mcp_read_only.sql` ne change pas, et `mcp.use` est toujours exigé.
- **Textes de la page d'autorisation** : ceux de la page actuelle (`src/app/oauth/consent/page.tsx`), sans changement.
- **Conventions** :
  - `docs/CONVENTIONS.md` §11 : on ne simule jamais le client Supabase ; les tests SQL tournent sur la vraie base ;
  - les migrations sont rejouables et accordent leurs droits explicitement (`revoke … from public` puis `grant`) ;
  - aucun doublon de code.

## Points d'attention pour la relecture

1. **`redirect_uri` qui a déjà une query string** (`https://x/cb?a=1`) : `code` et `state` s'ajoutent sans écraser `a=1`. Le test est dans la tâche 4.
2. **Le même code échangé deux fois en même temps** : un seul échange réussit, l'autre reçoit `invalid_grant`. Le test est dans la tâche 1.
3. **`state` absent, ou avec des caractères spéciaux** : s'il est absent, aucun `state=` dans la redirection ; sinon il est encodé et renvoyé à l'identique. Le test est dans la tâche 4.
4. **Ouvrir l'autorisation en étant déconnecté** : la connexion ramène sur `/oauth/authorize` avec toute la query (PKCE compris). Le test est dans la tâche 5.
5. **Nom de client hostile** (HTML, 100 caractères) : il s'affiche comme du texte, sans casser la carte. Le test est dans la tâche 4.

---

### Task 1: stockage OAuth en base (tables et fonctions)

**Fichiers :**
- Créer `supabase/migrations/20261207130000_mcp_oauth_store.sql`.
- Modifier `src/lib/supabase/database.types.ts` (régénéré ; ajouter seulement les lignes nouvelles, comme d'habitude).
- Tester dans `tests/integration/mcp-oauth-store.test.ts`.

**Interfaces produites** (fonctions RPC, `security definer`, `search_path` `public, extensions, pg_temp`) :
- `mcp_register_client(p_name text, p_redirect_uris text[]) returns uuid` :
  - accordée à `anon` et `authenticated` ;
  - erreur `invalid_client_metadata` si les limites ne sont pas respectées ;
  - erreur `too_many_clients` au-delà de 1 000 clients.
- `mcp_client(p_client_id uuid, p_redirect_uri text) returns table(name text)` :
  - accordée à `anon` et `authenticated` ;
  - zéro ligne si le client est inconnu ou si l'adresse n'est pas exactement l'une des siennes.
- `mcp_issue_code(p_client_id uuid, p_redirect_uri text, p_code_challenge text) returns text` :
  - réservée à `authenticated` ;
  - exige `has_permission('mcp.use')` et un client et une adresse valides, sinon erreur `access_denied` ;
  - le `challenge` est en base64url de 43 caractères ;
  - renvoie `bm_code_…`.
- `mcp_exchange_code(p_code text, p_verifier text, p_client_id uuid, p_redirect_uri text) returns table(access_token text, refresh_token text, expires_in int)` :
  - accordée à `anon` ;
  - erreur `invalid_grant` pour tout échec : code inconnu, expiré, déjà utilisé, autre client, autre adresse, ou PKCE faux.
- `mcp_refresh(p_refresh_token text, p_client_id uuid)` : même type de retour ; `invalid_grant` si le jeton n'est pas valide ; un jeton déjà utilisé révoque toute la lignée.
- `mcp_resolve_token(p_access_token text) returns uuid` :
  - accordée à `anon` ;
  - renvoie `user_id` si le jeton est valide, `null` sinon.

**Tables :**
- `mcp_clients (id uuid pk, name, redirect_uris text[], created_at)`.
- `mcp_codes (hash text pk, client_id, user_id → auth.users on delete cascade, redirect_uri, code_challenge, expires_at, used_at)`.
- `mcp_tokens (hash text pk, kind 'access'|'refresh', family uuid, client_id, user_id → auth.users on delete cascade, expires_at, used_at, revoked_at)`.
- Pour les trois : RLS activée, aucune règle, `revoke all … from anon, authenticated`.

- [ ] **Étape 1 : écrire les tests qui échouent.**

  Les tests vivent dans `tests/integration/mcp-oauth-store.test.ts`. Ils passent par `anonClient()` et `authedClient()` de `tests/integration/client.ts`. Les comptes sont créés par `createTestUser()`, un administrateur et un compte sans droit.

  Un helper local `pkce()` renvoie `{ verifier, challenge }`, où `challenge = sha256(verifier)` en base64url.

  | Test | Assertion |
  |---|---|
  | `registers a client and refuses bad metadata` | `ftp://x`, `http://evil.com/cb`, `https://x/cb#f`, 6 URI ou un nom vide → `error.message` contient `invalid_client_metadata` ; `["https://claude.ai/api/mcp/auth_callback","http://localhost:8765/callback"]` → un uuid |
  | `finds a client only with one of its own redirect URIs` | `mcp_client(id, "https://claude.ai/api/mcp/auth_callback")` → `[{name}]` ; `mcp_client(id, "https://claude.ai/api/mcp/auth_callback/x")` → `[]` |
  | `issues a code only to an account holding mcp.use` | compte sans droit → `access_denied` ; administrateur → commence par `bm_code_` |
  | `trades a code once, with the right verifier` | mauvais verifier → `invalid_grant` ; bon → `access_token` commence par `bm_at_`, `refresh_token` par `bm_rt_`, `expires_in` vaut 3600 ; second échange → `invalid_grant` |
  | `lets only one of two simultaneous trades through` | `Promise.all` de deux `mcp_exchange_code` identiques → exactement 1 réussite et 1 `invalid_grant` |
  | `refuses a code for another client or another redirect URI` | `invalid_grant` |
  | `refuses an expired code` | passer `expires_at` dans le passé par `serviceClient()` → `invalid_grant` |
  | `resolves an access token to its account, and nothing else` | `mcp_resolve_token(at)` → l'id de l'administrateur ; `"bm_at_nope"` → `null` ; jeton expiré → `null` |
  | `rotates the refresh token and burns the family on reuse` | `mcp_refresh(rt1)` → `rt2` ; `mcp_refresh(rt1)` à nouveau → `invalid_grant`, puis `mcp_refresh(rt2)` → `invalid_grant` et `mcp_resolve_token(at2)` → `null` |
  | `keeps the tables out of reach` | `anonClient().from("mcp_tokens").select()` et `authedClient(admin).from("mcp_codes").select()` → erreur ou `[]` |
  | `stores no token in clear` | `serviceClient().from("mcp_tokens").select("hash")` : aucun `hash` n'est égal au jeton |

  Nettoyage dans `afterAll` : supprimer les comptes (la suppression en cascade emporte codes et jetons) et les clients créés.

- [ ] **Étape 2 : lancer les tests.**

  Commande : `npx vitest run -c vitest.integration.config.ts tests/integration/mcp-oauth-store.test.ts`

  Attendu : échec, avec « Could not find the function public.mcp_register_client ».

- [ ] **Étape 3 : écrire la migration.**

  Elle est rejouable : `create table if not exists`, `create or replace`, `drop policy/trigger if exists`, puis les droits explicites.

  Hachage : `encode(extensions.digest(x, 'sha256'), 'hex')`.

  Génération : `prefix || translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_')`.

  Vérification PKCE :

  ```sql
  translate(rtrim(encode(extensions.digest(p_verifier, 'sha256'), 'base64'), '='), '+/', '-_') = code_challenge
  ```

  Usage unique : `update mcp_codes set used_at = now() where hash = … and used_at is null and expires_at > now() returning …`. La mise à jour atomique tranche le cas de deux échanges simultanés.

  Pour un renouvellement, le jeton de renouvellement est marqué `used_at`. S'il l'était déjà, tous les jetons de la même `family` passent en `revoked_at = now()`. L'ancien jeton d'accès de la lignée est révoqué lui aussi.

- [ ] **Étape 4 : appliquer et relancer.**

  Commandes : `supabase migration up --local`, puis la commande de l'étape 2.

  Attendu : tous les tests passent.

- [ ] **Étape 5 : régénérer les types.**

  Commande : `supabase gen types typescript --local > /tmp/types.ts`.

  Reporter les seules lignes nouvelles dans `database.types.ts`, puis lancer `npx tsc --noEmit`.

- [ ] **Étape 6 : commiter.**

  Message : `feat(mcp): OAuth store — clients, single-use codes, rotating tokens, hashed at rest`

### Task 2: jeton interne et lecture seule sur la revendication `mcp`

**Fichiers :**
- Créer `src/lib/mcp/internal-token.ts` et `src/lib/mcp/internal-token.test.ts`.
- Créer `supabase/signing_keys.json`.
- Modifier `supabase/config.toml` :
  - ajouter `signing_keys_path = "./signing_keys.json"` sous `[auth]` ;
  - supprimer la section `[auth.oauth_server]`.
- Modifier `supabase/migrations/20261207120000_mcp_read_only.sql` (corps de `is_connector_call` et commentaires) ;
- modifier `src/lib/mcp/verify-token.ts` ;
- modifier `tests/integration/mcp-access.test.ts` et `tests/integration/mcp-read-only.test.ts` ;
- remplacer `tests/integration/connector.ts`.
- Modifier `tests/integration/env.ts` pour exposer `signingKey`, lu dans `MCP_SIGNING_KEY` ou, à défaut, `JSON.stringify(require("supabase/signing_keys.json")[0])`.

**Interfaces :**
- Consommées : celles de la tâche 1 (`mcp_resolve_token` et les autres).
- Produites :
  - `signInternalToken(userId: string, now?: number): string` dans `internal-token.ts`. Elle lève `MCP_SIGNING_KEY manquante` si la variable est absente ;
  - `verifyToken(req, bearer)`, qui renvoie `AuthInfo` avec :
    - `token` : le **jeton interne** (le commentaire le dit ; c'est lui que `reposFor` passe à `userClient`) ;
    - `clientId: "boardmate"` ;
    - `expiresAt` : l'expiration du jeton interne ;
    - `extra: { userId }` ;
  - `connectorToken(accessToken: string): Promise<{ token: string; clientId: string }>` dans `tests/integration/connector.ts`. Elle enchaîne `mcp_register_client`, `mcp_issue_code` en tant que compte, puis `mcp_exchange_code`.

- [ ] **Étape 1 : préparer la clé locale.**

  Commande : `supabase gen signing-key --algorithm ES256`.

  Écrire la sortie dans `supabase/signing_keys.json`. Mettre `kid` à `"boardmate-local-dev"` et ne garder que cette clé.

  Puis `supabase stop && supabase start`. Le JWKS local (`/auth/v1/.well-known/jwks.json`) doit montrer ce `kid`.

  ⚠️ Cette clé est commitée et vaut pour le local et la CI seulement. Le dire en tête de la description de la PR.

- [ ] **Étape 2 : écrire le test unitaire qui échoue.**

  Fichier : `internal-token.test.ts`, avec une vraie paire de clés `generateKeyPairSync("ec", {namedCurve:"P-256"})` posée dans `process.env`.

  | Test | Assertion |
  |---|---|
  | `signs a 5-minute ES256 token for the account, marked mcp` | en-tête `{alg:"ES256",typ:"JWT",kid}` ; revendications `{iss:"boardmate-mcp",sub:"u1",role:"authenticated",aud:"authenticated",mcp:true}` ; `exp - iat === 300` ; `crypto.verify` avec la clé publique et `dsaEncoding:"ieee-p1363"` → `true` |
  | `refuses to sign without a key` | sans `MCP_SIGNING_KEY` → lève `MCP_SIGNING_KEY manquante` |

- [ ] **Étape 3 : implémenter `signInternalToken`.**

  Avec `createPrivateKey({ key: jwk, format: "jwk" })` et `sign("sha256", data, { key, dsaEncoding: "ieee-p1363" })`. La signature est encodée en base64url.

- [ ] **Étape 4 : écrire les tests d'intégration qui échouent.**

  `mcp-read-only.test.ts`, où le jeton du connecteur devient `signInternalToken(admin.id)` avec la clé locale :
  - garder les cas « lecture », « permissions de lecture seulement », « aucune écriture dans les tables », « aucun logo » et « aucune simulation » ;
  - adapter « mcp.use retiré » ;
  - remplacer « carries the OAuth client » par `marks the internal token, which the app's own token is not`.

  Nouveaux cas :

  | Test | Assertion |
  |---|---|
  | `a Boardmate token opens neither the database nor the Auth API` | avec `bm_at_…` : `GET /rest/v1/boardgames` → 401 ; `PUT /auth/v1/user {password}` → 401 ou 403 |
  | `stops starting and stopping a role simulation` | ajouter le cas `stop_role_simulation` → `Le connecteur Claude ne fait que lire` |

  Supprimer `lets no client register itself` : l'inscription Supabase n'existe plus.

  `mcp-access.test.ts`, qui vérifie qui passe `verifyToken`, avec de vrais jetons Boardmate obtenus par `connectorToken` :

  | Cas | Attendu |
  |---|---|
  | sans jeton | `undefined` |
  | `bm_at_nope` | `undefined` |
  | une session Supabase de l'appli | `undefined` (ce n'est plus un jeton accepté) |
  | compte avec `mcp.use` | `extra.userId` correct, et `token` est un JWT dont le `kid` vaut `"boardmate-local-dev"` |
  | administrateur | défini |
  | droit retiré | `undefined` |

- [ ] **Étape 5 : modifier la migration en lecture seule et `verifyToken`.**

  Dans la migration, `is_connector_call` utilise maintenant la revendication `mcp` (voir les contraintes globales). Appliquer avec `supabase db reset`.

  `verifyToken` :
  1. `anon.rpc("mcp_resolve_token")` ;
  2. `signInternalToken(userId)` ;
  3. `mayUseConnector(userClient(internal))`.

- [ ] **Étape 6 : lancer les tests.**

  Commandes : `npx vitest run src/lib/mcp`, puis `npx vitest run -c vitest.integration.config.ts tests/integration/mcp-*.test.ts`.

  Attendu : tout passe.

- [ ] **Étape 7 : commiter.**

  Message : `feat(mcp): read as the account through a 5-minute internal token; read-only keyed on the mcp claim`

### Task 3: routes OAuth (métadonnées, inscription, échange de jetons)

**Fichiers :**
- Créer `src/lib/mcp/oauth-params.ts` et `src/lib/mcp/oauth-params.test.ts`.
- Créer les routes :
  - `src/app/.well-known/oauth-authorization-server/route.ts` ;
  - `src/app/api/oauth/register/route.ts` ;
  - `src/app/api/oauth/token/route.ts`.
- Modifier `src/app/.well-known/oauth-protected-resource/route.ts` : `authServerUrls: [origin]`.
- Modifier `src/lib/supabase/proxy.ts` : ajouter à `PUBLIC_PATHS` `/.well-known/oauth-authorization-server`, `/api/oauth/register` et `/api/oauth/token`.
- Tester dans `tests/integration/mcp-oauth-routes.test.ts`. Il appelle les handlers exportés directement avec des `Request`, sur la vraie base.

**Interfaces :**
- Consommées : celles de la tâche 1.
- Produites :
  - `authorizationServerMetadata(origin: string)`, qui renvoie :
    - `issuer` : `origin` ;
    - `authorization_endpoint` : `${origin}/oauth/authorize` ;
    - `token_endpoint` : `${origin}/api/oauth/token` ;
    - `registration_endpoint` : `${origin}/api/oauth/register` ;
    - `response_types_supported: ["code"]` ;
    - `grant_types_supported: ["authorization_code","refresh_token"]` ;
    - `code_challenge_methods_supported: ["S256"]` ;
    - `token_endpoint_auth_methods_supported: ["none"]`.
  - `parseTokenRequest(form: URLSearchParams)`, qui renvoie une union discriminée :
    - `{grant:"authorization_code", code, verifier, clientId, redirectUri}` ;
    - `{grant:"refresh_token", refreshToken, clientId}` ;
    - `{error:"invalid_request"|"unsupported_grant_type"}`.
  - L'origine se lit avec `new URL(request.url).origin`.

- [ ] **Étape 1 : écrire les tests unitaires qui échouent** (`oauth-params.test.ts`).

  | Test | Assertion |
  |---|---|
  | metadata | toutes les URL partent de l'origine donnée |
  | `parseTokenRequest` | `grant_type` manquant → `invalid_request` ; `password` → `unsupported_grant_type` ; `authorization_code` sans `code_verifier` → `invalid_request` ; les deux formes valides se lisent correctement |

- [ ] **Étape 2 : écrire les tests d'intégration des routes qui échouent.**

  | Test | Assertion |
  |---|---|
  | `GET metadata` | 200, en JSON |
  | `POST register` | JSON `{client_name, redirect_uris}` → 201 `{client_id, client_name, redirect_uris, token_endpoint_auth_method:"none"}` ; métadonnées invalides → 400 `{error:"invalid_client_metadata"}` |
  | `POST token` | formulaire urlencoded → 200 `{access_token, token_type:"Bearer", expires_in:3600, refresh_token}`, avec en-tête `Cache-Control: no-store` ; mauvais code → 400 `{error:"invalid_grant"}` ; corps JSON → 400 `invalid_request` |

- [ ] **Étape 3 : implémenter.**

  Les routes passent par un client `anon`, avec `requirePublicEnv` et `createClient`, sans session. Elles traduisent l'erreur SQL dont le message porte le code OAuth en réponse `{error}`.

- [ ] **Étape 4 : lancer les tests.**

  Commandes : `npx vitest run src/lib/mcp`, puis `npx vitest run -c vitest.integration.config.ts tests/integration/mcp-oauth-routes.test.ts`.

  Attendu : tout passe.

- [ ] **Étape 5 : commiter.**

  Message : `feat(mcp): Boardmate's own OAuth endpoints — metadata, open registration, token`

### Task 4: page d'autorisation `/oauth/authorize`

**Fichiers :**
- Déplacer `src/app/oauth/consent/` vers `src/app/oauth/authorize/` (`page.tsx`, `actions.ts`).
- Créer `src/lib/mcp/redirect.ts` et `src/lib/mcp/redirect.test.ts`.

**Interfaces :**
- Consommées : `mcp_client` et `mcp_issue_code` (tâche 1) ; `mayUseConnector`.
- Produites : `clientRedirect(redirectUri: string, params: Record<string, string | undefined>): string`.
  - Elle ajoute les paramètres à la query existante.
  - Elle ignore les valeurs `undefined`.

- [ ] **Étape 1 : écrire les tests unitaires qui échouent** (`redirect.test.ts`).

  | Appel | Attendu |
  |---|---|
  | `clientRedirect("https://x/cb?a=1", {code:"c", state:"s t&u"})` | `"https://x/cb?a=1&code=c&state=s+t%26u"` |
  | `clientRedirect("https://x/cb", {error:"access_denied", state: undefined})` | `"https://x/cb?error=access_denied"` |

- [ ] **Étape 2 : implémenter `clientRedirect`** avec `URL` et `searchParams.set`.

- [ ] **Étape 3 : écrire la page et l'action.**

  Paramètres de la page : `response_type`, `client_id`, `redirect_uri`, `code_challenge`, `code_challenge_method` et `state`.

  Ordre de la page :
  1. Client ou adresse invalide, via `mcp_client` : carte « Cette demande n'est pas valide. Relance la connexion depuis Claude. », **sans redirection**.
  2. `response_type` différent de `code`, méthode différente de `S256` ou challenge invalide : la même carte, **sans redirection** (revue finale : l'inscription est ouverte, une redirection sans clic serait une redirection ouverte, RFC 9700 §4.11.2). Seule l'action du formulaire, après un clic, renvoie vers le client.
  3. Pas de `mcp.use` : le message actuel.
  4. Sinon, la carte actuelle avec `client.name`, l'e-mail du compte (`supabase.auth.getUser`) et `hostOf(redirect_uri)`. Elle est **toujours affichée**, et ses champs cachés reprennent tous les paramètres.

  L'action revérifie `mayUseConnector`.
  - Sur « Autoriser » : elle appelle `mcp_issue_code`, puis redirige avec `{code, state}`.
  - Sur « Refuser », ou si le droit a été perdu : elle redirige avec `{error:"access_denied", state}`.
  - Sur une erreur SQL : elle revient sur la page avec `&error=decision`.

- [ ] **Étape 4 : lancer les tests.**

  Commandes : `npx vitest run src/lib/mcp`, `npx tsc --noEmit`, `npm run lint`.

  Attendu : tout passe. La page elle-même est couverte par l'e2e de la tâche 5.

- [ ] **Étape 5 : commiter.**

  Message : `feat(mcp): /oauth/authorize — always asks, carries PKCE and state through`

### Task 5: e2e et nettoyage

**Fichiers :**
- Réécrire `tests/e2e/mcp-connector.spec.ts`.
- Modifier `playwright.config.ts` : le `webServer.env.MCP_SIGNING_KEY` est lu dans `supabase/signing_keys.json[0]` si la variable est absente.
- Supprimer :
  - `src/lib/mcp/user-client.ts` s'il n'est plus utilisé qu'à un endroit (sinon le garder) ;
  - `~/.claude/boardmate-outils/clients-mcp.sh` et sa ligne dans la mémoire `boardmate-tooling-scripts.md`.

- [ ] **Étape 1 : réécrire l'e2e.**

  Parcours tel que Claude le pratique :
  1. `POST /api/oauth/register` ;
  2. `page.goto("/oauth/authorize?…")` ;
  3. l'accord ;
  4. `POST /api/oauth/token` ;
  5. `/api/mcp`.

  | Test | Assertion |
  |---|---|
  | `@critical` 401 + métadonnées | `authorization_servers` vaut `[origine]` ; `GET /.well-known/oauth-authorization-server` → 200 |
  | `@critical` parcours complet | `tools/list` renvoie les 6 outils ; `boardgame_stats catan` → `"Catan"` ; l'hôte `127.0.0.1:3000` est affiché |
  | `asks again on a second authorisation` | deuxième `goto` du même client → le bouton « Autoriser » est visible ; pas de redirection |
  | Refuser | `error=access_denied` ; pas de `code` |
  | sans droit | le message habituel |
  | droit retiré pendant que la page est ouverte | `access_denied` |
  | déconnecté | `/login?next=%2Foauth%2Fauthorize%3F…`, puis connexion, puis retour sur la même page, avec un `code_challenge` intact dans l'URL |
  | client au nom hostile | `<b>x</b>` répété jusqu'à 100 caractères s'affiche en texte (`getByText` exact) |

  Nettoyage : supprimer clients et comptes dans `afterEach`.

- [ ] **Étape 2 : lancer les tests.**

  Commande : `npx playwright test --project=chromium tests/e2e/mcp-connector.spec.ts tests/e2e/login.spec.ts`. Vérifier d'abord `ss -ltnp | grep 3000`.

  Attendu : tout passe.

- [ ] **Étape 3 : passer toutes les suites.**

  Commandes : `npm run lint`, `npx tsc --noEmit`, `npx vitest run --coverage` (`src/lib/mcp` à 100 %), et la suite d'intégration complète.

- [ ] **Étape 4 : commiter et pousser.**

  Message : `test(mcp): e2e on Boardmate's own OAuth; drop the Supabase OAuth leftovers`

  Puis `gh workflow run e2e-full.yml --ref feat/mcp-server`.

### Task 6: configuration des projets et description de la PR

- [ ] **Étape 1 : générer deux clés de production.**

  Commande : `supabase gen signing-key --algorithm ES256`, deux fois, avec les `kid` `boardmate-dev-1` et `boardmate-prod-1`.

  Elles restent en dehors du dépôt, dans `/home/claude/secrets/boardmate-mcp-{dev,prod}.json` (mode 600).

- [ ] **Étape 2 : configurer Vercel (accord donné).**

  Variable secrète `MCP_SIGNING_KEY` :
  - la clé dev pour l'environnement Preview ;
  - la clé prod pour Production.

  Avant l'appel, annoncer le projet Vercel visé et les environnements. Vérifier ensuite avec `vercel env ls`, qui n'affiche pas les valeurs.

- [ ] **Étape 3 : demander au propriétaire l'import dans Supabase.**

  Pour dev d'abord : tableau de bord → JWT Signing Keys → importer la clé en réserve, puis « Rotate key ». Ensuite, vérifier le JWKS de dev (`kid` `boardmate-dev-1` présent).

- [ ] **Étape 4 : valider sur la preview** le parcours complet dans Claude Code :

  ```
  claude mcp add --transport http boardmate-dev <preview>/api/mcp
  ```

  Puis `/mcp` et une question.

- [ ] **Étape 5 : réécrire la description de la PR.**

  - Retirer la section « tableau de bord Supabase — OAuth Server » et la mention des clients fixes.
  - Décrire les étapes de configuration (Vercel et import de clé).
  - Donner le script de retour arrière des deux migrations : tables, fonctions, `is_connector_call` et le reste de `mcp_read_only`.
  - Signaler en tête : ⚠️ permissions, clé locale commitée, nouveau secret Vercel.
  - Mettre à jour le plan de test.

- [ ] **Étape 6 : relecture.**

  Lancer `boardmate-reviewer` sur la PR et corriger tous les constats.

  Avant de fusionner : import de la clé prod par le propriétaire, puis les garde-fous habituels :
  - sauvegarde de moins de 26 h ;
  - aucune partie en cours ;
  - migration passée sur dev d'abord.
