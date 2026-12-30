# Déployer en production à chaque version, plus à chaque fusion

Date : 2026-12-30 · **Validé par le propriétaire le 2026-12-30**. Concerne Boardmate et HouseMate (une PR par dépôt).

## But

La production ne change que lorsqu'une version (`vX.Y.Z`) est publiée. Fusionner sur `main` ne touche plus les
utilisateurs. Moins de mises en ligne, c'est moins de pages ouvertes sur une ancienne version, et le futur bandeau
« nouvelle version » n'apparaît qu'à bon escient.

## Hors sujet

- Le bandeau et la conservation des saisies : deux conceptions séparées, après celle-ci.
- Un aperçu en ligne de `main` : chaque PR a déjà le sien.
- L'application automatique des migrations par la CI.

## Aujourd'hui

- Vercel met `main` en production à chaque fusion, dans les deux projets.
- release-please tient une PR de version ; sa fusion crée le tag, sans effet sur la production.
- Les migrations de production sont posées à la main, juste après chaque fusion.
- HouseMate : le collecteur météo (Cloudflare) se déploie à chaque fusion qui le modifie.

## Approches

- **A. Une branche `production`** déployée par Vercel, avancée à chaque version. `main` garde un aperçu, mais il y a une
  branche de plus à protéger.
- **B. Vercel ne déploie plus `main` ; le workflow de version déploie le tag** par l'API. N'importe quel tag peut être
  redéployé, mais il faut un job, un jeton dans la CI et une API dont deux comportements ne sont pas documentés.
- **C. Vercel suit toujours `main`, mais l'« Ignored Build Step » ignore tout sauf la fusion d'une version.** Une ligne
  de configuration, sans jeton. Le retour arrière immédiat se limite à la version précédente (offre gratuite).
  **Choisie par le propriétaire le 2026-12-30.**

## Conception

### Déploiement

1. `vercel.json`, `ignoreCommand` : sur `main`, construire seulement si `.release-please-manifest.json` diffère du
   premier parent du commit. Seule la PR de version modifie ce fichier. Sur l'historique depuis le 2026-10-01, ce filtre
   retient 7 commits sur 98 (Boardmate) et 2 sur 77 (HouseMate), tous des versions.
2. On ne cherche pas le tag : release-please le crée 11 à 15 secondes après la fusion, donc après le contrôle de Vercel.
3. Les autres branches gardent leur comportement actuel (aperçus des PR).
4. Si la comparaison est impossible (pas de parent), on construit : mieux vaut un déploiement de trop qu'une version
   perdue.
5. HouseMate : le workflow du collecteur ne part plus que si `.release-please-manifest.json` change sur `main`.

Un build raté laisse la version d'avant en ligne ; il se relance par « Redeploy » dans Vercel. Un build ignoré apparaît
« Canceled » et compte dans le quota comme un vrai.

### Migrations

- **Dev** : inchangé, à l'ouverture de la PR.
- **Production** : juste après la fusion de la PR de version, et non plus à la fusion de chaque PR. La liste est celle
  des fichiers de migration ajoutés depuis le tag précédent, appliqués dans l'ordre.
- Les garde-fous restent : sauvegarde de moins de 26 h, script de retour, objets vérifiés après la pose.
- Une migration que l'ancienne application ne supporte pas attend la fin du déploiement. Les autres passent pendant le
  build.
- Un retour à une version précédente ne défait pas les migrations : vérifier d'abord que l'ancienne application
  fonctionne avec la base actuelle, sinon passer aussi les scripts de retour.

### Dépendances

`chore(deps)` ne crée pas de version. Dependabot utilisera `fix(deps)` pour les dépendances de production et `chore`
pour celles de développement et les actions GitHub. Les mises à jour groupées sont séparées en deux groupes, production
et développement, pour que chaque PR ait le bon type. Le type des dépendances indirectes est contrôlé à la fusion.

### Qui publie, et quand

- **Claude fusionne la PR de version** (décision du propriétaire, 2026-12-30), sans demander.
- Quand : dès qu'un changement visible ou un correctif de sécurité est prêt, en regroupant ce qui est fusionné dans la
  même séance de travail. Jamais pendant une partie (Boardmate) ou une utilisation en cours (HouseMate).
- Les fusions ordinaires ne dépendent plus de l'utilisation en cours, et n'attendent plus un déploiement.
- Avant : mettre la branche de version à jour depuis le compte `llmate-bot`, ce qui lance les vérifications
  obligatoires (elles ne partent pas seules sur une PR ouverte par le jeton GitHub).
- Ensuite, ne rien fusionner tant que la production ne sert pas le commit de la version : Vercel ne construit que le
  dernier commit en attente d'une branche, et une fusion trop rapide ferait sauter la version sans alerte.
- Après : message court au propriétaire avec le contenu de la version.
- HouseMate : retirer `/.release-please-manifest.json` de `CODEOWNERS`, sinon chaque version attend sa relecture.

### Documentation

`docs/CONVENTIONS.md` des deux dépôts : déploiement, migrations et publication.

## Vérifications

**Avant la fusion** : exécuter la commande sur l'historique réel, dans un clone de profondeur 10 comme celui de Vercel :
une version, une fusion ordinaire, une branche de PR.

**Mise en service**, un dépôt à la fois, Boardmate d'abord :

1. fusionner la PR et vérifier que la production n'a pas bougé ;
2. publier aussitôt la version en attente (Boardmate 1.14.0, HouseMate 0.4.0), qui sert d'essai réel. Toute migration
   fusionnée avant ce changement doit déjà être en production : le contrôler avant ;
3. vérifier que la production sert le commit du tag.

**Retour arrière** : retirer la condition sur `main` dans `vercel.json` rétablit le déploiement à chaque fusion.
