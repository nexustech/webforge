// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { movedByKey, moveFocusNextFrame, watchMovingKeys } from "./moved-by-key.js";

const press = (key: string, target: EventTarget = document.body) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
const timer = () => new Promise((resolve) => setTimeout(resolve));
/** Past the timers a key's work ends in. */
const answered = async () => {
  for (let each = 0; each < 3; each++) await timer();
};

afterEach(async () => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
  await answered();
});

describe("movedByKey (#2836)", () => {
  it.each([
    "Tab",
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "Home",
    "End",
    "PageUp",
    "PageDown",
    "F6",
  ])("is true while %s is answered, and not after", async (key) => {
    expect(movedByKey()).toBe(false);
    press(key);
    expect(movedByKey()).toBe(true);
    await answered();
    expect(movedByKey()).toBe(false);
  });

  it.each(["Escape", "Enter", " ", "a"])("is false for %j, even straight after Tab", (key) => {
    press("Tab");
    press(key);
    expect(movedByKey()).toBe(false);
  });

  it("is true for a letter in a menu, which goes to the item it starts, but not for a shortcut's", () => {
    const menu = document.body.appendChild(document.createElement("div"));
    menu.setAttribute("role", "menu");
    press("r", menu);
    expect(movedByKey()).toBe(true);
    menu.dispatchEvent(new KeyboardEvent("keydown", { key: "r", ctrlKey: true, bubbles: true }));
    expect(movedByKey()).toBe(false);
  });

  it("holds for a focus moved in a timer set while the key is answered, as Radix's groups do", async () => {
    let seen: boolean | undefined;
    document.body.addEventListener(
      "keydown",
      () => {
        setTimeout(() => {
          seen = movedByKey();
        });
      },
      { once: true },
    );
    press("ArrowRight");
    await answered();
    expect(seen).toBe(true);
  });

  it("isn't ended by an earlier key's timers, and is by a press of the pointer", async () => {
    press("Tab");
    await timer();
    press("Tab");
    // The first key's second timer.
    await timer();
    expect(movedByKey()).toBe(true);
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(movedByKey()).toBe(false);
  });

  it("hears a key that a menu or a dialog stops on its way up", () => {
    const menu = document.body.appendChild(document.createElement("div"));
    menu.addEventListener("keydown", (event) => event.stopImmediatePropagation());
    press("Tab", menu);
    expect(movedByKey()).toBe(true);
  });

  it("hears another window's keys and presses while it's watched, the canvas frame's", async () => {
    const frame = new EventTarget();
    const stop = watchMovingKeys(frame as Window);
    press("Tab", frame);
    expect(movedByKey()).toBe(true);
    frame.dispatchEvent(new PointerEvent("pointerdown"));
    expect(movedByKey()).toBe(false);
    stop();
    press("Tab", frame);
    expect(movedByKey()).toBe(false);
  });
});

describe("moveFocusNextFrame (#2836)", () => {
  /** What {@link movedByKey} says as the focus moves, in a frame long after the key's timers. */
  async function seenIn(start: () => void): Promise<boolean | undefined> {
    let frame: FrameRequestCallback | undefined;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((run) => {
      frame = run;
      return 1;
    });
    let seen: boolean | undefined;
    start();
    moveFocusNextFrame(() => {
      seen = movedByKey();
    });
    await answered();
    expect(movedByKey()).toBe(false);
    frame?.(0);
    // Only for the move itself.
    expect(movedByKey()).toBe(false);
    return seen;
  }

  it("counts as the key's when an arrow asked for it", async () => {
    expect(await seenIn(() => press("ArrowDown"))).toBe(true);
  });

  it("doesn't when a closing menu did", async () => {
    expect(await seenIn(() => press("Escape"))).toBe(false);
  });
});
