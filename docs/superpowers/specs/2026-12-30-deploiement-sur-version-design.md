# Déployer en production à chaque version, plus à chaque fusion

Date : 2026-12-30. Concerne Boardmate et HouseMate (une PR par dépôt).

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
- **B. Vercel ne déploie plus `main` ; le workflow de version déploie le tag.** Pas de branche ni de secret en plus.
  **Choisie par le propriétaire le 2026-12-30.**

## Conception

### Déploiement

1. `vercel.json` : `"git": { "deploymentEnabled": { "main": false } }`. Les aperçus des PR ne changent pas.
2. `release-please.yml` : un second job, `deploy`, démarre seulement si une version vient d'être créée
   (`release_created`). Il reste dans ce workflow, car un tag créé avec le jeton GitHub par défaut n'en lance pas d'autre.
3. Ce job demande à l'API Vercel un déploiement de production du commit du tag, avec le secret `VERCEL_API_TOKEN` déjà
   présent, puis attend son résultat. Un build raté met le job en échec, et la production reste sur la version d'avant.
4. Un lancement manuel (`workflow_dispatch`) prend un tag existant : pour relancer un déploiement raté ou revenir à une
   version précédente. Tout ce qui n'est pas un tag `vX.Y.Z` contenu dans `main` est refusé.
5. HouseMate : le collecteur se déploie dans le même workflow, à chaque version. Son déploiement à la fusion disparaît.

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
- Après : message court au propriétaire avec le contenu de la version.
- HouseMate : retirer `/.release-please-manifest.json` de `CODEOWNERS`, sinon chaque version attend sa relecture.

### Documentation

`docs/CONVENTIONS.md` des deux dépôts : déploiement, migrations et publication.

## Vérifications

**Avant la fusion**, car la documentation de Vercel ne tranche pas ces deux points. Essais en aperçu, sans toucher à la
production :

1. l'API accepte un tag comme référence ; sinon, on envoie `main` avec le commit du tag ;
2. l'API déploie encore une branche dont le déploiement automatique est coupé.

Si le second essai échoue, l'approche B est à revoir avec le propriétaire.

**Mise en service**, un dépôt à la fois, Boardmate d'abord :

1. fusionner la PR et vérifier que la production n'a pas bougé ;
2. publier aussitôt la version en attente (Boardmate 1.14.0, HouseMate 0.4.0), qui sert d'essai réel. Toute migration
   fusionnée avant ce changement doit déjà être en production : le contrôler avant ;
3. vérifier que la production sert le commit du tag.

**Retour arrière** : retirer `deploymentEnabled` de `vercel.json` rétablit le déploiement à chaque fusion.
