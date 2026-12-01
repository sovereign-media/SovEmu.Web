import { describe, expect, it } from "vitest";
import { FIELD, fieldFocus, moveSearch } from "./search";

describe("moveSearch", () => {
  // Three rows: 3 cards, 1 card, 4 cards.
  const rows = [3, 1, 4];
  const at = (row: number, cols = [0, 0, 0]) => ({ row, cols });

  it("enters the first row from the field and leaves it from that row", () => {
    // The field is above every row: up from any row but the first must reach the row above,
    // never jump back to the field past it.
    expect(moveSearch(fieldFocus(rows), "down", rows).row).toBe(0);
    expect(moveSearch(fieldFocus(rows), "right", rows).row).toBe(FIELD);
    expect(moveSearch(at(0), "up", rows).row).toBe(FIELD);
    expect(moveSearch(at(2), "up", rows).row).toBe(1);
  });

  it("moves along a row and stops at its ends", () => {
    // A system's row is its best matches in order: wrapping round would put the worst next to
    // the best.
    expect(moveSearch(at(0), "right", rows).cols[0]).toBe(1);
    expect(moveSearch(at(0), "left", rows).cols[0]).toBe(0);
    expect(moveSearch(at(0, [2, 0, 0]), "right", rows).cols[0]).toBe(2);
  });

  it("comes back to the card a row was left on", () => {
    // As on Home: passing through a row on the way up or down must not lose its place.
    const left = at(2, [2, 0, 3]);
    const up = moveSearch(moveSearch(left, "up", rows), "up", rows);
    expect(up).toEqual({ row: 0, cols: [2, 0, 3] });
    expect(moveSearch(moveSearch(up, "down", rows), "down", rows)).toEqual(left);
  });

  it("stays in the field with nothing found", () => {
    // Down with no rows must not leave the focus on a card that isn't there.
    expect(moveSearch(fieldFocus([]), "down", [])).toEqual(fieldFocus([]));
    expect(moveSearch(at(1), "up", [])).toEqual(fieldFocus([]));
  });
});
