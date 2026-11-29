import { describe, expect, it } from "vitest";
import { buildText, pageIsStale, shortCommit, webBuildText } from "./about";

describe("the about page", () => {
  it("names the build", () => {
    const local = { version: "0.1.0", revision: null, built: null, libretroRelease: "1.22.2" };
    expect(buildText(local)).toBe("0.1.0 · local build");
    expect(
      buildText({ ...local, revision: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678", built: "2026-11-22T13:09:37Z" }),
    ).toBe("0.1.0 · a1b2c3d · built 22 Nov 2026");
  });

  it("names the web client's own build", () => {
    // The bundle is released apart from the server, so the About page shows both: which one a
    // browser has is what tells a stale page from a stale image.
    expect(webBuildText("v0.1.0")).toBe("v0.1.0");
    expect(webBuildText("v0.2.0-rc.1")).toBe("v0.2.0-rc.1");
    expect(webBuildText("bleeding@a1b2c3d4e5f60718293a4b5c6d7e8f9012345678")).toBe("bleeding · a1b2c3d");
    expect(webBuildText("")).toBe("local build");
  });

  it("tells a page left open across an upgrade", () => {
    const bleeding = "bleeding@a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
    expect(pageIsStale("v0.1.0", "v0.2.0")).toBe(true);
    expect(pageIsStale(bleeding, "bleeding@0863ee3700978e826b0d95b72d4742e537a7325b")).toBe(true);
    expect(pageIsStale("v0.1.0", "v0.1.0")).toBe(false);
    expect(pageIsStale(bleeding, bleeding)).toBe(false);
    // A page built by hand, or a server run from a checkout, cannot say: never stale.
    expect(pageIsStale("", "v0.1.0")).toBe(false);
    expect(pageIsStale("v0.1.0", null)).toBe(false);
  });

  it("shortens commits", () => {
    expect(shortCommit("0863ee3700978e826b0d95b72d4742e537a7325b")).toBe("0863ee370097");
  });
});
