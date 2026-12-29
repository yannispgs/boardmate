import {
  type AlertEmail,
  defang,
  escapeHtml,
  PARIS_DATE,
} from "@/lib/security/alert-email";
import type { CspViolation } from "@/lib/security/csp-report";

/** What a blocked item may mean, by the first pattern its directive matches. */
const MEANINGS: Array<[RegExp, string]> = [
  [
    /^base-uri/,
    "Quelque chose a voulu changer l'adresse d'où la page charge ses fichiers, ce qui peut servir à détourner ses scripts. L'appli ne le fait jamais d'elle-même : c'est un cas à regarder de près.",
  ],
  [
    /^(script|worker|object)-src/,
    "Un script non prévu a voulu s'exécuter. C'est le cas à regarder de plus près : un oubli lors d'une mise à jour de l'appli, un logiciel installé sur l'appareil ou, plus rarement, une tentative de piratage.",
  ],
  [
    /^(style|font|img|media|manifest)-src/,
    "Une image, un son, une police ou un style non prévu a voulu se charger. C'est le plus souvent un oubli lors d'une mise à jour de l'appli, rarement une attaque.",
  ],
  [
    /^(connect-src|form-action)/,
    "La page a voulu échanger des données avec une adresse non prévue : un service ajouté sans être autorisé ou, plus rarement, une tentative de vol de données.",
  ],
  [
    /^frame-ancestors/,
    "Un autre site a voulu afficher Boardmate dans une de ses pages, ce qui peut servir à piéger des clics. Le navigateur ne dit pas lequel.",
  ],
];

const OTHER_MEANING =
  "La page a voulu charger un élément non prévu : le plus souvent un oubli lors d'une mise à jour de l'appli.";

/** What a report names instead of an address, in plain words. */
const KEYWORDS: Record<string, string> = {
  inline: "inline (code écrit dans la page)",
  eval: "eval (code fabriqué par la page)",
  "wasm-eval": "wasm-eval (programme fabriqué par la page)",
  data: "data (contenu écrit dans une adresse)",
  blob: "blob (fichier fabriqué par la page)",
  filesystem: "filesystem (fichier gardé par le navigateur)",
  about: "about (page interne du navigateur)",
  self: "Boardmate lui-même",
  unusual: "adresse de forme inhabituelle (non affichée)",
  other: "origine non précisée",
};

/** A blocked item or a source, in words or as an inert address. */
function originText(origin: string): string {
  return KEYWORDS[origin] ?? defang(origin);
}

/** Days without a new e-mail about the same thing (`reserve_csp_alert`). */
function silenceDays(directive: string): number {
  return directive.startsWith("script-src") ? 7 : 30;
}

const DEFANGED =
  "Les adresses des autres sites sont déformées exprès (« [://] », « [.] ») pour que la messagerie n'en fasse pas des liens : elles peuvent être dangereuses, ne les ouvre pas.";

/**
 * The e-mail that tells the owner a browser blocked something. It holds no
 * link; addresses are defanged in both bodies, so that mail clients make none
 * out of them, and everything is escaped in HTML.
 */
export function cspAlertEmail(
  { directive, blocked, page, source }: CspViolation,
  at: Date,
): AlertEmail {
  const subject = `Boardmate — contenu bloqué (${directive})`;
  const intro =
    "Un navigateur signale que la protection de Boardmate a bloqué un contenu non prévu.";
  const lines: Array<[string, string]> = [
    ["Page", page === "other" ? "inconnue de l'appli" : page],
    ["Bloqué", originText(blocked)],
    ...(source ? [["Venant de", originText(source)] as [string, string]] : []),
    ["Règle", directive],
    ["Date", PARIS_DATE.format(at)],
  ];
  const meaning = MEANINGS.find(([pattern]) => pattern.test(directive));
  const paragraphs = [
    ...(`${blocked} ${source}`.includes("://") ? [DEFANGED] : []),
    meaning?.[1] ?? OTHER_MEANING,
    "Le contenu a été bloqué : il n'y a rien d'urgent à faire. Un signalement peut être faux : à vérifier avant d'en tirer une conclusion.",
    `Le même blocage ne sera pas signalé à nouveau pendant ${silenceDays(directive)} jours, et il part au plus 3 alertes par jour. Les autres sont en général dans les journaux du serveur.`,
  ];

  return {
    subject,
    text: [
      intro,
      "",
      ...lines.map(([label, value]) => `${label} : ${value}`),
      ...paragraphs.flatMap(paragraph => ["", paragraph]),
      "",
    ].join("\n"),
    html: [
      `<p>${escapeHtml(intro)}</p>`,
      "<ul>",
      ...lines.map(
        ([label, value]) => `<li>${label} : ${escapeHtml(value)}</li>`,
      ),
      "</ul>",
      ...paragraphs.map(paragraph => `<p>${escapeHtml(paragraph)}</p>`),
    ].join("\n"),
  };
}
