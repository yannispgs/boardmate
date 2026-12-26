"use client";

import { Field } from "@/components/Field";
import { InfoTip } from "@/components/InfoTip";
import type { CategoryDef } from "@/lib/domain";
import type { BoardgameFormState } from "@/lib/game/boardgame-form";
import { CheckboxRow } from "./CheckboxRow";
import { fieldClass, type SectionProps } from "./form-section";
import { ScoreDetails } from "./ScoreDetails";
import { StopConditionFields } from "./StopConditionFields";

/** The fields of the scoring section. */
type ScoringKeys =
  | "scored"
  | "scoreTiming"
  | "winKind"
  | "entry"
  | "stopsAtTarget"
  | "stopAtRoundEnd"
  | "stopField"
  | "allowNegative"
  | "sheet"
  | "tieBreak"
  | "teamPlay";

/**
 * Whether the game is played for points, and how: when they are counted, who
 * wins, how they are entered, what stops the game, and how ties are broken.
 */
export function ScoringFieldset({
  form,
  onChange,
  usage,
  lines,
}: SectionProps<ScoringKeys> &
  Readonly<{
    /** Games already scored under each category key. */
    usage: Record<string, number>;
    /** The sheet's lines as they will be saved, for the tie-break rules. */
    lines: CategoryDef[] | undefined;
  }>) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-2 rounded-lg border border-black/10 p-3 dark:border-white/10">
      <legend className="px-1 text-xs text-zinc-500">Score</legend>
      <CheckboxRow
        checked={form.scored}
        onChange={scored => onChange({ scored })}
      >
        <span>Ce jeu se joue avec des points</span>
      </CheckboxRow>

      {form.scored ? (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field
              label="Comptage"
              tipLabel="Quand les points sont comptés"
              tip={
                <>
                  <p>
                    <strong>À la fin</strong> = on saisit les scores une fois la
                    partie terminée (Cascadia, Wingspan).
                  </p>
                  <p>
                    <strong>En direct</strong> = on suit le score pendant la
                    partie et la victoire se détecte automatiquement (Catan).
                  </p>
                </>
              }
            >
              {id => (
                <select
                  id={id}
                  value={form.scoreTiming}
                  onChange={e =>
                    onChange({
                      scoreTiming: e.target
                        .value as BoardgameFormState["scoreTiming"],
                    })
                  }
                  className={fieldClass}
                >
                  <option value="final">À la fin de la partie</option>
                  <option value="live">En direct (pendant la partie)</option>
                </select>
              )}
            </Field>
            <Field
              label="Condition de victoire"
              tipLabel="Le plus ou le moins de points"
              tip={
                <>
                  <p>
                    <strong>Le plus de points gagne</strong>&nbsp;: le plus
                    grand total l&apos;emporte (Catan, Cascadia).
                  </p>
                  <p>
                    <strong>Le moins de points gagne</strong>&nbsp;: le plus
                    petit total l&apos;emporte (Papayoo).
                  </p>
                  <p>
                    Ne dit que qui gagne, jamais quand la partie
                    s&apos;arrête&nbsp;: c&apos;est l&apos;objectif de points
                    ci-dessous, ou le nombre de tours, qui l&apos;arrête.
                  </p>
                </>
              }
            >
              {id => (
                <select
                  id={id}
                  value={form.winKind}
                  onChange={e =>
                    onChange({
                      winKind: e.target.value as BoardgameFormState["winKind"],
                    })
                  }
                  className={fieldClass}
                >
                  <option value="highest">Le plus de points gagne</option>
                  <option value="lowest">Le moins de points gagne</option>
                </select>
              )}
            </Field>
          </div>

          <Field
            label="Décompte des points"
            tipLabel="Total, catégories ou tas partagés"
            tip={
              <>
                <p>
                  <strong>Un total par joueur</strong>&nbsp;: une seule case à
                  remplir par joueur.
                </p>
                <p>
                  <strong>Par catégories de points</strong>&nbsp;: une feuille
                  de score détaillée, dont le total est la somme. Elle
                  s&apos;écrit juste en dessous et alimente les statistiques par
                  catégorie.
                </p>
                <p>
                  <strong>Tas partagés entre voisins (Splito)</strong>&nbsp;:
                  les joueurs sont en cercle et chaque tas est partagé par deux
                  voisins. Le total d&apos;un joueur est le produit des deux tas
                  qui l&apos;encadrent.
                </p>
              </>
            }
          >
            {id => (
              <select
                id={id}
                value={form.entry}
                onChange={e =>
                  onChange({
                    entry: e.target.value as BoardgameFormState["entry"],
                  })
                }
                className={fieldClass}
              >
                <option value="total">Un total par joueur</option>
                <option value="categories">Par catégories de points</option>
                <option value="pairs">Tas partagés entre voisins (×)</option>
              </select>
            )}
          </Field>

          <StopConditionFields form={form} onChange={onChange} />

          <CheckboxRow
            checked={form.allowNegative}
            onChange={allowNegative => onChange({ allowNegative })}
          >
            Les scores peuvent être négatifs
            <InfoTip label="Scores négatifs">
              <p>Autorise un score en dessous de 0.</p>
              <p>
                Décoché (défaut), le contrôle&nbsp;−/+ et la saisie sont bloqués
                au plancher du jeu (Catan&nbsp;: 2).
              </p>
            </InfoTip>
          </CheckboxRow>

          <ScoreDetails
            form={form}
            onChange={onChange}
            usage={usage}
            lines={lines}
          />
        </div>
      ) : null}
    </fieldset>
  );
}
