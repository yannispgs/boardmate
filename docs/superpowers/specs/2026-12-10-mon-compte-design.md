# Page « Mon compte » — design

Date : 2026-12-10 · Statut : à valider par le propriétaire

## Intention

Chaque utilisateur doit pouvoir voir et gérer, à un seul endroit, ce qui touche à son propre compte. Les trois raisons :
- savoir sur quels appareils il est connecté et en couper un (téléphone perdu, prêté) ;
- couper l'accès de Claude, qui lit ses données depuis #236 ;
- changer d'adresse e-mail sans passer par un administrateur.

Aujourd'hui, rien de tout cela n'est visible pour l'utilisateur : seul l'écran Administration montre les comptes, et seulement à qui a le droit `roles.read`.

## Objectifs (premier lot)

1. **E-mail** : afficher l'adresse et permettre de la changer, avec une confirmation par code.
2. **Rôles** : afficher les rôles que le compte détient réellement, en lecture seule.
3. **Appareils connectés** :
   - lister les sessions ouvertes, en marquant « cet appareil » ;
   - déconnecter une session précise ;
   - déconnecter toutes les autres d'un coup.
4. **Connexions Claude** : lister les connexions accordées au connecteur Claude (MCP) et en révoquer une.

## Hors périmètre

- **Joueur lié** : écarté par le propriétaire (« je ne vois pas ce que ça ajouterait »).
- **Lot suivant**, avec sa propre spec : journal du compte, export des données, suppression du compte.
- Modifier ses propres rôles.
- Gérer les comptes des autres, qui reste dans Administration.

## Anti-objectifs (échec même si « ça marche »)

- Une fonction qui laisse voir ou couper les sessions ou connexions d'un **autre** compte.
- Un détournement de compte à partir d'un téléphone déverrouillé. C'est pourquoi le changement d'e-mail exige une confirmation par l'ancienne adresse.
- Une clé d'administration Supabase (`service_role`) utilisée par l'appli pour ces écrans.
- Des jetons ou empreintes de jeton envoyés au navigateur.

## Contraintes

- **Mobile d'abord.** Textes en français, code en anglais (conventions Boardmate). Couverture à 100 %. RLS et fonctions `security definer` limitées à `auth.uid()`, comme le reste de l'appli.
- **Durée de vie des jetons.** En prod comme en dev, `jwt_exp` vaut 3600 : un appareil déconnecté garde un accès en lecture et en écriture **jusqu'à 1 h**, le temps que son jeton d'accès expire. Il ne peut plus le renouveler. L'écran le dit.
- **Réglages de prod et dev**, relevés le 2026-12-10 :
  - `mailer_secure_email_change_enabled = true` : codes envoyés à l'ancienne **et** à la nouvelle adresse ;
  - codes de 8 chiffres, valables 1 h.

  La config locale (`supabase/config.toml`) prévoit 6 chiffres : le code ne doit pas supposer de longueur, comme `verifyCode` le fait déjà.
- **Modèle d'e-mail de changement d'adresse.** En prod, c'est encore le modèle anglais par défaut, **avec un lien**. Il faut le remplacer, en dev et en prod, par un modèle français **avec code**, sur le modèle de celui de connexion.
  - ⚠️ C'est un changement de configuration d'authentification. Il demande l'accord explicite du propriétaire au moment de l'appliquer, même une fois cette spec validée.
  - Le modèle local est versionné dans `supabase/templates/` et livré dans la même PR, ce qui permet à l'e2e de lire les deux codes dans Mailpit.
  - **Ordre** : le modèle est appliqué en dev, puis en prod, **avant** la fusion. Sans lui, le parcours à deux codes ne fonctionne pas en prod.

## Approches envisagées

- **A — Fonctions en base limitées au compte connecté (retenue par le propriétaire).**
  - Des RPC `security definer` filtrent sur `auth.uid()`.
  - Pour l'e-mail et « déconnecter les autres », on s'appuie sur ce que fournit Supabase Auth (`updateUser`, `verifyOtp`, `signOut({ scope: "others" })`).
  - C'est le modèle de toute l'appli : les droits sont vérifiés en base, aucune clé d'administration côté appli.
- **B — Clé d'administration côté serveur (écartée).**
  - L'API admin de GoTrue fournirait les sessions sans migration.
  - Mais l'appli détiendrait une clé capable de tout faire sur tous les comptes, et le contrôle « c'est mon compte » ne tiendrait qu'à notre code.

## Design

### Accès

- Nouvelle route `/account`, titre « Mon compte ».
- Lien « Mon compte » dans le menu « Plus » (`MoreSheet`), juste au-dessus de « Se déconnecter ».
- Page réservée aux utilisateurs connectés, comme les autres pages.

### E-mail

- **Affichage** : l'adresse actuelle et un bouton « Changer ».
- **Parcours** (révisé le 2026-12-12, choix du propriétaire) :
  1. L'utilisateur saisit la nouvelle adresse. L'appli envoie d'abord un **code de connexion à l'adresse actuelle** (`signInWithOtp`, sans création de compte).
  2. « Code reçu sur ton adresse actuelle » : `verifyOtp({ type: "email" })`. La session ainsi ouverte remplace la précédente, qui est révoquée pour ne pas laisser un appareil fantôme dans la liste.
  3. Le serveur vérifie que la session vient d'une connexion par code récente (revendication `amr` du JWT, méthode `otp`, moins de 10 minutes), puis appelle `updateUser({ email })`.
  4. « Code reçu sur la nouvelle adresse » : `verifyOtp({ type: "email_change" })`. L'écran affiche alors la nouvelle adresse.
- **Pourquoi ce parcours** : Supabase Auth (GoTrue v2.189, vérifié en local) termine le changement dès le **premier** code `email_change` valide, quel que soit l'ordre, même avec la double confirmation activée. Le code de la nouvelle adresse suffirait donc à détourner le compte depuis un téléphone déverrouillé. La preuve de l'ancienne adresse est donc exigée par l'appli, avant le changement.
- **Limite connue** : le contrôle est fait par l'appli, pas par Supabase Auth. Quelqu'un qui tient la session et appelle directement l'API d'authentification pourrait le contourner. Le contrôle de fraîcheur laisse aussi passer quelqu'un qui s'est connecté par code depuis moins de 10 minutes.
- **Erreurs** : code faux ou expiré, adresse déjà utilisée, trop de tentatives (réutiliser `authRateLimitError`). Les messages suivent le ton de l'écran de connexion.
- **Annulation** : abandonner en cours de route laisse l'ancienne adresse active.
- **Changement à moitié validé** (*choix de conception*) : pas d'écran de reprise.
  - Tant que l'écran de saisie est ouvert, un bouton « Renvoyer le code » renvoie le code de l'étape en cours (connexion à l'adresse actuelle, puis changement vers la nouvelle).
  - Si l'utilisateur quitte l'écran, la demande en attente expire seule au bout d'une heure, et il recommence de zéro.

### Rôles

- La liste des libellés (et descriptions) des rôles **réellement détenus** par le compte.
- Ce n'est pas la simulation de rôle en cours, s'il y en a une : la page dit qui on est vraiment.
- **Pourquoi une RPC** : la RLS de `roles` exige `roles.read`, alors que `user_roles_read_own` ne donne que les identifiants. Il faut donc une RPC `my_roles()` qui renvoie les libellés des rôles de `auth.uid()`.
- Si le compte n'a aucun rôle, l'écran affiche « Aucun rôle ».

### Appareils connectés

- **Lecture** : RPC `my_sessions()`. Elle renvoie, pour les sessions de `auth.uid()` dans `auth.sessions` :
  - `id`, `created_at`, la dernière activité (`refreshed_at`, sinon `updated_at`), `user_agent` ;
  - *choix de conception* : pas d'`ip`. Elle ne dirait pas grand-chose à l'utilisateur et resterait une donnée de plus à protéger ;
  - un booléen `current`, vrai quand l'`id` vaut la revendication `session_id` du JWT.
- **Session sans `user_agent`** : affichée comme « Appareil inconnu ».
- **Affichage** : chaque ligne indique l'appareil et le navigateur déduits du `user_agent` (par exemple « iPhone · Safari »), « connecté le … » et « actif … ». La ligne courante porte « Cet appareil ».
- **Déconnecter un appareil** : RPC `revoke_my_session(p_session uuid)`.
  - Elle supprime la session si elle appartient à `auth.uid()` et n'est pas la session courante. Les jetons de renouvellement suivent par cascade.
  - Elle renvoie une erreur si la session n'appartient pas au compte ou si c'est la session courante. Pour la session courante, il y a « Se déconnecter ».
- **« Déconnecter tous les autres appareils »** : `signOut({ scope: "others" })`, avec confirmation.
- **Après une déconnexion** : un texte indique que l'appareil peut garder l'accès jusqu'à une heure.

### Connexions Claude

- **Lecture** : RPC `my_mcp_connections()`. Elle renvoie une ligne par **famille** active de `auth.uid()`. Une famille correspond à un consentement.
  - *Choix de conception* : une famille est active si elle contient au moins un jeton `refresh` non révoqué, non utilisé et non expiré. C'est le seul qui permet encore à Claude d'obtenir un accès.
  - Champs : `family`, le nom du client (`mcp_clients.name`), la date d'accord (premier jeton) et la dernière utilisation (dernier jeton émis).
  - Aucune empreinte de jeton n'est renvoyée.
- **Révoquer** : RPC `revoke_my_mcp_connection(p_family uuid)`.
  - Elle marque `revoked_at` sur tous les jetons de la famille, seulement s'ils appartiennent à `auth.uid()`. Elle renvoie une erreur sinon.
  - L'effet est immédiat : `mcp_resolve_token` refuse les jetons révoqués.
- **Liste vide** : l'écran affiche « Aucune connexion Claude » et une ligne qui renvoie à la FAQ ou au mode d'emploi du connecteur, s'il existe.

### Sécurité des RPC (s'applique aux quatre)

- `security definer`, `set search_path = ''`, filtre `auth.uid()` en dur, et `grant execute` au seul rôle `authenticated`.
- Pas de nouvelle permission RBAC : chaque utilisateur gère son propre compte.
- Le jeton interne MCP (`mcp:true`) est refusé par les **quatre** RPC, lecture comprise (*choix de conception*). Claude n'a pas à connaître les appareils du compte, ni à couper quoi que ce soit.
  - La détection réutilise la lecture de la revendication `mcp` déjà faite dans la migration `mcp_read_only`.
  - Un test le prouve.
- Migration réversible, avec son script de retour dans la PR (règle prod).

## Tests attendus

- **Intégration** :
  - chaque RPC limitée à son compte, avec le compte A face aux sessions et familles du compte B ;
  - refus de révoquer la session courante ;
  - refus des quatre RPC à un jeton MCP ;
  - une famille révoquée ne résout plus.
- **Unitaire** : lecture du `user_agent` en libellé lisible, avec les cas courants iPhone, Android, Mac, Windows et inconnu.
- **e2e** : la page s'ouvre depuis « Plus », montre l'e-mail, « Cet appareil » et les rôles ; on révoque une connexion Claude créée pour le test. Le changement d'e-mail passe par Mailpit en local.

## Laissé au constructeur

- La mise en page exacte, avec les composants existants (`ScreenHeader`, `ConfirmDialog`, cartes de type `AccountCard`).
- La bibliothèque, ou non, pour lire le `user_agent` : préférer quelques expressions régulières plutôt qu'une dépendance.
- Le nom exact des fichiers de repository et des types de domaine, selon les conventions existantes (`src/lib/supabase/repositories/`).
