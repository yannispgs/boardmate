import { describe, expect, it } from "vitest";
import type { Player, PlayerId } from "@/lib/domain";
import { nameTaken } from "./player-name";

function player(id: string, name: string): Player {
  return { id: id as PlayerId, name } as Player;
}

const players = [player("a", "Alice"), player("b", "Bob")];

describe("nameTaken", () => {
  it("finds a name already worn, whatever its case or outer spaces", () => {
    expect(nameTaken(players, "alice")).toBe(true);
    expect(nameTaken(players, "  BOB ")).toBe(true);
    expect(nameTaken(players, "Carole")).toBe(false);
  });

  it("does not hold a player's own name against him", () => {
    expect(nameTaken(players, "ALICE", players[0].id)).toBe(false);
    expect(nameTaken(players, "bob", players[0].id)).toBe(true);
  });
});
