"use client";

import { Field } from "@/components/Field";
import { InfoTip } from "@/components/InfoTip";
import type { TurnMode } from "@/lib/domain";
import { tablesOf, withTeamPlay } from "@/lib/game/boardgame-form";
import { seatOrderMatters } from "@/lib/game/seat-stats";
import { CheckboxRow } from "./CheckboxRow";
import { fieldClass, type SectionProps } from "./form-section";
import { NumberBox } from "./NumberBox";
import { RoundLimitByPlayersField } from "./RoundLimitByPlayersField";
import { TeamFormatsField } from "./TeamFormatsField";

/**
 * Everything about the turns, in one place: who plays when, how many tours,
 * and what the play screen measures of them.
 */
export function TurnsFieldset({
  form,
  onChange,
}: SectionProps<
  | "turnMode"
  | "minPlayers"
  | "maxPlayers"
  | "roundLimit"
  | "roundLimitByPlayers"
  | "teamPlay"
  | "teamFormats"
  | "timed"
  | "turnCountVaries"
  | "trackSeatStats"
>) {
  const tables = tablesOf(form);

  return (
    <fieldset className="flex min-w-0 flex-col gap-3 rounded-lg border border-black/10 p-3 dark:border-white/10">
      <legend className="px-1 text-xs text-zinc-500">Tours</legend>
      <Field
        label="Mode de jeu"
        tipLabel="Chacun son tour ou tous ensemble"
        tip={
          <>
            <p>
              <strong>Chacun son tour</strong>&nbsp;: les joueurs jouent
              l&apos;un après l&apos;autre. L&apos;écran de partie suit à qui
              c&apos;est le tour et fait tourner le premier joueur.
            </p>
            <p>
              <strong>Tout le monde joue en même temps (Splito)&nbsp;:</strong>{" "}
              un seul tour partagé, sans rotation joueur par joueur. Les
              statistiques selon l&apos;ordre de jeu n&apos;ont alors plus de
              sens et disparaissent.
            </p>
          </>
        }
      >
        {id => (
          <select
            id={id}
            value={form.turnMode}
            onChange={e => onChange({ turnMode: e.target.value as TurnMode })}
            className={fieldClass}
          >
            <option value="sequential">Chacun son tour</option>
            <option value="simultaneous">
              Tout le monde joue en même temps
            </option>
          </select>
        )}
      </Field>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <NumberBox
          label="Nombre de tours (vide = illimité)"
          min={1}
          value={form.roundLimit}
          onChange={roundLimit => onChange({ roundLimit })}
        />
        {tables.length > 0 ? (
          <RoundLimitByPlayersField
            tables={tables}
            values={form.roundLimitByPlayers}
            fallback={form.roundLimit}
            fieldClass={fieldClass}
            onChange={(n, value) =>
              onChange({
                roundLimitByPlayers: {
                  ...form.roundLimitByPlayers,
                  [n]: value,
                },
              })
            }
          />
        ) : null}
      </div>

      <CheckboxRow
        checked={form.teamPlay}
        onChange={teamPlay =>
          onChange(withTeamPlay(form.teamFormats, teamPlay))
        }
      >
        <span>Se joue aussi par équipes</span>
      </CheckboxRow>
      {form.teamPlay ? (
        <TeamFormatsField
          formats={form.teamFormats}
          fieldClass={fieldClass}
          onChange={teamFormats => onChange({ teamFormats })}
        />
      ) : null}

      <CheckboxRow checked={form.timed} onChange={timed => onChange({ timed })}>
        Chronométrer les tours
        <InfoTip label="Chronométrage des tours">
          <p>
            Coché (défaut)&nbsp;: l&apos;écran de partie affiche le chrono du
            tour en cours et enregistre chaque tour, ce qui alimente les temps
            par joueur et par tour dans les statistiques.
          </p>
          <p>
            Décoché&nbsp;: pas de bloc de jeu, aucun tour enregistré. Pour les
            jeux où un tour passe trop vite pour valoir la peine d&apos;être
            mesuré (Papayoo) ou dont la table décide seule quand on avance
            (Odin).
          </p>
          <p>
            Les statistiques par tour disparaissent alors du jeu, au lieu de
            s&apos;afficher à zéro.
          </p>
        </InfoTip>
      </CheckboxRow>

      <CheckboxRow
        checked={form.turnCountVaries}
        onChange={turnCountVaries => onChange({ turnCountVaries })}
      >
        La partie peut s&apos;arrêter en plein tour de table
        <InfoTip label="À quoi sert « s'arrêter en plein tour de table »">
          <p>
            Pour les jeux dont la fin se déclenche au hasard (Forêt Mixte
            s&apos;arrête dès la 3<sup>e</sup>&nbsp;carte hiver)&nbsp;: les
            joueurs placés après n&apos;ont pas joué leur dernier tour.
          </p>
          <p>
            Ajoute au récap de fin de partie les{" "}
            <strong>points par tour de chacun</strong>, et signale ceux
            qu&apos;un tour de plus aurait fait passer devant.
          </p>
          <p>
            Purement indicatif&nbsp;: sans effet sur le vainqueur ni sur le
            classement.
          </p>
        </InfoTip>
      </CheckboxRow>

      {/* Nobody plays first when everybody plays at once — the option would
          only offer a table of empty columns. */}
      {seatOrderMatters(form.turnMode) ? (
        <CheckboxRow
          checked={form.trackSeatStats}
          onChange={trackSeatStats => onChange({ trackSeatStats })}
        >
          Suivre les statistiques selon l&apos;ordre de jeu
          <InfoTip label="À quoi sert le suivi selon l'ordre de jeu">
            <p>
              Active un tableau de stats{" "}
              <strong>Premier / Intermédiaire / Dernier</strong>&nbsp;à jouer,
              pour les jeux où l&apos;ordre de jeu influence l&apos;issue
              (Catan).
            </p>
            <p>Sans effet sur le déroulé d&apos;une partie.</p>
          </InfoTip>
        </CheckboxRow>
      ) : null}
    </fieldset>
  );
}
