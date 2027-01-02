# Bandeau « nouvelle version »

Date : 2026-12-30 · **Validé par le propriétaire le 2026-12-30**. Concerne Boardmate et HouseMate (une PR par dépôt). Suit le déploiement par version.

## But

Une page restée ouverte pendant une mise en production tourne sur l'ancienne version : un envoi peut échouer. Le
bandeau prévient et propose de recharger. La saisie en cours est conservée : voir
`2026-12-30-reprise-des-saisies-design.md`, livrée avec lui.

## Hors sujet

- Prévenir les pages ouvertes avant la mise en ligne du bandeau : elles n'ont pas le code pour l'afficher.

## Ce que voit l'utilisateur

```
┌──────────────────────────────────────────────┐
│ Une nouvelle version est en ligne            │
│ Recharge la page : ta saisie en cours sera   │
│ conservée.                                   │
│                                 [Recharger]  │
├──────────────────────────────────────────────┤
│ Hors connexion / Vue simulée (Boardmate)     │
└──────────────────────────────────────────────┘
```

- **Tout en haut de chaque écran**, connexion comprise, au-dessus des autres bandeaux et des fenêtres ouvertes : le
  comptage des points s'ouvre dans une fenêtre, et c'est là que la saisie est la plus longue.
- **Plus grand et plus vif que les autres** : fond orange, texte blanc. « Hors connexion » reste gris, « Vue simulée »
  reste ambre.
- **Il prend sa place** : la page et les fenêtres descendent d'autant, rien n'est masqué.
- **Il ne se ferme pas**, et rien ne se recharge tout seul.
- **Le même texte partout**, comptage des points compris, et « Recharger » ne demande aucune confirmation.
- **Sans réseau**, « Recharger » est grisé : la page serait perdue. HouseMate n'a pas de bandeau hors connexion : le
  bandeau y affiche « Attends le retour du réseau pour recharger ».

## Détecter la nouvelle version

- **A. Demander sa version au serveur**, à une petite adresse publique, et la comparer à celle de la page. Aucun service
  en plus, même code dans les deux applications. **Retenue.**
- **B. Prévenir les pages en direct** par la base de données. Immédiat, mais HouseMate n'a pas de temps réel, et la base
  devrait connaître les déploiements.
- **C. Un service worker** qui détecte les nouveaux fichiers. Boardmate n'en a pas, et celui de HouseMate ne sert qu'aux
  notifications.

Règles :

1. La version est le commit déployé, figé dans le code de la page à la construction, donc toujours celle du code qui
   tourne.
2. `/api/version` rend seulement ce commit, sans cache ni session. Les dépôts étant publics, il ne révèle rien.
3. On vérifie au retour sur l'application et au retour du réseau, puis toutes les 5 minutes tant que la page est
   visible. Jamais page cachée ou hors connexion.
4. Une réponse illisible ou en erreur n'affiche rien. Une fois le bandeau affiché, on ne vérifie plus.
5. En local, sans commit connu, rien n'est vérifié.

## Vérifications

- Tests unitaires : version égale, différente, erreur, page cachée, hors connexion.
- E2E avec une réponse simulée : le bandeau apparaît, reste au-dessus du comptage des points ouvert, passe avant les
  autres bandeaux, « Recharger » recharge, et il est grisé hors connexion.
- Captures sur téléphone montrées au propriétaire avant la fusion.
- En réel : une page gardée ouverte pendant la publication de la version qui suit celle du bandeau.
