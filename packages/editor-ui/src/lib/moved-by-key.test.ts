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
    expect(movedByKey(document.body)).toBe(false);
    press(key);
    expect(movedByKey(document.body)).toBe(true);
    await answered();
    expect(movedByKey(document.body)).toBe(false);
  });

  it.each(["Escape", "Enter", " ", "a"])("is false for %j, even straight after Tab", (key) => {
    press("Tab");
    press(key);
    expect(movedByKey(document.body)).toBe(false);
  });

  it("is true for a letter in a menu, which goes to the item it starts, but not for a shortcut's", () => {
    const menu = document.body.appendChild(document.createElement("div"));
    menu.setAttribute("role", "menu");
    press("r", menu);
    expect(movedByKey(document.body)).toBe(true);
    menu.dispatchEvent(new KeyboardEvent("keydown", { key: "r", ctrlKey: true, bubbles: true }));
    expect(movedByKey(document.body)).toBe(false);
  });

  /** A button, and a menu with an item, as they are once a key on the button has opened it. */
  function withMenu() {
    const button = document.body.appendChild(document.createElement("button"));
    const menu = document.body.appendChild(document.createElement("div"));
    menu.setAttribute("role", "menu");
    menu.tabIndex = -1;
    const item = menu.appendChild(document.createElement("div"));
    item.setAttribute("role", "menuitem");
    item.tabIndex = -1;
    return { button, menu, item };
  }

  it.each([
    ["Enter", {}],
    [" ", {}],
    ["F10", { shiftKey: true }],
    ["ContextMenu", {}],
  ])(
    "counts %j, however long ago, for the first item of the menu it opens, and for nothing else",
    async (key, held) => {
      const { button, menu, item } = withMenu();
      button.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...held }));
      await answered();
      expect(movedByKey(button)).toBe(false);
      // As Radix does: the menu, then its item.
      menu.focus();
      await answered();
      expect(movedByKey(item)).toBe(true);
      item.focus();
      expect(movedByKey(item)).toBe(true);
      await answered();
      // The pointer's next move to an item.
      expect(movedByKey(item)).toBe(false);
    },
  );

  it("counts no Enter or Space that chooses a menu's item, but one that opens its submenu", () => {
    const { item } = withMenu();
    for (const key of ["Enter", " "]) {
      item.removeAttribute("aria-haspopup");
      press(key, item);
      expect(movedByKey(item)).toBe(false);
      item.setAttribute("aria-haspopup", "menu");
      press(key, item);
      expect(movedByKey(item)).toBe(true);
    }
  });

  it("forgets a key that may have opened a menu at the next key or press of the pointer", () => {
    const { button, item } = withMenu();
    press("Enter", button);
    press("Escape", item);
    expect(movedByKey(item)).toBe(false);
    press("Enter", button);
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(movedByKey(item)).toBe(false);
  });

  it("holds for a focus moved in a timer set while the key is answered, as Radix's groups do", async () => {
    let seen: boolean | undefined;
    document.body.addEventListener(
      "keydown",
      () => {
        setTimeout(() => {
          seen = movedByKey(document.body);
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
    expect(movedByKey(document.body)).toBe(true);
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(movedByKey(document.body)).toBe(false);
  });

  it("hears a key that a menu or a dialog stops on its way up", () => {
    const menu = document.body.appendChild(document.createElement("div"));
    menu.addEventListener("keydown", (event) => event.stopImmediatePropagation());
    press("Tab", menu);
    expect(movedByKey(document.body)).toBe(true);
  });

  it("hears another window's keys and presses while it's watched, the canvas frame's", async () => {
    const frame = new EventTarget();
    const stop = watchMovingKeys(frame as Window);
    press("Tab", frame);
    expect(movedByKey(document.body)).toBe(true);
    frame.dispatchEvent(new PointerEvent("pointerdown"));
    expect(movedByKey(document.body)).toBe(false);
    stop();
    press("Tab", frame);
    expect(movedByKey(document.body)).toBe(false);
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
      seen = movedByKey(document.body);
    });
    await answered();
    expect(movedByKey(document.body)).toBe(false);
    frame?.(0);
    // Only for the move itself.
    expect(movedByKey(document.body)).toBe(false);
    return seen;
  }

  it("counts as the key's when an arrow asked for it", async () => {
    expect(await seenIn(() => press("ArrowDown"))).toBe(true);
  });

  it("doesn't when a closing menu did", async () => {
    expect(await seenIn(() => press("Escape"))).toBe(false);
  });
});
