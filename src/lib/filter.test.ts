import { describe, expect, it } from "vitest";
import SHADER from "./display-filters.glsl?raw";
import {
  displayFilterSystems,
  drawnOnCanvas,
  FILTERS,
  filterMode,
  fragmentShader,
  systemFilter,
  viewport,
  withFilter,
} from "./filter";

describe("display filters", () => {
  it("lists six filters, Sharp first, as every client does", () => {
    expect(FILTERS.map((f) => f.mode)).toEqual(["SHARP", "SMOOTH", "SCANLINES", "CRT", "LCD", "COMPOSITE"]);
  });

  it("draws a filter the server names that this build does not know as Sharp", () => {
    expect(filterMode("CRT")).toBe("CRT");
    expect(filterMode("XBR")).toBe("SHARP");
    expect(filterMode(null)).toBe("SHARP");
  });

  it("takes a system's filter from the list, Sharp for a system without one", () => {
    const list = [{ system: "snes", filter: "CRT" }];
    expect(systemFilter(list, "snes")).toBe("CRT");
    expect(systemFilter(list, "gba")).toBe("SHARP");
  });

  it("keeps the list as the server does: one per system, none for Sharp", () => {
    const list = [{ system: "snes", filter: "CRT" }];
    expect(withFilter(list, "gba", "LCD")).toEqual([
      { system: "gba", filter: "LCD" },
      { system: "snes", filter: "CRT" },
    ]);
    expect(withFilter(list, "snes", "SCANLINES")).toEqual([{ system: "snes", filter: "SCANLINES" }]);
    expect(withFilter(list, "snes", "SHARP")).toEqual([]);
  });

  it("leaves Sharp and Smooth to the video element and draws the rest", () => {
    expect(FILTERS.filter((f) => drawnOnCanvas(f.mode)).map((f) => f.mode)).toEqual([
      "SCANLINES",
      "CRT",
      "LCD",
      "COMPOSITE",
    ]);
  });

  it("compiles each filter from the reference shader with its own number", () => {
    const source = fragmentShader("LCD");
    expect(source).toContain("#define FILTER 4");
    expect(source).toContain(SHADER);
    expect(source.indexOf("vec3 frame(")).toBeLessThan(source.indexOf(SHADER));
  });
});

describe("the account menu's display filters", () => {
  it("lists systems with games and any with a filter of its own", () => {
    const systems = [
      { id: "nes", gameCount: 3 },
      { id: "snes", gameCount: 0 },
      { id: "gb", gameCount: 0 },
    ];
    const shown = displayFilterSystems(systems, [{ system: "snes", filter: "CRT" }]);
    expect(shown.map((s) => s.id)).toEqual(["nes", "snes"]);
  });

  it("draws a preview at the game's own size, centred on its canvas", () => {
    // No drawn size: the whole canvas.
    expect(viewport(400, 300, null, 2)).toEqual([0, 0, 400, 300]);
    // A 1440x1080 picture (CSS px) on a 400x300 canvas at 1x: its middle shows.
    expect(viewport(400, 300, { width: 1440, height: 1080 }, 1)).toEqual([-520, -390, 1440, 1080]);
    // Device pixels: the drawn size is scaled, the canvas is already in them.
    expect(viewport(800, 600, { width: 1440, height: 1080 }, 2)).toEqual([-1040, -780, 2880, 2160]);
  });
});
