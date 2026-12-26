"use client";

import { Field } from "@/components/Field";
import { InfoTip } from "@/components/InfoTip";
import {
  BOARD_GENERATORS,
  type BoardGeneratorId,
  type BoardgameKind,
} from "@/lib/domain";
import { CheckboxRow } from "./CheckboxRow";
import { fieldClass, type SectionProps } from "./form-section";

/**
 * How a party of the game runs, past its turns: chained to the next one, played
 * against each other or together, and on a board drawn by the app.
 */
export function PlayOptionsFields({
  form,
  onChange,
}: SectionProps<"chainable" | "kind" | "boardGenerator">) {
  return (
    <>
      <CheckboxRow
        checked={form.chainable}
        onChange={chainable => onChange({ chainable })}
      >
        Enchaîner les parties
        <InfoTip label="Enchaînement des parties">
          <p>
            Coché&nbsp;: l&apos;écran de fin de partie propose «&nbsp;Enchaîner
            une nouvelle partie&nbsp;», qui rouvre la même partie —&nbsp;mêmes
            joueurs, mêmes places, même configuration&nbsp;— sans repasser par
            le tunnel de création. Les parties enchaînées comptent pour la même
            soirée.
          </p>
          <p>
            Décoché (défaut)&nbsp;: la fin de partie ramène aux parties. Pour
            tout jeu qui dure assez longtemps pour valoir le détour par le
            tunnel, ne serait-ce que pour changer les places.
          </p>
          <p>
            À cocher pour les jeux dont une partie est une donne&nbsp;: à
            Papayoo, refaire le tunnel entre deux donnes prend plus longtemps
            que la donne elle-même.
          </p>
        </InfoTip>
      </CheckboxRow>

      <Field
        label="Type de jeu"
        tipLabel="Compétitif, coopératif ou hybride"
        tip={
          <>
            <p>
              <strong>Compétitif</strong>&nbsp;: un vainqueur est désigné à la
              fin, au score ou à la main.
            </p>
            <p>
              <strong>Coopératif</strong>&nbsp;: la table gagne ou perd
              ensemble. La fin de partie demande un résultat commun, sans
              vainqueur ni classement individuels.
            </p>
            <p>
              <strong>Hybride</strong>&nbsp;: se déroule comme un jeu
              compétitif&nbsp;; le libellé ne sert qu&apos;à décrire le jeu.
            </p>
          </>
        }
      >
        {id => (
          <select
            id={id}
            value={form.kind}
            onChange={e => onChange({ kind: e.target.value as BoardgameKind })}
            className={fieldClass}
          >
            <option value="competitive">Compétitif</option>
            <option value="cooperative">Coopératif</option>
            <option value="hybrid">Hybride</option>
          </select>
        )}
      </Field>

      <Field
        label="Générateur de plateau"
        tipLabel="À quoi sert un générateur"
        tip={
          <>
            <p>
              <strong>Aucun</strong>&nbsp;: rien de plus à la création
              d&apos;une partie, la table installe son plateau elle-même.
            </p>
            <p>
              Un générateur — nommé d&apos;après le jeu qu&apos;il dessine —
              ajoute une étape en fin de création&nbsp;: le plateau est tiré au
              sort avant de lancer, en tenant compte des extensions actives.
            </p>
          </>
        }
      >
        {id => (
          <select
            id={id}
            value={form.boardGenerator}
            onChange={e =>
              onChange({
                boardGenerator: e.target.value as BoardGeneratorId | "",
              })
            }
            className={fieldClass}
          >
            <option value="">Aucun</option>
            {BOARD_GENERATORS.map(g => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        )}
      </Field>
    </>
  );
}
