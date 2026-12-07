# Connecteur Claude — jetons propres à Boardmate

**Date** : 2026-12-07 · **PR** : #236 (retravaillée) · **Statut** : à valider

## Pourquoi

Avec le serveur OAuth de Supabase, le jeton remis à Claude est une **session Supabase complète**. Il ouvre l'API de la base, mais aussi l'API d'authentification, où aucune règle d'accès ne s'applique. Il suffit qu'une personne ajoute un faux connecteur qui renvoie vers la vraie connexion Boardmate. Le faux serveur reçoit alors ce jeton, fixe un mot de passe sur le compte et s'y connecte avec tous les droits. La relecture l'a reproduit en local.

Fermer l'inscription des clients ne suffit pas, et Supabase accepte sans rien afficher une demande déjà autorisée une fois.

## Ce qu'on veut

- Le jeton remis à Claude **n'ouvre que `/api/mcp`** : ni la base, ni l'authentification.
- Aucune session Supabase ne quitte le serveur.
- **Ajouter quelqu'un** se limite à lui donner un rôle avec `mcp.use`. De son côté, la personne colle l'URL du connecteur, sans identifiant.
- Rien à activer dans l'authentification Supabase. Le serveur OAuth Supabase, encore en bêta, n'est plus utilisé.

## Risque qui reste

Une personne qui ajoute un faux connecteur et l'autorise donne au pirate un jeton valable seulement pour `/api/mcp`. Il peut **lire** par les six outils ce que cette personne voit, tant qu'elle détient `mcp.use` et que le jeton n'est pas révoqué. Il n'obtient ni mot de passe, ni déconnexion à distance, ni écriture.

## Parcours

```
Claude ──POST /api/mcp (sans jeton)──► 401 + WWW-Authenticate → /.well-known/oauth-protected-resource
Claude ──GET  /.well-known/oauth-protected-resource──► authorization_servers = [origine Boardmate]
Claude ──GET  /.well-known/oauth-authorization-server──► endpoints Boardmate
Claude ──POST /api/oauth/register (DCR)──► client_id
Navigateur ──GET /oauth/authorize?client_id&redirect_uri&code_challenge&state──►
        pas connecté → /login?next=… (existe déjà)
        pas mcp.use  → « Ton compte n'a pas accès… »
        sinon        → page d'accord, TOUJOURS affichée (pas d'accord silencieux)
        Autoriser    → code à usage unique (60 s) → redirect_uri?code&state
Claude ──POST /api/oauth/token (code + code_verifier)──► jeton d'accès (1 h) + jeton de renouvellement (30 j)
Claude ──POST /api/mcp (Bearer jeton Boardmate)──►
        jeton → compte (fonction SQL) ; mcp.use vérifié
        jeton interne signé par Boardmate (5 min, jamais transmis) → lecture avec les règles d'accès du compte
```

## Composants

1. **Base — migration**
   - **Tables `mcp_clients`, `mcp_codes`, `mcp_tokens` :**
     - RLS activée, sans aucune règle, donc illisibles par l'API ;
     - les codes et les jetons ne sont stockés que hachés (SHA-256) ;
     - les jetons de renouvellement tournent à chaque usage : un jeton déjà utilisé qui revient révoque toute sa lignée.
   - **Fonctions `security definer`**, seules portes d'entrée :
     - `mcp_register_client(name, redirect_uris)`, ouverte à `anon` : nombre de clients plafonné et adresses `https` ou `localhost` uniquement ;
     - `mcp_issue_code(client, redirect_uri, challenge)`, réservée à `authenticated` : exige `mcp.use` ;
     - `mcp_exchange_code(code, verifier, client, redirect_uri)` et `mcp_refresh(token)`, ouvertes à `anon` : PKCE S256 vérifié en SQL ;
     - `mcp_resolve_token(token)`, ouverte à `anon` : renvoie le compte si le jeton est valide.
   - **La lecture seule ne change pas** : `has_real_permission` n'accorde que les permissions de lecture, plus `mcp.use`, à un jeton qui porte la revendication `mcp`. C'est la revendication de nos jetons internes, et elle remplace `client_id`.
2. **Routes Next**
   - `/.well-known/oauth-authorization-server` ;
   - `/api/oauth/register`, `/api/oauth/token` et éventuellement `/api/oauth/revoke` ;
   - la page `/oauth/authorize`, qui reprend la page d'accord actuelle et `CenteredCard` ;
   - `/.well-known/oauth-protected-resource`, qui désignera Boardmate lui-même.
3. **`/api/mcp`**
   - `verifyToken` passe par `mcp_resolve_token`, puis signe le jeton interne en ES256 avec la clé importée dans Supabase.
   - Les outils restent inchangés.
4. **À retirer**
   - `[auth.oauth_server]` dans `config.toml` ;
   - `clients-mcp.sh` ;
   - le passage par l'API OAuth de Supabase dans la page d'accord et dans les tests.

## Configuration, une seule fois par projet

| Où | Quoi | Qui |
|---|---|---|
| Local | `supabase gen signing-key --algorithm ES256` → `supabase/signing_keys.json` (clé de développement, sans valeur hors local), référencé dans `config.toml` | moi |
| Supabase dev, puis prod | Tableau de bord → JWT Signing Keys : importer la clé privée en réserve, puis **Rotate key**. Les sessions en cours restent valides. | toi |
| Vercel dev et prod | Variable secrète `MCP_SIGNING_KEY` (la clé privée JWK), différente pour dev et prod | toi, ou moi avec ton accord |

Aucune autre configuration, ni par personne ni par client.

## Tests

- **Intégration (vraie base)**, pour chaque fonction :
  - code à usage unique et expiré ;
  - mauvais `verifier` ;
  - mauvaise `redirect_uri` ;
  - jeton de renouvellement rejoué, ce qui révoque toute sa lignée ;
  - jeton révoqué ;
  - `mcp.use` retiré.
- **Intégration** : un jeton Boardmate est refusé par PostgREST et par l'API d'authentification (`PUT /auth/v1/user` → 401).
- **Unitaires** : la signature du jeton interne et la validation des paramètres des routes.
- **E2E** :
  - le parcours complet (inscription, connexion, accord, échange, `tools/list`, `tools/call`) ;
  - Refuser ;
  - un compte sans droit ;
  - un deuxième passage qui réaffiche bien la page d'accord.

## Taille

Environ une à deux journées, plus les relectures. Ce qui est déjà fait est réutilisé : les outils et leurs tests, la page d'accord, `mcp.use`, `?next=`, la base en lecture seule.

## Points ouverts

1. **Inscription des clients (DCR).** Ouverte, comme proposé : elle ne donne plus qu'un accès en lecture par `/api/mcp`. L'autre choix est de garder deux clients fixes, au prix d'un identifiant à coller par personne.
2. **Une page « Mes connexions Claude »** pour révoquer ses jetons. Hors périmètre : retirer `mcp.use` suffit pour l'instant.
