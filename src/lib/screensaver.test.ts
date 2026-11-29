import { describe, expect, it } from "vitest";
import type { Game, SystemSummary } from "./api";
import { formatPlayers, formatReleaseDate } from "./games";
import { pickGame, pickSystem } from "./screensaver";

const system = (id: string, gameCount: number) => ({ id, gameCount }) as SystemSummary;
const game = (id: number, video: string | null, image: string | null) => ({ id, video, image }) as Game;

describe("screensaver", () => {
  it("weights systems by their games", () => {
    const systems = [system("nes", 0), system("snes", 1), system("gb", 3)];
    expect(pickSystem(systems, () => 0)?.id).toBe("snes");
    expect(pickSystem(systems, () => 0.3)?.id).toBe("gb");
    expect(pickSystem(systems, () => 0.99)?.id).toBe("gb");
    expect(pickSystem([system("nes", 0)])).toBeNull();
  });

  it("picks only games with something to show", () => {
    const games = [game(1, null, null), game(2, "/v", null), game(3, null, "/i")];
    expect(pickGame(games, () => 0)?.id).toBe(2);
    expect(pickGame(games, () => 0.9)?.id).toBe(3);
    expect(pickGame([game(1, null, null)])).toBeNull();
  });
});

describe("game facts", () => {
  it("formats release dates", () => {
    expect(formatReleaseDate("1991-03-14")).toBe("March 14, 1991");
    expect(formatReleaseDate("1991-03")).toBe("March 1991");
    expect(formatReleaseDate("1991")).toBe("1991");
    expect(formatReleaseDate("91")).toBeNull();
    expect(formatReleaseDate(null)).toBeNull();
  });

  it("formats players", () => {
    expect(formatPlayers("1")).toBe("1 player");
    expect(formatPlayers("1 - 2")).toBe("1-2 players");
    expect(formatPlayers("2")).toBe("2 players");
    expect(formatPlayers("1 to 4")).toBe("Up to 4 players");
    expect(formatPlayers(null)).toBeNull();
  });
});
