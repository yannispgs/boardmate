# Mode par équipes — plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lancer une partie « Par équipes » (Symbiose 2v2), désigner l'équipe gagnante par somme des scores, et tenir ces parties hors des stats individuelles, avec une section et des records « En équipe ».

**Architecture:** `games.mode` + `game_players.team` + `boardgames.team_formats` (approche A). Toute la logique d'équipe est pure, dans `src/lib/game/team-mode.ts` ; l'UI (fiche de jeu, funnel, fin de partie, stats) la consomme. L'exclusion des stats se fait à la source : `useGameStats` ne rend que les parties classiques, et les parties par équipes passent par un champ à part.

**Tech Stack:** Next.js (App Router), TypeScript, Supabase/Postgres, Vitest (unit + `test:integration`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-mode-equipe-design.md`

## Global Constraints

- Valeurs SQL exactes : `games.mode text not null default 'classic'` avec `check (mode in ('classic','teams'))` ; `game_players.team smallint null` avec `check (team is null or team >= 1)` ; `boardgames.team_formats jsonb null`.
- Format d'équipe : `{ "players": number, "teams": number, "alternateSeats": boolean }` ; équipes de taille `players / teams`. Symbiose : `[{ "players": 4, "teams": 2, "alternateSeats": true }]`.
- Rappel Symbiose (texte exact) : « En équipe, ces cartes se comptent sur le plateau du coéquipier uniquement », sur « Colonne gauche » et « Colonne droite ».
- `end_game` garde sa signature (`p_winners uuid[]` calculé côté client).
- Égalité entre équipes : tous les membres des équipes à égalité gagnent ; `tie_break` ne s'applique pas en mode équipe.
- Équipes et mode figés après le lancement.
- Les parties `teams` n'entrent dans **aucune** stat individuelle (parties jouées, présence, durées de tour comprises) ; elles restent visibles dans l'historique avec un badge « Équipes ».
- Une équipe se désigne par ses membres joints par « + » (« Lulu + Yannou ») et un repère « Équipe 1 », « Équipe 2 ». Pas de nom personnalisé.
- Records en équipe (par jeu) : « Plus grand score d'équipe » et « Plus grand score individuel en équipe » ; à égalité, la partie la plus ancienne garde le record.
- Migration non destructive, script de retour fourni (Tâche 1) ; prod seulement au merge.
- Commits terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Jeu avec formats d'équipe mais nombre de joueurs sans format (Symbiose à 3 ou 5) : le choix « Par équipes » n'apparaît pas, la partie se lance en classique. → test Tâche 2 (`formatFor`) + Tâche 4.
2. Roue du premier joueur ou réordonnancement en mode équipe : l'ordre reste alterné A, B, A, B. → test Tâche 2 (`rotateSeats` garde l'alternance) + Tâche 4.
3. Égalité de totaux entre équipes : tous les membres des deux équipes gagnent, aucun écran de départage. → test Tâche 2 + Tâche 5.
4. Joueur sans score saisi dans une partie par équipes (score `null`) : compté 0 dans le total d'équipe, sans planter. → test Tâche 2.
5. Repasser une partie de « Par équipes » à « Classique » au récapitulatif : plus aucune équipe envoyée à la création. → test Tâche 4.

---

### Task 1: Schéma, types de domaine, dépôts, données Symbiose

**Files:**
- Create: `supabase/migrations/20261223120000_team_mode.sql`
- Create: `docs/superpowers/plans/2026-12-23-mode-equipe-down.sql` (script de retour, non appliqué)
- Modify: `src/lib/domain/game.ts` (`Game`, `GamePlayer`, `GameListItem.players`, `GameStatsRecord.players`, `NewGame`, `NewFinishedGame`, `FinishedGameEntry`)
- Modify: `src/lib/domain/boardgame.ts` (`Boardgame`, `NewBoardgame`, `CategoryDef`, `CategorySubsection`)
- Modify: `src/lib/supabase/repositories/games.ts` (selects, mappers, `create`, `createFinished`)
- Modify: `src/lib/supabase/repositories/boardgames.ts` (mapper, create/update)
- Modify: `src/lib/supabase/database.types.ts`
- Test: `tests/integration/games-adapter.test.ts`, `tests/integration/boardgames-adapter.test.ts`, nouveau `tests/integration/team-mode-guard.test.ts`

**Interfaces:**
- Produces:
  - `type GameMode = "classic" | "teams"` ; `Game.mode: GameMode`.
  - `GamePlayer.team: number | null` ; `team: number | null` aussi dans `GameListItem.players[]` et `GameStatsRecord.players[]` ; `GameStatsRecord.mode: GameMode`.
  - `interface TeamFormat { players: number; teams: number; alternateSeats: boolean }` ; `Boardgame.teamFormats: TeamFormat[] | null` (et dans `NewBoardgame`).
  - `CategoryDef.teamNote?: string` et `CategorySubsection.teamNote?: string`.
  - `NewGame.teams?: number[]` (même index que `playerIds`, absent = classique ; présent ⇒ `mode = 'teams'`). `NewFinishedGame.teams?: number[]` (même index que `players`).

- [ ] **Step 1: Write failing integration tests**
  - `games-adapter`: « creates a teams game with one team per seat » — `create({ …, playerIds: [a,b,c,d], teams: [1,2,1,2] })` puis `getPopulated` → `mode === "teams"`, teams `[1,2,1,2]` dans l'ordre des places ; sans `teams` → `mode === "classic"` et toutes les `team === null`. Même chose pour `createFinished`.
  - `boardgames-adapter`: `teamFormats` relu tel quel ; `null` par défaut.
  - `team-mode-guard`: passer en `ended` une partie `teams` dont un joueur a `team null` → erreur contenant `team mode`; équipes de tailles 1 et 3 → erreur ; partie `classic` avec un `team` renseigné → erreur ; partie `teams` 2+2 → OK.
- [ ] **Step 2: Run, verify they fail** — `npm run test:integration -- games-adapter boardgames-adapter team-mode-guard` → FAIL (colonnes absentes).
- [ ] **Step 3: Migration** — colonnes et contraintes ci-dessus ; fonction `public.guard_team_mode()` + trigger `before update of status on games when (new.status = 'ended')` qui lève `raise exception 'team mode: …'` dans les trois cas du Step 1 ; `update boardgames set team_formats = '[{"players":4,"teams":2,"alternateSeats":true}]'` et ajout de `teamNote` (texte exact des Global Constraints) aux lignes `6a718a04` (« Colonne gauche ») et `1d5563a6` (« Colonne droite ») du `scoring` de Symbiose, ciblé par `name = 'Symbiose'` et par clé (pas d'écrasement du reste du jsonb). Le script de retour supprime trigger, fonction, colonnes et les `teamNote`.
- [ ] **Step 4: Types, mappers, régénération** — mettre à jour `database.types.ts` comme pour les migrations précédentes (pas de script npm dédié), mappers des deux dépôts, `create`/`createFinished` écrivent `mode` et `team`.
- [ ] **Step 5: Run tests** — intégration ci-dessus PASS ; `npm test` et `npx tsc --noEmit` PASS.
- [ ] **Step 6: Commit** — `feat(db): mode par équipes (colonnes, garde, Symbiose)`.

### Task 2: Logique d'équipe pure

**Files:**
- Create: `src/lib/game/team-mode.ts`
- Test: `src/lib/game/team-mode.test.ts`

**Interfaces:**
- Consumes: `TeamFormat`, `GameMode`, `WinCondition`, `PlayerId` (Tâche 1 / domaine).
- Produces:
  - `formatFor(formats: TeamFormat[] | null, playerCount: number): TeamFormat | null`
  - `teamsAreValid(format: TeamFormat, teams: number[]): boolean` — chaque équipe 1..`format.teams` a `players/teams` membres.
  - `alternateSeats(playerIds: PlayerId[], teams: number[]): { playerIds: PlayerId[]; teams: number[] }` — A1, B1, A2, B2… (ordre interne de chaque équipe conservé, équipe 1 en tête).
  - `isAlternating(teams: number[]): boolean`
  - `rotateSeats<T>(seats: T[], first: number): T[]` — rotation (la roue l'utilise).
  - `interface TeamTotal { team: number; members: PlayerId[]; total: number }`
  - `teamTotals(players: Array<{ playerId: PlayerId; team: number; score: number | null }>): TeamTotal[]` — triées par `team`, `null` compte 0.
  - `teamWinners(totals: TeamTotal[], direction: WinCondition["type"]): PlayerId[]` (`"highest" | "lowest"`) — tous les membres des équipes au meilleur total.
  - `teamLabel(memberNames: string[]): string` → `"Lulu + Yannou"`.
  - `splitByMode<T extends { mode: GameMode }>(records: T[]): { individual: T[]; teams: T[] }`

- [ ] **Step 1: Failing tests** (valeurs de la partie du 21/12 : Yannou 105, Lucie 78, Lulu 62, Rémi 53 ; équipes Yannou+Lulu = 1, Lucie+Rémi = 2):
  - `formatFor(symbiose, 4)` → le format ; `formatFor(symbiose, 3)` et `formatFor(null, 4)` → `null`.
  - `teamsAreValid(f, [1,2,1,2])` true ; `[1,1,1,2]` false ; `[1,2,3,1]` false.
  - `alternateSeats([y,l,lu,r], [1,2,1,2])` inchangé ; `alternateSeats([y,lu,l,r],[1,1,2,2])` → `[y,l,lu,r]` / `[1,2,1,2]`.
  - pour tout `first` de 0 à 3, `isAlternating(rotateSeats([1,2,1,2], first))` true.
  - `teamTotals(...)` → `[{team:1,total:167,…},{team:2,total:131,…}]` ; `teamWinners(…, "highest")` → `[y, lu]` ; avec `"lowest"` → `[l, r]`.
  - égalité 100/100 → les 4 joueurs gagnent ; un score `null` compte 0.
  - `teamLabel(["Lulu","Yannou"])` → `"Lulu + Yannou"` ; `splitByMode` répartit sans perte.
- [ ] **Step 2: Run** `npx vitest run src/lib/game/team-mode.test.ts` → FAIL.
- [ ] **Step 3: Implement** les signatures ci-dessus.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `feat(game): logique du mode par équipes`.

### Task 3: Fiche de jeu — formats d'équipe et rappel par ligne

**Files:**
- Modify: `src/app/boardgames/_components/BoardgameForm.tsx`
- Create: `src/app/boardgames/_components/TeamFormatsField.tsx` (même style que `RoundLimitByPlayersField.tsx`)
- Modify: `src/app/boardgames/_components/ScoreSheetEditor.tsx`
- Test: tests unitaires existants du formulaire s'il y en a, sinon `tests/e2e/boardgames.spec.ts`

**Interfaces:**
- Consumes: `Boardgame.teamFormats`, `CategoryDef.teamNote`, `CategorySubsection.teamNote` (Tâche 1).

- [ ] **Step 1: Failing e2e** dans `boardgames.spec.ts` : « declares a team format and a team note » — cocher « Se joue aussi par équipes », format 4 joueurs / 2 équipes / « coéquipiers en alternance autour de la table » coché, saisir « Rappel en mode équipe » sur une ligne, enregistrer, recharger : les valeurs sont relues. Décocher la case → `teamFormats` enregistré à `null`.
- [ ] **Step 2: Run** `npx playwright test tests/e2e/boardgames.spec.ts` → FAIL.
- [ ] **Step 3: Implement** — la case ouvre la liste (ajouter/supprimer un format ; validation : `players` divisible par `teams`, `teams >= 2`) ; champ texte « Rappel en mode équipe » par ligne et par sous-section dans l'éditeur de feuille (vide ⇒ clé absente).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `feat(boardgames): formats d'équipe et rappel par ligne`.

### Task 4: Lancement — choix du mode, équipes, places alternées

**Files:**
- Modify: `src/app/games/new/_components/RecapStep.tsx`, `NewGameFunnel.tsx`
- Create: `src/app/games/new/_components/TeamsBlock.tsx`
- Modify: `src/app/games/_components/FirstPlayerWheel.tsx` (utilise `rotateSeats` quand des équipes sont posées)
- Modify: `src/app/games/finished/_components/FinishedGameForm.tsx`
- Modify: `src/app/games/[id]/play/_components/ChainPartyButton.tsx` / `ChainRecap.tsx` (reprendre mode et équipes)
- Test: `tests/e2e/team-game.spec.ts` (nouveau), `tests/e2e/finished-game.spec.ts`

**Interfaces:**
- Consumes: `formatFor`, `teamsAreValid`, `alternateSeats`, `rotateSeats`, `isAlternating`, `teamLabel` (Tâche 2) ; `NewGame.teams`, `NewFinishedGame.teams` (Tâche 1).

- [ ] **Step 1: Failing e2e** `team-game.spec.ts` (jeu de test avec format 4/2/alternance, préparé comme les autres specs) :
  - « offers the team mode only when the player count has a format » — à 3 joueurs, pas de choix « Classique / Par équipes » ; à 4, il apparaît, « Classique » sélectionné par défaut.
  - « splits players into alternating teams » — « Par équipes », toucher les joueurs pour former 2+2 (non alternés), l'ordre affiché devient A, B, A, B ; « Lancer » bloqué tant qu'une équipe a 3 membres.
  - « wheel keeps teammates apart » — lancer la roue, l'ordre reste alterné.
  - « switching back to classic drops the teams » — repasser en « Classique », lancer : partie créée `mode classic`, aucune équipe.
  - `finished-game.spec.ts` : saisie d'une partie finie de Symbiose à 4 en « Par équipes » → historique avec badge « Équipes ».
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** — choix segmenté « Classique / Par équipes » dans le récapitulatif quand `formatFor(...)` ; `TeamsBlock` : deux colonnes « Équipe 1 », « Équipe 2 », toucher un joueur le change d'équipe, bouton « Au hasard » ; si `alternateSeats`, réordonner via `alternateSeats` à chaque changement et n'accepter dans `onReorderPlayers` qu'un ordre alterné ; `launch()` passe `teams` seulement en mode équipe. Même choix dans `FinishedGameForm` (gagnants dérivés par `teamWinners` au lieu d'être cochés à la main en mode équipe). L'enchaînement transmet `teams` de la partie précédente.
- [ ] **Step 4: Run** → PASS ; `npm test` PASS.
- [ ] **Step 5: Commit** — `feat(funnel): lancement par équipes`.

### Task 5: Fin de partie par équipes

**Files:**
- Modify: `src/app/games/[id]/play/_components/use-end-flow.ts` (gagnants)
- Modify: `src/lib/game/end-outcome.ts` (ajouter `teams?: TeamTotal[]` à `EndOutcome` ; en mode équipe, `winners = teamWinners(...)`, pas de `contenders`, pas de départage)
- Modify: `RankingReveal.tsx` (révélation par équipe, détail par membre), `FinalScoreTable.tsx` (colonnes groupées par équipe + ligne « Total équipe »), `CategoryBreakdownFill.tsx` (affiche `teamNote` sous la ligne quand `game.mode === "teams"`)
- Test: `src/lib/game/end-outcome.test.ts`, `tests/e2e/team-game.spec.ts`

**Interfaces:**
- Consumes: `teamTotals`, `teamWinners`, `teamLabel` (Tâche 2) ; `Game.mode`, `GamePlayer.team` (Tâche 1).
- Produces: `EndOutcome.teams?: TeamTotal[]` (présent seulement en mode équipe).

- [ ] **Step 1: Failing tests**
  - `end-outcome.test.ts` : « team outcome sums members and crowns the whole team » — scores du 21/12 → `winners` = Yannou et Lulu, `teams` = 167 / 131 ; « tied teams all win, no tie-break » — 100/100 → 4 gagnants, aucun départage demandé.
  - e2e `team-game.spec.ts` : « ends a team game » — saisie des feuilles, le rappel « En équipe, ces cartes se comptent… » est visible sous « Colonne gauche » et « Colonne droite » ; la révélation montre « Lulu + Yannou — 167 » devant « Lucie + Rémi — 131 » ; la table finale a une ligne « Total équipe » ; les deux membres portent la marque de victoire. Le même jeu en classique n'affiche pas le rappel.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `feat(end): fin de partie par équipes`.

### Task 6: Hors des stats individuelles

**Files:**
- Modify: `src/lib/hooks/use-game-stats.ts` (rend `records` = classiques, `teamRecords` = par équipes, via `splitByMode`)
- Modify: les consommateurs qui ne passent pas par `useGameStats` : `use-session-games.ts` / `SessionStats.tsx` / `SessionFactsPanel.tsx` (stats de soirée sur les seules parties classiques), `use-category-usage.ts`, `HomeDashboard.tsx` (les listes restent, les chiffres de stats excluent), `src/lib/mcp/read-models.ts` (stats individuelles hors équipes ; `mode` et `team` exposés dans les parties)
- Modify: liste de l'historique (badge « Équipes » + équipes par `teamLabel`)
- Test: `src/lib/mcp/read-models.test.ts`, tests unitaires des modules touchés, `tests/e2e/team-game.spec.ts`

**Interfaces:**
- Consumes: `splitByMode` (Tâche 2) ; `GameStatsRecord.mode`, `GameListItem.mode` (Tâche 1).
- Produces: `useGameStats(): { records: GameStatsRecord[]; teamRecords: GameStatsRecord[]; loading; error }`.

- [ ] **Step 1: Failing tests**
  - `read-models.test.ts` : une partie `teams` gagnée par un joueur ne change ni ses victoires, ni ses parties jouées, ni ses records ; la partie apparaît dans la liste des parties avec `mode: "teams"` et ses `team`.
  - test unitaire du hook (ou de la fonction qu'il appelle) : `records` ne contient aucune partie `teams`.
  - e2e : après la partie par équipes de la Tâche 5, la page Statistiques d'un membre gagnant affiche le même nombre de parties et de victoires qu'avant ; l'historique montre le badge « Équipes » et « Lulu + Yannou ».
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Aucune stat individuelle ne doit lire autre chose que `records` ou un jeu de parties déjà filtré.
- [ ] **Step 4: Run** — `npm test`, intégration MCP, e2e → PASS.
- [ ] **Step 5: Commit** — `feat(stats): parties par équipes hors des stats individuelles`.

### Task 7: Section « En équipe » et records d'équipe

**Files:**
- Create: `src/lib/game/team-stats.ts` + `team-stats.test.ts`
- Create: `src/app/stats/_components/TeamStatsSection.tsx` (dans `StatsExplorer.tsx`)
- Modify: `src/app/boardgames/[id]/_components/RecordBoardView.tsx` (rubrique « En équipe »)
- Test: `team-stats.test.ts`, `tests/e2e/team-game.spec.ts`

**Interfaces:**
- Consumes: `teamRecords` (Tâche 6), `teamTotals`, `teamLabel` (Tâche 2).
- Produces:
  - `teamPlayerTallies(records): Array<{ playerId; name; played: number; won: number }>`
  - `bestDuos(records): Array<{ members: [PlayerId, PlayerId]; played: number; won: number }>` — triés par victoires puis taux.
  - `teamScoreRecord(records, boardgameId): { total: number; members: string[]; gameId; endedAt } | null`
  - `teamIndividualRecord(records, boardgameId): { score: number; player: string; team: string; gameId; endedAt } | null`

- [ ] **Step 1: Failing tests** — avec la partie du 21/12 + une seconde partie (équipes Yannou+Lucie 150 vs Lulu+Rémi 150) : `teamScoreRecord` → 167, « Lulu + Yannou » ; une partie plus récente à 167 ne le prend pas (la plus ancienne garde le record) ; `teamIndividualRecord` → Yannou 105 ; `teamPlayerTallies` Yannou → `played 2, won 2` (égalité = victoire) ; `bestDuos` met Lulu+Yannou en tête. Aucun record d'équipe si `records` est vide (`null`, rubrique masquée).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** fonctions + section « En équipe » (Statistiques) + rubrique « En équipe » (records du jeu) avec « Plus grand score d'équipe » et « Plus grand score individuel en équipe ».
- [ ] **Step 4: Run** → PASS ; e2e : la section et la rubrique apparaissent après la partie par équipes.
- [ ] **Step 5: Commit** — `feat(stats): section et records en équipe`.

---

## Après le merge (hors tâches de code)

Reclassification de la partie `3982a65a-181b-4532-bb59-016822f2916d` (Symbiose, 21/12), **avec l'accord du propriétaire au moment de l'appliquer** : `mode = 'teams'`, Yannou et Lulu équipe 1, Lucie et Rémi équipe 2, `is_winner` vrai pour Yannou et Lulu seulement. Un seul script, avec son retour (remise à `classic`, `team` à `null`, Yannou seul gagnant).
