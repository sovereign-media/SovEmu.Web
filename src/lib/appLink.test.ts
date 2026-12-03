import { describe, expect, it } from "vitest";
import { appLink, onAndroid } from "./appLink";

describe("appLink", () => {
  it("keeps the server's host and port, the path and the query, on the app's scheme", () => {
    // The app finds the account by host and port, and the screen by the web client's own path
    // and query: losing either would open the wrong server or nothing.
    expect(appLink("http://192.168.1.5:8080/system/?id=snes&game=42")).toBe(
      "sovemu://192.168.1.5:8080/system/?id=snes&game=42",
    );
    expect(appLink("https://games.example.com/?details=7")).toBe("sovemu://games.example.com/?details=7");
    expect(appLink("https://games.example.com/search/?q=mario%20kart")).toBe(
      "sovemu://games.example.com/search/?q=mario%20kart",
    );
  });

  it("drops the hash, which only scrolls the web page", () => {
    expect(appLink("https://games.example.com/system/?id=nes#top")).toBe("sovemu://games.example.com/system/?id=nes");
  });

  it("offers no link on a screen the app has no link for", () => {
    // The player would start the game a second time, and the admin pages are web-only.
    expect(appLink("https://games.example.com/play/?game=3&start=new")).toBeNull();
    expect(appLink("https://games.example.com/admin/")).toBeNull();
    expect(appLink("https://games.example.com/login/")).toBeNull();
    expect(appLink("not a url")).toBeNull();
  });
});

describe("onAndroid", () => {
  it("is true only for an Android browser", () => {
    const android =
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    expect(onAndroid(android)).toBe(true);
    const iphone =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
    expect(onAndroid(iphone)).toBe(false);
    expect(onAndroid("")).toBe(false);
  });
});
