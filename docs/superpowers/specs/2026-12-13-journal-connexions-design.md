# Journal du compte, connexions et incidents — design

Date : 2026-12-13. Suite de « Mon compte » (lot 1 : `2026-12-10-mon-compte-design.md`).

## Intention

Boardmate est une appli entre amis, presque tous en France. Le propriétaire veut :

1. que chacun voie ce qui s'est passé sur son compte (journal dans « Mon compte ») ;
2. **lui seul**, voir toutes les connexions de tous les comptes et pouvoir agir (déconnecter, bloquer) ;
3. être **prévenu sur son téléphone** (e-mail) d'une connexion suspecte — « la pastille ne sert à rien sans notification » ;
4. qu'une connexion **qui ne passe pas par l'appli** soit refusée, tracée et bloquée : « c'est forcément une action malveillante. Bloquer et notifier » ;
5. un **journal d'incidents** qui donne une vue d'ensemble et permet de bloquer les IP.

Pourquoi « hors de l'appli » existe : la clé publique de Supabase est dans le code envoyé aux navigateurs (c'est normal). Avec elle, on peut appeler directement les adresses de connexion de Supabase (`/auth/v1/otp` puis `/auth/v1/verify`) et obtenir une session sans passer par le serveur de Boardmate. Il faut le code reçu par e-mail : c'est le cas d'une boîte mail compromise, ou de quelqu'un qui sait s'y prendre.

## Objectifs

- Refuser à la source toute session délivrée sans passer par le serveur de Boardmate.
- Tracer chaque tentative refusée (compte visé, IP, appareil), bloquer le compte, prévenir le propriétaire. *(Décision R30, 2026-12-20 : l'IP d'une connexion hors de l'appli n'est plus bloquée automatiquement, voir « Réaction à un incident ».)*
- Noter le pays et la ville de chaque connexion faite par l'appli ; prévenir le propriétaire d'une connexion hors de France (alerte seule, sans blocage).
- Journal par compte dans « Mon compte » ; vue de tous les comptes et incidents, réservée au propriétaire.
- Blocage de compte temporaire (1 h, 24 h, 7 jours) ou jusqu'au déblocage ; blocage d'IP.

## Non-objectifs

- **Pas d'export de données** (propriétaire : « je ne vois pas à quoi cela pourrait servir »).
- **Pas de suppression de compte** (décision du 2026-12-12).
- Pas d'accès des autres administrateurs à ces pages, même en l'absence du propriétaire (« il a toujours son portable »).
- Pas de pastille ni de notification dans l'appli : l'e-mail est le canal.
- Pas de géolocalisation des tentatives refusées (l'IP suffit ; pas de service externe).

## Anti-objectifs (échec même si « ça marche »)

- **Un ami qui se connecte normalement est refusé ou bloqué.** Les chemins légitimes (code, lien e-mail, changement d'adresse, renouvellement horaire de session, sessions ouvertes avant la mise en prod) doivent tous passer.
- **Le crochet tombe en panne et plus personne ne peut se connecter**, sans procédure de retour arrière connue.
- **Une IP, une ville ou un appareil d'un ami visible par un autre que lui ou le propriétaire.**
- **Une clé d'administration Supabase (`service_role`) sur le serveur.** Refusée par le propriétaire.
- Une trace d'incident qui disparaît avec le refus qu'elle décrit.

## Contraintes

- Pas de `service_role` côté serveur ; les actions privilégiées passent par des fonctions `security definer` réservées au propriétaire, qui ne font que leur tâche.
- Tout nouveau secret est posé avec l'accord explicite du propriétaire, au moment de le poser : identifiants SMTP Brevo (envoi seul), secret du laissez-passer, secret de notification, mot de passe du rôle d'écriture des incidents.
- Brancher le crochet sur dev et prod (configuration auth via l'API de gestion) touche l'authentification : accord du propriétaire, dev d'abord, procédure de retour arrière écrite dans la PR.
- Règles habituelles des migrations prod (sauvegarde < 26 h, dev d'abord, script de retour, pas pendant une partie en cours).

## Approches considérées

1. **Tout côté serveur de Boardmate** (l'appli note la connexion avec le pays donné par Vercel). Simple, mais ne voit pas les connexions faites directement auprès de Supabase. Écartée : c'est précisément le cas malveillant.
2. **Tout côté base** (déclencheur sur chaque nouvelle session). Voit tout, mais ne connaît que l'IP, et ne fait que constater après coup : l'intrus a déjà un jeton valable une heure.
3. **Retenue — refus à la source par un crochet Supabase + laissez-passer délivré par l'appli**, l'appli fournissant le pays et la ville. Choisie par le propriétaire (« Oui, il faut pouvoir bloquer toute tentative de connexion en dehors de l'appli »).

## Ce qui a été vérifié en local (2026-12-13, GoTrue v2.189.0)

- Le crochet `custom_access_token` (fonction Postgres) est appelé à chaque délivrance de jeton : connexion par code (`authentication_method = "otp"`) et renouvellement (`"token_refresh"`).
- Il reçoit `user_id`, `claims` (dont `session_id`), `authentication_method`, et peut lire la ligne `auth.sessions` correspondante : **IP et user-agent de l'appelant** sont là.
- S'il renvoie `{"error": {"http_code": 403, "message": …}}`, GoTrue répond 403 et **aucune session n'est créée**.
- Il tourne **dans la transaction de GoTrue** : un refus annule aussi tout ce qu'il a écrit. Une écriture faite via `dblink` avec un rôle dédié (connexion séparée) **survit** au refus — vérifié.
- Laissez-passer déposé → connexion acceptée ; renouvellement de la session approuvée → accepté ; sans laissez-passer → refusé, trace conservée avec IP et appareil.
- *(Vérifié en dev le 2026-12-20, plan de test étape 0.)* **L'IP de la session est celle que l'appelant déclare** : un `POST /auth/v1/verify` direct avec `X-Forwarded-For: 198.51.100.1` crée une session dont `auth.sessions.ip` vaut `198.51.100.1`. Sur le chemin direct, l'IP est donc choisie par l'intrus. Sur le chemin de l'appli, l'IP du visiteur vient du laissez-passer (en-tête posé par Vercel) : elle est fiable.

## Design

### Propriétaire

- Une désignation à part des rôles : un seul compte, posée par migration (recherche gardée, comme l'amorçage du rôle admin — rien en local ni en CI si le compte n'existe pas), **non modifiable depuis l'appli**.
- `public.is_owner()` (security definer) : vrai si `auth.uid()` est ce compte. Toutes les lectures et actions « propriétaire » ci-dessous l'exigent ; refus pour les jetons du connecteur Claude (comme les RPC du lot 1).

### Laissez-passer et crochet

- Juste avant chaque appel qui crée une session, le serveur dépose un laissez-passer pour le compte concerné, avec l'IP, le pays, la ville et l'appareil donnés par Vercel :
  - `verifyOtp` de connexion (`src/lib/auth/actions.ts`) — compte trouvé par l'adresse ;
  - `exchangeCodeForSession` du lien e-mail (`src/app/auth/callback/route.ts`) — compte trouvé par le code (flux PKCE) ;
  - `verifyOtp` du changement d'adresse (`src/lib/auth/email-change.ts`), qui crée une nouvelle session. *(Décision du constructeur, 2026-12-21.)* Le code est vérifié par un client sans session : la session ouverte par le second code est fermée aussitôt avec son propre jeton, et le navigateur garde la sienne. Elle n'a vécu sur aucun appareil : le journal n'en garde ni « Connexion » (le crochet ne journalise pas un laissez-passer de changement d'adresse) ni « Appareil déconnecté » ; « Adresse modifiée » suffit. Le laissez-passer que le premier code n'utilise pas est annulé aussitôt. Sinon, une requête partie juste avant (préchargement d'un lien) trouverait sa session révoquée, ou la ramènerait après coup, et l'ami serait déconnecté.
- Le dépôt passe par une RPC appelable sans être connecté **mais exigeant le secret du laissez-passer** (variable d'environnement serveur ; empreinte en base, dans Vault). Usage unique, valable 60 s.
- Le crochet, pour chaque délivrance de jeton :
  1. session déjà approuvée → accepte (cas du renouvellement) ;
  2. sinon, laissez-passer valide pour ce compte → le consomme, approuve la session, écrit l'événement « connexion » au journal du compte (avec les infos du laissez-passer) ; si le pays n'est pas FR → incident « connexion depuis l'étranger » (alerte) ;
  3. sinon → **refuse** et écrit l'incident « connexion hors de l'appli » via `dblink` (rôle dédié, droit d'insertion sur la seule table des incidents, mot de passe dans Vault). *(Décision R33, 2026-12-21.)* La connexion `dblink` vise l'hôte de la base nommé dans Vault (`incident_writer_host`, `db.<ref>.supabase.co`) : dans le crochet, GoTrue est connecté en local, et l'adresse locale (`::1`) n'accepte pas le mot de passe du rôle. Sans ce secret, l'adresse du serveur (cas de la pile locale) ; une adresse de bouclage n'est jamais essayée.
  - Avant tout : si l'IP de la session est bloquée → refuse et trace de la même façon (incident « IP bloquée »). Ce contrôle vise le chemin direct ; pour le chemin de l'appli, le serveur vérifie l'IP réelle (en-tête Vercel) avant de déposer le laissez-passer. L'IP de Vercel ne doit jamais pouvoir être bloquée, même à la main.
  - *(Décision R31, 2026-12-20, remplace le point précédent.)* Le contrôle d'IP bloquée ne porte que sur le chemin de l'appli : avec un laissez-passer, l'IP vérifiée est la sienne (celle de la session si le laissez-passer n'en porte pas) ; bloquée → refus et incident « IP bloquée » (alerte). Une connexion **sans** laissez-passer est toujours un incident « hors de l'appli », avec la réaction complète, quelle que soit l'IP qu'elle annonce : jugée sur son IP, une IP bloquée falsifiée en ferait une simple alerte et épargnerait le compte. Le refus reste identique (« Connexion refusée »).
  - *(Décision R32, 2026-12-21.)* Un laissez-passer n'approuve que le genre de connexion pour lequel il a été délivré : celui d'un changement d'adresse, la fin d'un changement d'adresse ; celui d'un code, un code ; celui d'un lien, l'échange PKCE d'un lien ; celui des tests, un mot de passe. Un laissez-passer d'un autre genre compte pour aucun (« hors de l'appli », réaction complète) : sinon, quelqu'un qui a une session et la boîte mail ferait, pendant la minute du laissez-passer de son changement d'adresse, une connexion directe à Supabase approuvée sans ligne « Connexion » au journal. GoTrue annonce au crochet (`authentication_method`, mesuré en intégration) `otp` pour un code, `magiclink` pour un lien, `password`, `token_refresh` pour un renouvellement, et `otp` aussi pour la fin d'un changement d'adresse : le crochet reconnaît celle-ci à la ligne « Adresse modifiée » écrite dans la même transaction par le déclencheur sur `auth.users`. Le crochet ne saute la ligne « Connexion » que dans ce cas.
- Le message de refus renvoyé au client est neutre (« Connexion refusée »).
- À la mise en prod, toutes les sessions déjà ouvertes sont marquées approuvées (personne n'est déconnecté).

### Réaction à un incident

L'insertion d'un incident ne fait **que** l'enregistrer : aucun blocage dans la connexion `dblink`, pour ne jamais attendre un verrou tenu par la transaction de GoTrue (interblocage invisible). La réaction est **différée d'environ une minute** (tâche planifiée `pg_cron`, ou équivalent), sans conséquence puisque la session a déjà été refusée :

- *(décision du constructeur)* **Refus d'une connexion faite par l'appli.** Les sessions créées par le serveur portent l'IP de Vercel, et non celle de l'ami. Quand l'appli voit Supabase refuser une connexion qu'elle a demandée (laissez-passer expiré, bogue…), elle le signale par la RPC à secret. Si un tel signal correspond à l'incident (même compte, même minute), l'incident devient « refus interne » : **alerte seulement**, sans blocage du compte ni de l'IP, pour ne jamais bannir un ami ni bloquer l'IP de Vercel.
- Sinon, pour un incident « hors de l'appli » : le compte est bloqué jusqu'au déblocage, toutes ses sessions sont fermées et ses connexions Claude coupées.
- **Aucune IP n'est bloquée automatiquement** (décision R30 du propriétaire, 2026-12-20). L'IP d'un incident « hors de l'appli » est celle de la session, déclarée par l'appelant (voir « Ce qui a été vérifié ») : la bloquer laisserait n'importe qui faire bloquer l'IP de son choix (celle d'un ami, celle de Vercel). La réaction ne bloque une IP que si elle est vérifiée (celle d'un laissez-passer), et aucun incident qui déclenche la réaction n'en porte une : le blocage automatique d'IP disparaît donc. Le propriétaire peut toujours bloquer l'IP à la main depuis la fiche.
- Chaque incident indique si son IP est **vérifiée** (celle du laissez-passer : connexion depuis l'étranger, tentative depuis une IP bloquée faite par l'appli) ou seulement **annoncée** (celle de la session). La liste, la fiche et l'e-mail d'alerte affichent une IP annoncée avec la mention « annoncée, non vérifiée ».
- **Le compte du propriétaire n'est jamais bloqué**, ni automatiquement ni depuis la page Connexions (décision du propriétaire, 2026-12-13 : « Ne jamais bloquer le mien »). Une tentative sur son compte est refusée et notifiée comme les autres. Ses sessions ne sont pas fermées automatiquement : il les gère lui-même depuis Connexions.
- Pour tous les types, un e-mail est envoyé au propriétaire : appel HTTP via `pg_net` vers une route du serveur de Boardmate, authentifiée par le secret de notification ; le serveur envoie l'e-mail par SMTP Brevo.
- *(décision du constructeur)* **Où vont les alertes de dev.** Seule la prod envoie des e-mails. En dev, le secret de notification n'est pas posé et l'appel n'est pas fait : les incidents restent visibles dans la page. En local et en CI, l'envoi est testé avec Mailpit.

Le blocage de compte utilise le blocage natif de Supabase (`auth.users.banned_until`), que Supabase vérifie à la connexion et au renouvellement.

### Journal du compte

- Événements : connexion (appareil, pays, ville), changement d'adresse, appareil déconnecté (par soi ou par le propriétaire), connexion Claude ajoutée / révoquée, compte bloqué / débloqué.
- « Mon compte » › Journal : ses propres événements, du plus récent au plus ancien. L'IP n'y est pas affichée (pays et ville suffisent à l'utilisateur).

### Administration › Connexions (propriétaire seul)

- Toutes les sessions ouvertes de tous les comptes : compte, appareil, IP, pays/ville si connus, ouverture, dernière activité.
  - L'IP affichée est celle de l'ami, notée dans le laissez-passer. Ce n'est pas celle que Supabase enregistre pour une session ouverte par l'appli, qui est l'IP de Vercel. Pour une session antérieure à la mise en prod, sans laissez-passer : IP Supabase, marquée « non vérifiée ».
- Actions : déconnecter une session ; déconnecter toutes les sessions d'un compte ; bloquer le compte (1 h, 24 h, 7 jours, jusqu'au déblocage) ; débloquer.
- L'entrée n'apparaît pas pour les autres comptes, administrateurs compris.

### Administration › Incidents (propriétaire seul)

- Liste : date, type, compte visé, IP (avec « annoncée, non vérifiée » si elle n'est pas vérifiée), pays si connu, appareil, action automatique prise, état (à traiter / traité).
- Fiche d'un incident : l'incident, le journal du compte visé autour de la période, et ses modifications tirées de `audit_log` sur la période — pour juger si c'est lié à ce compte seul et si un blocage plus ciblé suffit.
- Actions : marquer traité ; bloquer / débloquer le compte (mêmes durées) ; bloquer / débloquer l'IP.
- L'e-mail d'alerte contient un lien direct vers la fiche. Depuis la fiche, on accède aux sessions du compte concerné dans Connexions.

### IP bloquées

- Bloquées à la main par le propriétaire, depuis une fiche d'incident (jamais automatiquement, décision R30).
- Refusées par le crochet sur le chemin de l'appli (IP du laissez-passer, sinon celle de la session ; une connexion sans laissez-passer est « hors de l'appli » quelle que soit son IP, décision R31) et par le serveur de Boardmate (toutes les pages, page « Accès bloqué »).
- Débloquables depuis Incidents. Limite connue : une IP se change (VPN, 4G) et peut être partagée par un opérateur mobile.

## Tests

*(décision du constructeur)* Les connexions des tests d'intégration et de bout en bout (`signInWithPassword`, etc.) déposent un laissez-passer avec le secret local, comme le fait l'appli. Le crochet n'a **aucune exception**, pas même par méthode ni par environnement. Chaque chemin est testé (acceptation, renouvellement, refus avec trace, IP bloquée, refus interne sans blocage, sessions existantes approuvées).

## Conservation

*(décision du constructeur)* Le journal des comptes, les incidents et les IP sont conservés **un an**, puis purgés par une tâche planifiée. Les IP bloquées le restent jusqu'au déblocage.

## Retour arrière et panne

- Si le crochet échoue (erreur, base indisponible), Supabase refuse la connexion : le crochet doit être court, sans appel réseau (le `pg_net` est asynchrone, le `dblink` est local), et couvert par des tests d'intégration sur chaque chemin.
- Procédure écrite dans la PR : désactiver le crochet via l'API de gestion (dev / prod) — rétablit l'état actuel sans toucher aux données.
- La CI vérifie que `config.toml` branche le crochet et que la fonction existe.

## Laissé au constructeur

- Noms exacts des tables, fonctions et routes ; découpage des composants.
- Comment l'appli obtient l'IP, le pays et la ville (en-têtes Vercel) et leur valeur en local.
- Mise en cache de la liste d'IP bloquées côté serveur.
- Mise en page des deux pages d'administration et de la section Journal, en suivant le style du lot 1.
