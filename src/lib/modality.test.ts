import { describe, expect, it } from "vitest";
import { initialModality, markModality, modalityOf, touchOnlyDevice, trackModality } from "./modality";

const pointer = (pointerType: string) => Object.assign(new Event("pointerdown"), { pointerType });

describe("input modality", () => {
  it("is touch on a device with only a coarse pointer, keys otherwise", () => {
    // A tablet with no mouse starts without highlighted rows; a laptop with a touch screen keeps
    // them until it is touched, since its keyboard is the likelier way in.
    const device =
      (...yes: string[]) =>
      (q: string) =>
        yes.includes(q);
    expect(initialModality(device("(any-pointer: coarse)"))).toBe("touch");
    expect(initialModality(device("(any-pointer: coarse)", "(any-pointer: fine)"))).toBe("keys");
    expect(initialModality(device())).toBe("keys");
  });

  it("follows a finger and a key, and ignores a mouse", () => {
    // A mouse says nothing: a desktop's rows stay highlighted for the keyboard beside it.
    expect(modalityOf(pointer("touch"))).toBe("touch");
    expect(modalityOf(pointer("pen"))).toBe("touch");
    expect(modalityOf(pointer("mouse"))).toBeNull();
    expect(modalityOf(new Event("keydown"))).toBe("keys");
  });

  it("marks the root as events arrive, and stops", () => {
    const events = new EventTarget();
    const element = { dataset: {} as DOMStringMap } as HTMLElement;
    const stop = trackModality(element, events, (q) => q === "(any-pointer: coarse)");
    expect(element.dataset.input).toBe("touch");
    expect(touchOnlyDevice()).toBe(true);
    events.dispatchEvent(new Event("keydown"));
    expect(element.dataset.input).toBe("keys");
    events.dispatchEvent(pointer("touch"));
    expect(element.dataset.input).toBe("touch");
    markModality("keys");
    expect(element.dataset.input).toBe("keys");
    stop();
    events.dispatchEvent(pointer("touch"));
    expect(element.dataset.input).toBe("keys");
    expect(touchOnlyDevice()).toBe(false);
  });
});
