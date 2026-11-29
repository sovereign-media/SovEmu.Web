import { describe, expect, it } from "vitest";
import { Idle } from "./idle";

describe("idle", () => {
  const at = () => {
    let now = 0;
    const idle = new Idle(() => now);
    return { idle, pass: (ms: number) => (now += ms) };
  };

  it("shows after the minutes without input, and input ends it", () => {
    const { idle, pass } = at();
    pass(4 * 60_000);
    idle.check(5);
    expect(idle.on).toBe(false);
    pass(60_000);
    idle.check(5);
    expect(idle.on).toBe(true);
    expect(idle.input()).toBe(true);
    expect(idle.on).toBe(false);
    expect(idle.input()).toBe(false);
  });

  it("never shows for 0 or in the background", () => {
    const { idle, pass } = at();
    pass(60 * 60_000);
    idle.check(0);
    expect(idle.on).toBe(false);
    idle.stopped();
    idle.check(5);
    expect(idle.on).toBe(false);
    idle.started();
    idle.check(5);
    expect(idle.on).toBe(false);
  });

  it("sleeps after playing a while", () => {
    const { idle, pass } = at();
    pass(5 * 60_000);
    idle.check(5);
    pass(14 * 60_000);
    idle.check(5);
    expect(idle.asleep).toBe(false);
    pass(60_000);
    idle.check(5);
    expect(idle.asleep).toBe(true);
    idle.input();
    expect(idle.asleep).toBe(false);
  });

  it("restarts the wait", () => {
    const { idle, pass } = at();
    pass(4 * 60_000);
    idle.restart();
    pass(2 * 60_000);
    idle.check(5);
    expect(idle.on).toBe(false);
  });
});
