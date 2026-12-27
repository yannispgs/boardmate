import { describe, expect, it } from "vitest";

import type {
  PlayerId,
  ScoringSpec,
  StageScore,
  TieBreakRecord,
  TieBreakRule,
} from "@/lib/domain";
import { categoryOutcome, totalOutcome } from "./end-outcome";
import { ladderOutcome } from "./ladder";
import {
  asPlayed,
  type CorrectedSeat,
  type CorrectionInput,
  climbAsPlayed,
  climbVerdict,
  contenderScores,
  correctedParty,
  correctedTeams,
  crownOrAsk,
  finishedTeams,
  handPicked,
  liveEnded,
  liveProposal,
  savedTieBreak,
  sheetLeaders,
  teamPick,
  tieAsked,
  toggledTeam,
  typedLeader,
  winnerQuestion,
} from "./party-outcome";
import { lastStagePoints } from "./stage-tally";

const ann = "ann" as PlayerId;
const bob = "bob" as PlayerId;
const cid = "cid" as PlayerId;
const dee = "dee" as PlayerId;

const people = [ann, bob, cid, dee].map(id => ({ id }));

/** Reads the scores of a little table, null for a box left empty. */
const scoresOf =
  (scores: Record<string, number | null>) =>
  (id: PlayerId): number | null =>
    scores[id] ?? null;

const HIGH: ScoringSpec = {
  timing: "final",
  entry: "total",
  winCondition: { type: "highest" },
};
const LOW: ScoringSpec = { ...HIGH, winCondition: { type: "lowest" } };

/** Catan: the race to 10 points, level players split by whose turn it is. */
const TURN_RULE: TieBreakRule = {
  key: "tour",
  label: "Celui dont c'est le tour",
  direction: "highest",
  source: "currentTurn",
};

/** Luz: level on the total, the last donne decides. */
const LAST_DONNE: TieBreakRule = {
  key: "derniere",
  label: "Le plus de points sur la dernière donne",
  direction: "highest",
  source: "lastStage",
};

/** Wingspan: level on the sheet, the most food tokens left — asked. */
const FOOD: TieBreakRule = {
  key: "nourriture",
  label: "Le plus de nourriture restante",
  direction: "highest",
  source: "ask",
};

/** Darwin: level on the sheet, the most points in Théories. */
const THEORIES: TieBreakRule = {
  key: "theories",
  label: "Le plus de PV en Théories",
  direction: "highest",
  source: "category",
  category: "theories",
};

const teamSeats = [
  { playerId: ann, team: 1 },
  { playerId: bob, team: 2 },
  { playerId: cid, team: 1 },
  { playerId: dee, team: 2 },
];
const classicSeats = [ann, bob, cid, dee].map(playerId => ({
  playerId,
  team: null,
}));

describe("sheetLeaders", () => {
  it("offers everybody on an unscored game (a co-operative box among them)", () => {
    expect(sheetLeaders(false, "highest", true, people, scoresOf({}))).toEqual(
      people,
    );
  });

  it("names nobody while a score is missing", () => {
    expect(
      sheetLeaders(true, "highest", false, people, scoresOf({ ann: 3 })),
    ).toEqual([]);
  });

  it("names every player level on the best score, in seat order", () => {
    const scores = scoresOf({ ann: 9, bob: 4, cid: 9, dee: 2 });

    expect(sheetLeaders(true, "highest", true, people, scores)).toEqual([
      { id: ann },
      { id: cid },
    ]);
  });

  it("reads the low end on a game won low (Odin)", () => {
    const scores = scoresOf({ ann: 9, bob: 4, cid: 9, dee: 2 });

    expect(sheetLeaders(true, "lowest", true, people, scores)).toEqual([
      { id: dee },
    ]);
  });
});

describe("typedLeader", () => {
  it("crowns nobody while a score is missing", () => {
    expect(
      typedLeader(
        [
          { playerId: ann, score: 12 },
          { playerId: bob, score: null },
        ],
        "highest",
      ),
    ).toBeNull();
  });

  it("crowns the lone leader", () => {
    expect(
      typedLeader(
        [
          { playerId: ann, score: 12 },
          { playerId: bob, score: 15 },
        ],
        "highest",
      ),
    ).toBe(bob);
  });

  it("keeps level leaders uncrowned for the reveal", () => {
    expect(
      typedLeader(
        [
          { playerId: ann, score: 3 },
          { playerId: bob, score: 3 },
          { playerId: cid, score: 8 },
        ],
        "lowest",
      ),
    ).toBeNull();
  });
});

describe("tieAsked and contenderScores", () => {
  const level = totalOutcome(
    [
      { playerId: ann, score: 40 },
      { playerId: bob, score: 40 },
      { playerId: cid, score: 31 },
    ],
    HIGH.winCondition,
    null,
  );

  it("stops on a tie while nobody is crowned", () => {
    expect(tieAsked(level)).toBe(true);
    expect(tieAsked(totalOutcome(level.scores, HIGH.winCondition, cid))).toBe(
      false,
    );
  });

  it("hands every score to the prompt when the whole table contends", () => {
    expect(contenderScores(level)).toEqual({ ann: 40, bob: 40, cid: 31 });
  });

  it("hands only the contenders' scores to it on a climb", () => {
    expect(contenderScores({ ...level, contenders: [ann, cid] })).toEqual({
      ann: 40,
      cid: 31,
    });
  });
});

describe("crownOrAsk", () => {
  it("crowns the one player left", () => {
    expect(crownOrAsk([bob])).toEqual({
      asked: false,
      preselected: [bob],
      tied: false,
    });
  });

  it("asks the table about several level players", () => {
    expect(crownOrAsk([ann, bob])).toEqual({
      asked: true,
      preselected: [],
      tied: true,
    });
  });
});

describe("climbVerdict", () => {
  // Phase 10: Ann and Bob both cleared the top rung, Ann on fewer points.
  const climbed: StageScore[] = [
    { stage: 1, playerId: ann, points: 5, cleared: true },
    { stage: 1, playerId: bob, points: 20, cleared: true },
    { stage: 1, playerId: cid, points: 0, cleared: false },
  ];

  it("crowns the climber alone on the fewest points", () => {
    expect(
      climbVerdict(ladderOutcome([ann, bob, cid], climbed, 1, false)),
    ).toEqual({
      candidates: [ann],
      asked: false,
      preselected: [ann],
      tied: false,
    });
  });

  it("asks among the climbers level on points", () => {
    const level = climbed.map(s =>
      s.playerId === bob ? { ...s, points: 5 } : s,
    );

    expect(
      climbVerdict(ladderOutcome([ann, bob, cid], level, 1, false)),
    ).toEqual({
      candidates: [ann, bob],
      asked: true,
      preselected: [],
      tied: true,
    });
  });

  it("leaves out a climber as high, on more points than the level ones", () => {
    const level = climbed.map(s =>
      s.playerId === ann ? { ...s, points: 20 } : { ...s, cleared: true },
    );
    const verdict = climbVerdict(
      ladderOutcome(
        [ann, bob, cid, dee],
        [
          ...level.filter(s => s.playerId !== cid),
          { stage: 1, playerId: cid, points: 60, cleared: true },
        ],
        1,
        false,
      ),
    );

    expect(verdict.tied).toBe(true);
    expect(verdict.candidates).toEqual([ann, bob]);
    // Cid's team, though as high, isn't in the tie.
    expect(
      finishedTeams(
        [ann, bob, cid, dee],
        [1, 1, 2, 2],
        () => 0,
        HIGH,
        true,
        verdict,
      ).preselected,
    ).toEqual([ann, bob]);
  });

  it("has no candidate on an outcome that names no contender", () => {
    const outcome = totalOutcome([], null, null);

    expect(climbVerdict(outcome).candidates).toEqual([]);
  });
});

describe("winnerQuestion", () => {
  const withRules = { ...HIGH, tieBreak: [FOOD] };

  it("asks on the sheet's leaders, naming the game's rules", () => {
    const leaders = [{ id: ann }, { id: bob }];
    const question = winnerQuestion(withRules, people, leaders, null);

    expect(question.candidates).toBe(leaders);
    expect(question.choice).toEqual({
      asked: true,
      preselected: [],
      rules: [FOOD],
      tied: true,
    });
  });

  it("asks among a count's level candidates, naming the rules (Luz)", () => {
    const question = winnerQuestion(
      { ...HIGH, tieBreak: [LAST_DONNE] },
      people,
      [],
      { candidates: [bob, dee], ...crownOrAsk([bob, dee]) },
    );

    expect(question.candidates).toEqual([{ id: bob }, { id: dee }]);
    expect(question.choice.rules).toEqual([LAST_DONNE]);
    expect(question.choice.asked).toBe(true);
  });

  it("names no rule once the count settles it", () => {
    const question = winnerQuestion(withRules, people, [], {
      candidates: [cid],
      ...crownOrAsk([cid]),
    });

    expect(question.choice).toEqual({
      asked: false,
      preselected: [cid],
      rules: [],
      tied: false,
    });
  });

  it("names no rule for a game that has none", () => {
    const question = winnerQuestion(HIGH, people, [], {
      candidates: [ann, bob],
      ...crownOrAsk([ann, bob]),
    });

    expect(question.choice.rules).toEqual([]);
  });

  it("names no rule when the totals alone were kept (unknown, not level)", () => {
    const question = winnerQuestion(null, people, [], {
      candidates: [ann, bob, cid, dee],
      asked: true,
      preselected: [],
      tied: false,
    });

    expect(question.choice.rules).toEqual([]);
    expect(question.candidates).toEqual(people);
  });
});

describe("finishedTeams", () => {
  const ids = [ann, bob, cid, dee];
  const teams = [1, 2, 1, 2];

  it("sums each team, in team order, and proposes the best one", () => {
    const result = finishedTeams(
      ids,
      teams,
      scoresOf({ ann: 10, bob: 6, cid: 3, dee: 4 }),
      HIGH,
      true,
      null,
    );

    expect(result.totals).toEqual([
      { team: 1, members: [ann, cid], total: 13 },
      { team: 2, members: [bob, dee], total: 10 },
    ]);
    expect(result.preselected).toEqual([ann, cid]);
  });

  it("proposes the low team on a game won low", () => {
    const result = finishedTeams(
      ids,
      teams,
      scoresOf({ ann: 10, bob: 6, cid: 3, dee: 4 }),
      LOW,
      true,
      null,
    );

    expect(result.preselected).toEqual([bob, dee]);
  });

  it("proposes nobody before every score is in, nor on an unscored game", () => {
    const scores = scoresOf({ ann: 10 });

    expect(
      finishedTeams(ids, teams, scores, HIGH, false, null).preselected,
    ).toEqual([]);
    expect(
      finishedTeams(ids, teams, scores, null, true, null).preselected,
    ).toEqual([]);
  });

  // Ann and Cid have the fewest points, which a climb (won low) would crown.
  it.each([
    ["the crowned climber's whole team", crownOrAsk([bob]), [bob], [bob, dee]],
    [
      "every team still level on the climb",
      crownOrAsk([ann, bob]),
      [ann, bob],
      ids,
    ],
    [
      "nobody when the totals alone were kept",
      { asked: true, preselected: [], tied: false },
      ids,
      [],
    ],
  ])("proposes, on a climb, %s", (_case, asked, candidates, expected) => {
    const result = finishedTeams(
      ids,
      teams,
      scoresOf({ ann: 10, bob: 60, cid: 5, dee: 80 }),
      LOW,
      true,
      { candidates, ...asked },
    );

    expect(result.preselected).toEqual(expected);
  });
});

describe("correctedTeams and teamPick", () => {
  const scores = scoresOf({ ann: 5, bob: 4, cid: 3, dee: 4 });

  it("is nothing in a classic party", () => {
    expect(
      correctedTeams("classic", classicSeats, scores, [], "highest", null),
    ).toBeNull();
  });

  it("is nothing when a seat plays in no team", () => {
    expect(
      correctedTeams("teams", classicSeats, scores, [], "highest", null),
    ).toBeNull();
  });

  it("asks about level teams, keeping the one crowned before", () => {
    const team = correctedTeams(
      "teams",
      teamSeats,
      scores,
      [bob, dee],
      "highest",
      null,
    );

    expect(team?.asked).toBe(true);
    expect(team?.preselected).toEqual([bob, dee]);
  });

  it("ranks a climb by its crowned climbers (Phase 10 in teams)", () => {
    const climb = { ...totalOutcome([], null, null), winners: [cid] };
    const team = correctedTeams(
      "teams",
      teamSeats,
      scoresOf({ ann: 50, bob: 0, cid: 40, dee: 0 }),
      [],
      "lowest",
      climb,
    );

    expect(team).toMatchObject({ asked: false, preselected: [ann, cid] });
  });

  it("crowns the lone best team whatever the table picks", () => {
    const team = {
      asked: false,
      candidates: [],
      preselected: [ann, cid],
    };

    expect(teamPick(team, [bob])).toEqual([ann, cid]);
  });

  it("keeps the table's pick to the level teams, the preselection untouched", () => {
    const team = {
      asked: true,
      candidates: [
        { team: 1, members: [ann, cid], total: 8, rank: 1 },
        { team: 2, members: [bob, dee], total: 8, rank: 1 },
      ],
      preselected: [ann, cid, bob, dee],
    };

    expect(teamPick(team, null)).toEqual([ann, cid, bob, dee]);
    expect(teamPick(team, [bob, dee, "zoe" as PlayerId])).toEqual([bob, dee]);
  });
});

describe("toggledTeam", () => {
  const totals = [
    { team: 1, members: [ann, cid], total: 8 },
    { team: 2, members: [bob, dee], total: 8 },
  ];

  it("lights a whole team", () => {
    expect(toggledTeam(totals, [ann, cid], 2)).toEqual([ann, cid, bob, dee]);
  });

  it("darkens a team already lit", () => {
    expect(toggledTeam(totals, [ann, cid, bob, dee], 1)).toEqual([bob, dee]);
  });

  it("changes nothing for a team that is not offered", () => {
    expect(toggledTeam(totals, [ann, cid], 3)).toEqual([ann, cid]);
  });
});

describe("asPlayed and climbAsPlayed", () => {
  const classic = { mode: "classic" as const, seats: classicSeats };
  const inTeams = { mode: "teams" as const, seats: teamSeats };
  const sheet = categoryOutcome(
    [{ key: "oiseaux", label: "Oiseaux" }],
    {
      ann: { oiseaux: 9 },
      bob: { oiseaux: 6 },
      cid: { oiseaux: 1 },
      dee: { oiseaux: 6 },
    },
    [ann, bob, cid, dee],
  );

  it("leaves a classic party as it came out", () => {
    expect(asPlayed(sheet, classic)).toBe(sheet);
    expect(climbAsPlayed(sheet, classic, "lowest")).toBe(sheet);
  });

  it("crowns the best team on a sheet, read highest-first", () => {
    const played = asPlayed(sheet, inTeams);

    expect(played.winners).toEqual([bob, dee]);
    expect(played.teams?.map(t => t.total)).toEqual([12, 10]);
  });

  it("crowns the team of the crowned climber", () => {
    const climb = { ...sheet, winners: [cid] };

    expect(climbAsPlayed(climb, inTeams, "lowest").winners).toEqual([ann, cid]);
  });

  it("reads totals in the direction given (Odin, won low)", () => {
    const odin = totalOutcome(sheet.scores, LOW.winCondition, null);

    expect(asPlayed(odin, inTeams, "lowest").winners).toEqual([ann, cid]);
  });
});

describe("savedTieBreak", () => {
  const record: TieBreakRecord = { tied: [ann, bob], steps: [], shared: true };

  it("writes the tie-break of a classic party", () => {
    expect(savedTieBreak("classic", record)).toBe(record);
  });

  it("writes none in teams", () => {
    expect(savedTieBreak("teams", record)).toBeNull();
  });
});

describe("handPicked", () => {
  it("crowns whole teams in teams, with no tie-break", () => {
    expect(handPicked({ mode: "teams", seats: teamSeats }, [bob])).toEqual({
      winners: [bob, dee],
      tieBreak: null,
    });
  });

  it("crowns one player with nothing to explain", () => {
    expect(handPicked({ mode: "classic", seats: classicSeats }, [cid])).toEqual(
      { winners: [cid], tieBreak: null },
    );
  });

  it("records several names as a shared victory", () => {
    expect(
      handPicked({ mode: "classic", seats: classicSeats }, [ann, dee]),
    ).toEqual({
      winners: [ann, dee],
      tieBreak: { tied: [ann, dee], steps: [], shared: true },
    });
  });
});

describe("liveProposal (a race to a target)", () => {
  it("hands Catan's tie to whoever holds the turn", () => {
    const proposal = liveProposal(
      { mode: "classic", seats: classicSeats },
      { ann: 10, bob: 10, cid: 7 },
      [TURN_RULE],
      bob,
    );

    expect(proposal.team).toBeNull();
    expect(proposal.winners).toEqual([bob]);
    expect(proposal.tieBreak?.tied).toEqual([ann, bob]);
    expect(proposal.shownTieBreak).toBe(proposal.tieBreak);
  });

  it("proposes the lone leader with no tie-break", () => {
    const proposal = liveProposal(
      { mode: "classic", seats: classicSeats },
      { ann: 12, bob: 10 },
      [],
      null,
    );

    expect(proposal.winners).toEqual([ann]);
    expect(proposal.tieBreak).toBeNull();
  });

  it("proposes the best team on the live totals, explaining no tie-break", () => {
    const proposal = liveProposal(
      { mode: "teams", seats: teamSeats },
      { ann: 10, bob: 10, cid: 2, dee: 5 },
      [TURN_RULE],
      ann,
    );

    expect(proposal.team?.winners).toEqual([bob, dee]);
    expect(proposal.winners).toEqual([bob, dee]);
    expect(proposal.tieBreak?.tied).toEqual([ann, bob]);
    expect(proposal.shownTieBreak).toBeNull();
  });
});

describe("liveEnded", () => {
  const record: TieBreakRecord = { tied: [ann, bob], steps: [], shared: false };
  const scores = [
    { playerId: ann, score: 10 },
    { playerId: bob, score: 9 },
    { playerId: cid, score: 3 },
    { playerId: dee, score: 6 },
  ];

  it("keeps the confirmed winners and their tie-break in a classic party", () => {
    expect(
      liveEnded(
        { mode: "classic", seats: classicSeats },
        [ann],
        scores,
        record,
      ),
    ).toEqual({ winners: [ann], tieBreak: record });
  });

  it("crowns the best team on the live totals in teams", () => {
    expect(
      liveEnded({ mode: "teams", seats: teamSeats }, [ann], scores, record),
    ).toEqual({ winners: [bob, dee], tieBreak: null });
  });

  it("falls back on the confirmed winners when a seat has no team", () => {
    expect(
      liveEnded({ mode: "teams", seats: classicSeats }, [ann], scores, record),
    ).toEqual({ winners: [ann], tieBreak: null });
  });
});

describe("correctedParty", () => {
  /** The recorded table: Ann crowned on 20, Bob 15, Cid 8. */
  function seat(
    playerId: PlayerId,
    score: number,
    isWinner = false,
    team: number | null = null,
  ): CorrectedSeat {
    return { playerId, score, isWinner, team };
  }

  const table = [{ id: ann }, { id: bob }, { id: cid }];
  const recorded = [seat(ann, 20, true), seat(bob, 15), seat(cid, 8)];

  function correction(
    patch: Partial<CorrectionInput<{ id: PlayerId }>>,
    scores: Record<string, number | null>,
  ): CorrectionInput<{ id: PlayerId }> {
    const scoring = patch.scoring ?? HIGH;
    const scoreOf = scoresOf(scores);
    const complete = table.every(p => scoreOf(p.id) !== null);

    return {
      scoring,
      mode: "classic",
      seats: recorded,
      players: table,
      leaders: sheetLeaders(
        true,
        scoring.winCondition.type,
        complete,
        table,
        scoreOf,
      ),
      scoreOf,
      breakdownOf: () => null,
      complete,
      climb: null,
      lastStage: {},
      record: null,
      picked: null,
      ...patch,
    };
  }

  it("crowns the lone leader of the corrected sheet", () => {
    const party = correctedParty(correction({}, { ann: 12, bob: 15, cid: 8 }));

    expect(party.choice.asked).toBe(false);
    expect(party.winners).toEqual([bob]);
    expect(party.after).toEqual({ ann: 12, bob: 15, cid: 8 });
    expect(party.team).toBeNull();
    expect(party.tieBreak).toBeNull();
  });

  it("keeps the old decision, and its tie-break, while the level group stands", () => {
    const record: TieBreakRecord = {
      tied: [ann, bob],
      steps: [],
      shared: false,
    };
    const party = correctedParty(
      correction(
        { seats: [seat(ann, 20, true), seat(bob, 20), seat(cid, 8)], record },
        { ann: 20, bob: 20, cid: 11 },
      ),
    );

    expect(party.choice.asked).toBe(true);
    expect(party.candidates).toEqual([{ id: ann }, { id: bob }]);
    expect(party.winners).toEqual([ann]);
    expect(party.tieBreak).toBe(record);
  });

  it("lets the table's pick have the last word", () => {
    const party = correctedParty(
      correction(
        {
          seats: [seat(ann, 20, true), seat(bob, 20), seat(cid, 8)],
          picked: [ann, bob],
        },
        { ann: 20, bob: 20, cid: 8 },
      ),
    );

    expect(party.winners).toEqual([ann, bob]);
    expect(party.tieBreak).toBeNull();
  });

  describe("still level on corrected lines (Darwin's Théories)", () => {
    const darwin = {
      ...HIGH,
      entry: "categories",
      tieBreak: [THEORIES],
    } as ScoringSpec;
    // Ann crowned on « Ann 12 » in Théories, both on 20.
    const record: TieBreakRecord = {
      tied: [ann, bob],
      steps: [
        {
          key: "theories",
          label: THEORIES.label,
          values: { ann: 12, bob: 10 },
          survivors: [ann],
        },
      ],
      shared: false,
    };
    const lines: Record<string, Record<string, number>> = {
      ann: { theories: 8, decouvertes: 12 },
      bob: { theories: 10, decouvertes: 10 },
    };
    const level = { ann: 20, bob: 20, cid: 6 };
    const base = {
      scoring: darwin,
      seats: [seat(ann, 20, true), seat(bob, 20), seat(cid, 6)],
      record,
      breakdownOf: (id: PlayerId) => lines[id] ?? null,
    };

    it("crowns again on the corrected line, recording the new step", () => {
      const party = correctedParty(correction(base, level));

      expect(party.winners).toEqual([bob]);
      expect(party.tieBreak?.steps[0].survivors).toEqual([bob]);
      expect(party.tieBreak?.shared).toBe(false);
    });

    it("keeps who was level, but no step, when the table picks otherwise", () => {
      const party = correctedParty(
        correction({ ...base, picked: [ann, bob] }, level),
      );

      expect(party.winners).toEqual([ann, bob]);
      expect(party.tieBreak).toEqual({
        tied: [ann, bob],
        steps: [],
        shared: true,
      });
    });

    it("waits for every score before running the rules again", () => {
      const party = correctedParty(
        correction(base, { ann: 20, bob: 20, cid: null }),
      );

      expect(party.choice.asked).toBe(false);
      expect(party.winners).toEqual([]);
      expect(party.tieBreak).toBeNull();
    });
  });

  it("replays the last donne when the totals stay level (Luz)", () => {
    const luz = { ...HIGH, tieBreak: [LAST_DONNE] };
    const donnes: StageScore[] = [
      { stage: 1, playerId: ann, points: 10 },
      { stage: 1, playerId: bob, points: 12 },
      { stage: 1, playerId: cid, points: 3 },
      { stage: 2, playerId: ann, points: 10 },
      { stage: 2, playerId: bob, points: 8 },
      { stage: 2, playerId: cid, points: 3 },
    ];
    const record: TieBreakRecord = {
      tied: [ann, bob],
      steps: [
        {
          key: LAST_DONNE.key,
          label: LAST_DONNE.label,
          values: { ann: 6, bob: 9 },
          survivors: [bob],
        },
      ],
      shared: false,
    };
    const party = correctedParty(
      correction(
        {
          scoring: luz,
          seats: [seat(ann, 20), seat(bob, 20, true), seat(cid, 6)],
          lastStage: lastStagePoints(donnes),
          record,
        },
        { ann: 20, bob: 20, cid: 6 },
      ),
    );

    expect(party.winners).toEqual([ann]);
    expect(party.tieBreak?.steps[0].values).toEqual({ ann: 10, bob: 8 });
  });

  it("reads a game won low at its low end (Odin by manche)", () => {
    const party = correctedParty(
      correction(
        {
          scoring: LOW,
          seats: [seat(ann, 9, true), seat(bob, 14), seat(cid, 30)],
        },
        { ann: 11, bob: 10, cid: 30 },
      ),
    );

    expect(party.winners).toEqual([bob]);
  });

  describe("a climb (Phase 10)", () => {
    const climbed: StageScore[] = [
      { stage: 1, playerId: ann, points: 15, cleared: true },
      { stage: 1, playerId: bob, points: 15, cleared: true },
      { stage: 1, playerId: cid, points: 30, cleared: false },
    ];
    const climb = ladderOutcome([ann, bob, cid], climbed, 1, false);
    const phase10 = { ...LOW, tieBreak: [FOOD] };

    it("asks among the level climbers alone, naming the rules, never replaying them", () => {
      const record: TieBreakRecord = {
        tied: [ann, bob],
        steps: [],
        shared: false,
      };
      const party = correctedParty(
        correction(
          {
            scoring: phase10,
            seats: [seat(ann, 15, true), seat(bob, 15), seat(cid, 30)],
            climb,
            record,
          },
          { ann: 15, bob: 15, cid: 30 },
        ),
      );

      expect(party.candidates).toEqual([{ id: ann }, { id: bob }]);
      expect(party.choice.rules).toEqual([FOOD]);
      expect(party.winners).toEqual([ann]);
      expect(party.tieBreak).toBe(record);
    });

    /** Ann and Bob level on the top rung, recorded with Ann crowned on it. */
    function levelClimb(cidScore: number, cidCleared: boolean) {
      const record: TieBreakRecord = {
        tied: [ann, bob],
        steps: [],
        shared: false,
      };
      const stages = climbed.map(s =>
        s.playerId === cid
          ? { ...s, points: cidScore, cleared: cidCleared }
          : s,
      );
      const party = correctedParty(
        correction(
          {
            scoring: phase10,
            seats: [seat(ann, 15, true), seat(bob, 15), seat(cid, 30)],
            climb: ladderOutcome([ann, bob, cid], stages, 1, false),
            record,
          },
          { ann: 15, bob: 15, cid: cidScore },
        ),
      );

      return { party, record };
    }

    it("keeps the tie-break when a player lower on the climb has fewer points", () => {
      const { party, record } = levelClimb(5, false);

      expect(party.winners).toEqual([ann]);
      expect(party.tieBreak).toBe(record);
    });

    it("keeps the tie-break when a third climber made it on more points", () => {
      const { party, record } = levelClimb(25, true);

      expect(party.tieBreak).toBe(record);
    });

    it("drops the tie-break once a third climber is level too", () => {
      const { party } = levelClimb(15, true);

      expect(party.tieBreak).toBeNull();
    });

    it("crowns its winner once the climb settles it", () => {
      const settled = ladderOutcome(
        [ann, bob, cid],
        climbed.map(s => (s.playerId === bob ? { ...s, points: 25 } : s)),
        1,
        false,
      );
      const party = correctedParty(
        correction(
          { scoring: phase10, climb: settled },
          { ann: 15, bob: 25, cid: 30 },
        ),
      );

      expect(party.choice.asked).toBe(false);
      expect(party.winners).toEqual([ann]);
    });
  });

  describe("in teams", () => {
    const seats = [
      seat(ann, 6, true, 1),
      seat(bob, 5, false, 2),
      seat(cid, 4, true, 1),
      seat(dee, 5, false, 2),
    ];
    const four = [...table, { id: dee }];

    it("crowns the lone best team and writes no tie-break", () => {
      const party = correctedParty({
        ...correction({}, { ann: 1, bob: 5, cid: 1, dee: 5 }),
        mode: "teams",
        seats,
        players: four,
        record: { tied: [bob, dee], steps: [], shared: true },
        picked: [ann],
      });

      expect(party.team?.asked).toBe(false);
      expect(party.winners).toEqual([bob, dee]);
      expect(party.tieBreak).toBeNull();
    });

    it("keeps the level team crowned before", () => {
      const party = correctedParty({
        ...correction({}, { ann: 6, bob: 5, cid: 4, dee: 5 }),
        mode: "teams",
        seats,
        players: four,
      });

      expect(party.team?.asked).toBe(true);
      expect(party.winners).toEqual([ann, cid]);
    });
  });
});
