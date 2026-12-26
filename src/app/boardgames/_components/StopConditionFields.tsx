"use client";

import { Field } from "@/components/Field";
import { InfoTip } from "@/components/InfoTip";
import { CheckboxRow } from "./CheckboxRow";
import { fieldClass, type SectionProps } from "./form-section";

/**
 * What stops the game, asked apart from who wins it. The two line up on their
 * own most of the time — reach 10 points at Catan and you are both the one who
 * ended it and the highest — so the target is a switch, and the direction stays
 * the « Condition de victoire » select next to it.
 */
export function StopConditionFields({
  form,
  onChange,
}: SectionProps<"stopsAtTarget" | "stopAtRoundEnd" | "stopField">) {
  return (
    <>
      <CheckboxRow
        checked={form.stopsAtTarget}
        onChange={stopsAtTarget => onChange({ stopsAtTarget })}
      >
        La partie s&apos;arrête à un objectif de points
        <InfoTip label="Objectif de points">
          <p>
            La partie s&apos;arrête dès qu&apos;un joueur atteint le nombre de
            points visé (Catan&nbsp;: 10, Odin&nbsp;: 15).
          </p>
          <p>
            C&apos;est la fin de la partie, pas la victoire&nbsp;: celle-ci
            revient au total le plus grand ou le plus petit, selon la condition
            de victoire ci-dessus.
          </p>
        </InfoTip>
      </CheckboxRow>

      {form.stopsAtTarget ? (
        <CheckboxRow
          checked={form.stopAtRoundEnd}
          onChange={stopAtRoundEnd => onChange({ stopAtRoundEnd })}
        >
          Le tour de table est terminé avant l&apos;arrêt
          <InfoTip label="Fin du tour de table">
            <p>
              La partie ne s&apos;arrête pas à l&apos;instant où l&apos;objectif
              est atteint&nbsp;: le tour de table est achevé, pour que tout le
              monde ait joué le même nombre de fois et que les joueurs suivants
              puissent encore répondre (Splendor).
            </p>
            <p>
              Si c&apos;est le dernier joueur du tour qui atteint
              l&apos;objectif, la partie s&apos;arrête aussitôt&nbsp;: il ne
              reste personne pour jouer.
            </p>
          </InfoTip>
        </CheckboxRow>
      ) : null}

      {form.stopsAtTarget ? (
        <Field
          label="Champ de configuration de l'objectif"
          tipLabel="À quoi sert le champ d'objectif"
          tip={
            <>
              <p>
                Clé du champ de configuration qui fixe le nombre de points à
                atteindre (par défaut&nbsp;: pointsToWin).
              </p>
              <p>Sa valeur est réglable par partie dans la configuration.</p>
            </>
          }
        >
          {id => (
            <input
              id={id}
              value={form.stopField}
              onChange={e => onChange({ stopField: e.target.value })}
              placeholder="pointsToWin"
              className={fieldClass}
            />
          )}
        </Field>
      ) : null}
    </>
  );
}
