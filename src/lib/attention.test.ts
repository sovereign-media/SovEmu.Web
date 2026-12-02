import { describe, expect, it } from "vitest";
import type { AttentionItem } from "./api";
import { detailText, itemName, kindFrom, tally } from "./attention";

const item = (over: Partial<AttentionItem>): AttentionItem => ({
  gameId: 1,
  system: "psx",
  title: "Big",
  path: "psx/Big (Disc 1).chd",
  detail: "",
  ...over,
});

describe("the library's problems", () => {
  it("sums each kind, leaving out what the Game information page counts", () => {
    const { totals, systems } = tally(
      [
        { kind: "DUPLICATE", system: "gba", count: 2 },
        { kind: "DUPLICATE", system: "nes", count: 3 },
        { kind: "NO_BOX_ART", system: "gba", count: 1 },
      ],
      "DUPLICATE",
    );
    expect(totals).toEqual({ DUPLICATE: 5, MISSING_PARTS: 0, UNRECOGNISED: 0 });
    expect(systems).toEqual([
      { system: "gba", count: 2 },
      { system: "nes", count: 3 },
    ]);
  });

  it("names a game by its title and a file by its name", () => {
    expect(itemName(item({}))).toBe("Big");
    expect(itemName(item({ gameId: null, title: "", path: "nes/notes.abc" }))).toBe("notes.abc");
  });

  it("says each kind's detail in words, and reads the kind from the URL", () => {
    expect(detailText("DUPLICATE", item({ detail: "USA" }))).toBe("Tags: USA");
    expect(detailText("DUPLICATE", item({}))).toBe("No tags");
    expect(detailText("MISSING_PARTS", item({ detail: "disc 2" }))).toBe("Missing disc 2");
    expect(kindFrom("MISSING_PARTS")).toBe("MISSING_PARTS");
    // A kind the Library page does not list is its first.
    expect(kindFrom("NO_VIDEO")).toBe("DUPLICATE");
  });
});
