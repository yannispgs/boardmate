"use client";

import { Field } from "@/components/Field";
import { MoveButtons } from "@/components/MoveButtons";
import type { CategoryDef, TieBreakRule, TieBreakSource } from "@/lib/domain";
import { type MoveDirection, moveItem } from "@/lib/game/reorder";
import { lacksLine, newTieBreakRule } from "@/lib/game/tie-break-rules";

const input =
  "min-w-0 flex-1 rounded-md border border-black/15 bg-white px-2 py-1 text-sm outline-none focus:border-indigo-500 dark:border-white/15 dark:bg-zinc-900";
const select =
  "rounded-md border border-black/15 bg-white px-2 py-1 text-sm outline-none focus:border-indigo-500 dark:border-white/15 dark:bg-zinc-900";
// Wide enough for the longest option (hence their short wording): two fields
// share a row where there is room, and the row wraps to one per line on a phone
// rather than cutting them.
const fieldCol =
  "flex min-w-0 flex-1 basis-64 flex-col gap-1 text-[11px] text-zinc-500";
const removeBtn =
  "shrink-0 rounded-md border border-black/10 px-2 py-1 text-xs text-zinc-500 transition hover:border-red-400 hover:text-red-600 dark:border-white/15";
const addBtn =
  "self-start rounded-md border border-black/10 px-3 py-1 text-xs font-medium transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5";

// Declared out here, shallow enough for the entity to stay glued to the
// `</strong>`: wrapped onto a line of its own it reads as ambiguous spacing.
const LINE_TIP = (
  <p>
    <strong>Points d&apos;une ligne de la feuille</strong>&nbsp;: rien à saisir,
    pour un jeu compté par catégories. La table a déjà rempli cette ligne en
    comptant les points, et le plus de points sur la ligne l&apos;emporte
    (Darwin&nbsp;: les Théories).
  </p>
);

/**
 * Editor for the secondary rules that separate players tied on the final score.
 *
 * They are tried **in order** until one of them tells the tied players apart,
 * which is why the rows reorder rather than being sorted: the rulebook's own
 * order is the only correct one. A rule ranks either on a number the table
 * enters at the end of the game, or — Catan's « celui dont c'est le tour » — on
 * something the app already knows, in which case there is nothing to ask and
 * nothing to explain — down to a line of the game's own scoresheet, offered
 * only to a game scored on one.
 *
 * Removing a rule needs no confirmation: past games keep the tie-break they
 * were actually decided by, recorded on the game itself.
 */
export function TieBreakEditor({
  value,
  onChange,
  lines,
}: Readonly<{
  value: TieBreakRule[];
  onChange: (rules: TieBreakRule[]) => void;
  /**
   * The scoresheet's named lines a rule may rank on, or undefined when the
   * game is not scored by categories.
   */
  lines?: CategoryDef[];
}>) {
  function replace(i: number, rule: TieBreakRule) {
    onChange(value.map((r, idx) => (idx === i ? rule : r)));
  }

  return (
    <div className="flex flex-col gap-2">
      {value.length === 0 ? (
        <p className="text-xs text-zinc-400">
          Aucune règle&nbsp;: une égalité au score donne une victoire partagée.
        </p>
      ) : null}

      {value.map((rule, i) => (
        <RuleRow
          key={rule.key}
          rule={rule}
          lines={lines}
          onChange={r => replace(i, r)}
          onMove={direction => onChange(moveItem(value, i, direction))}
          canUp={i > 0}
          canDown={i < value.length - 1}
          onRemove={() => onChange(value.filter((_, idx) => idx !== i))}
        />
      ))}

      <button
        type="button"
        onClick={() => onChange([...value, newTieBreakRule()])}
        className={addBtn}
      >
        + Règle de départage
      </button>
    </div>
  );
}

/** One rule: what it is called, which way it ranks, and where its value comes from. */
function RuleRow({
  rule,
  lines,
  onChange,
  onMove,
  canUp,
  canDown,
  onRemove,
}: Readonly<{
  rule: TieBreakRule;
  lines: CategoryDef[] | undefined;
  onChange: (rule: TieBreakRule) => void;
  onMove: (direction: MoveDirection) => void;
  canUp: boolean;
  canDown: boolean;
  onRemove: () => void;
}>) {
  const asked = rule.source === "ask";
  const onLine = rule.source === "category";
  // Still offered to a rule already ranking on a line, so the select never
  // shows a source the rule does not have — saving drops it without a sheet.
  const offerLine = lines !== undefined || onLine;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-black/15 p-2 dark:border-white/15">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={rule.label}
          onChange={e => onChange({ ...rule, label: e.target.value })}
          placeholder="Nom de la règle"
          aria-label="Nom de la règle"
          className={input}
        />
        <MoveButtons onMove={onMove} canUp={canUp} canDown={canDown} />
        <button
          type="button"
          onClick={onRemove}
          aria-label="Supprimer la règle"
          className={removeBtn}
        >
          Suppr.
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        <Field
          className={fieldCol}
          label="Valeur comparée"
          tipLabel={
            offerLine
              ? "Saisie par la table, tour en cours, dernière manche ou feuille de score"
              : "Saisie par la table, tour en cours ou dernière manche"
          }
          tip={
            <>
              <p>
                <strong>Saisie par la table en fin de partie</strong>&nbsp;:
                l&apos;application réclame un nombre à chaque joueur encore à
                égalité, puis les compare.
              </p>
              <p>
                <strong>Celui dont c&apos;est le tour</strong>&nbsp;: rien à
                saisir. L&apos;application sait déjà à qui appartient le tour en
                cours, et cette règle le désigne vainqueur (Catan).
              </p>
              <p>
                <strong>Points de la dernière manche</strong>&nbsp;: rien à
                saisir non plus, pour un jeu compté manche par manche.
                L&apos;application a noté les points de chaque manche, et le
                plus de points à la dernière l&apos;emporte (Luz).
              </p>
              {offerLine ? LINE_TIP : null}
            </>
          }
        >
          {id => (
            <select
              id={id}
              value={rule.source}
              onChange={e => {
                const source = e.target.value as TieBreakSource;

                // A line is picked straight away — the sheet's first — so the
                // rule is never left pointing at nothing.
                onChange(
                  source === "category"
                    ? {
                        ...rule,
                        source,
                        category: rule.category ?? lines?.[0]?.key,
                      }
                    : { ...rule, source },
                );
              }}
              className={select}
            >
              <option value="ask">Saisie par la table en fin de partie</option>
              <option value="currentTurn">Celui dont c&apos;est le tour</option>
              <option value="lastStage">Points de la dernière manche</option>
              {offerLine ? (
                <option value="category">
                  Points d&apos;une ligne de la feuille
                </option>
              ) : null}
            </select>
          )}
        </Field>

        {onLine ? (
          <LineField rule={rule} lines={lines ?? []} onChange={onChange} />
        ) : null}

        {/* Nothing to rank when the app already knows the answer: the player
            holding the turn is the one such a rule favours, always. */}
        {asked ? (
          <Field
            className={fieldCol}
            label="Qui l'emporte"
            tipLabel="Le sens de la comparaison"
            tip={
              <>
                <p>
                  Porte sur la valeur de <em>cette règle</em>, pas sur le score
                  de la partie.
                </p>
                <p>
                  <strong>La plus grande valeur</strong>&nbsp;: le joueur qui en
                  a le plus est départagé devant.
                </p>
                <p>
                  <strong>La plus petite valeur</strong>&nbsp;: c&apos;est celui
                  qui en a le moins qui passe devant.
                </p>
              </>
            }
          >
            {id => (
              <select
                id={id}
                value={rule.direction ?? "highest"}
                onChange={e =>
                  onChange({
                    ...rule,
                    direction: e.target.value as TieBreakRule["direction"],
                  })
                }
                className={select}
              >
                <option value="highest">La plus grande valeur</option>
                <option value="lowest">La plus petite valeur</option>
              </select>
            )}
          </Field>
        ) : null}
      </div>

      {/* Said on the rule itself: the form refuses to save it as it is. */}
      {lacksLine(
        rule,
        (lines ?? []).map(line => line.key),
      ) ? (
        <p className="text-xs text-red-600 dark:text-red-400">
          {lines === undefined
            ? "Ce jeu n'est plus compté par catégories : choisis une autre valeur comparée."
            : "Choisis la ligne dont les points départagent."}
        </p>
      ) : null}

      {asked ? (
        <label className="flex flex-col gap-1 text-[11px] text-zinc-500">
          <span>Aide affichée à la saisie (facultatif)</span>
          <input
            value={rule.help ?? ""}
            onChange={e => onChange({ ...rule, help: e.target.value })}
            placeholder="Ce que la table doit compter"
            className={input}
          />
        </label>
      ) : null}
    </div>
  );
}

/** Which line of the scoresheet a `category` rule ranks on. */
function LineField({
  rule,
  lines,
  onChange,
}: Readonly<{
  rule: TieBreakRule;
  lines: CategoryDef[];
  onChange: (rule: TieBreakRule) => void;
}>) {
  const known = lines.some(line => line.key === rule.category);

  return (
    <Field
      className={fieldCol}
      label="Ligne de la feuille"
      tipLabel="La ligne dont les points départagent"
      tip={
        <>
          <p>
            Le joueur qui a marqué le plus de points sur cette ligne passe
            devant.
          </p>
          <p>
            Si cette ligne est retirée de la feuille, le jeu ne
            s&apos;enregistre plus tant qu&apos;une autre n&apos;est pas
            choisie.
          </p>
        </>
      }
    >
      {id => (
        <select
          id={id}
          value={known ? rule.category : ""}
          onChange={e => onChange({ ...rule, category: e.target.value })}
          className={select}
        >
          {/* A line removed from the sheet since, or none yet: said, rather
              than silently showing the first line as if it were chosen. */}
          {known ? null : <option value="">Choisir une ligne</option>}
          {lines.map(line => (
            <option key={line.key} value={line.key}>
              {line.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
