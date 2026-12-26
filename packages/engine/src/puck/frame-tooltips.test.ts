// @vitest-environment happy-dom
import { reason } from "@webforge/i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canvasOff, showFrameTooltips, TIP_ATTRIBUTE, WHY_ATTRIBUTE } from "./frame-tooltips.js";

// The canvas chrome's tooltips (#1011): the editor's, in the canvas's document.

const tip = () => document.querySelector(".wf-tip");

const over = (element: Element) =>
  element.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
const out = (element: Element, to: Element | null = document.body) =>
  element.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: to }));

describe("showFrameTooltips", () => {
  let stop: () => void = () => undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    stop = showFrameTooltips(document);
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  /** A control of the chrome's own, with a tooltip. */
  function control(text: string): HTMLButtonElement {
    const button = document.createElement("button");
    button.setAttribute("aria-label", text);
    button.setAttribute(TIP_ATTRIBUTE, text);
    document.body.append(button);
    return button;
  }

  it("shows a control's tooltip after a short rest, then the next one at once", () => {
    const add = control("Add a section here");
    const grip = control("Drag to change Padding (top)");

    over(add);
    expect(tip()).toBeNull();
    vi.advanceTimersByTime(400);
    expect(tip()?.textContent).toBe("Add a section here");
    // Read by the control's own name, not twice.
    expect(tip()?.getAttribute("aria-hidden")).toBe("true");

    out(add, grip);
    over(grip);
    expect(tip()?.textContent).toBe("Drag to change Padding (top)");
    out(grip);
    expect(tip()).toBeNull();
  });

  it("shows on the keyboard's focus, and hides on Escape, a press and leaving", () => {
    const add = control("Add a section here");
    add.focus();
    expect(tip()?.textContent).toBe("Add a section here");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(tip()).toBeNull();

    add.blur();
    over(add);
    add.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    vi.advanceTimersByTime(400);
    // Not over a control being used (a grip being dragged).
    expect(tip()).toBeNull();
  });

  it("keeps the pointer's tooltip as focus moves elsewhere and the page scrolls", () => {
    const add = control("Add a section here");
    const other = Object.assign(document.createElement("input"), { type: "text" });
    document.body.append(other);
    other.focus();

    over(add);
    // Selecting moves the focus out of the frame (macOS CI, #1011), and Puck scrolls to it.
    other.blur();
    window.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(400);
    expect(tip()?.textContent).toBe("Add a section here");
    window.dispatchEvent(new Event("scroll"));
    expect(tip()?.textContent).toBe("Add a section here");
  });

  it("takes Puck's title on its element bar as a tooltip, keeping it as the name", () => {
    const bar = document.createElement("div");
    bar.className = "_DraggableComponent-actions_abc";
    const remove = document.createElement("button");
    remove.title = "Delete";
    bar.append(remove);
    // A title elsewhere (the site's own) is left alone.
    const site = Object.assign(document.createElement("abbr"), { title: "Limited" });
    document.body.append(bar, site);

    over(remove);
    expect(remove.hasAttribute("title")).toBe(false);
    expect(remove.getAttribute("aria-label")).toBe("Delete");
    vi.advanceTimersByTime(400);
    expect(tip()?.textContent).toBe("Delete");

    over(site);
    expect(site.title).toBe("Limited");
  });

  it("says why a control is off under its name, and only while it is (#2801)", () => {
    const up = control("Move up");
    up.setAttribute(WHY_ATTRIBUTE, "Already first.");
    over(up);
    vi.advanceTimersByTime(400);
    expect(tip()?.firstChild?.textContent).toBe("Move up");
    expect(tip()?.querySelector(".wf-tip-why")?.textContent).toBe("Already first.");
    expect(tip()?.querySelector(".wf-tip-why svg")).not.toBeNull();
    // The control's name stays its name.
    expect(up.getAttribute("aria-label")).toBe("Move up");

    out(up);
    up.removeAttribute(WHY_ATTRIBUTE);
    over(up);
    expect(tip()?.textContent).toBe("Move up");
  });

  it("says it's on or off as that changes under a still pointer (#2801)", async () => {
    const link = control("Link…");
    over(link);
    vi.advanceTimersByTime(400);
    link.setAttribute(WHY_ATTRIBUTE, "No text selected: select some words first.");
    await Promise.resolve();
    expect(tip()?.textContent).toBe("Link…No text selected: select some words first.");
    link.removeAttribute(WHY_ATTRIBUTE);
    await Promise.resolve();
    expect(tip()?.textContent).toBe("Link…");
  });

  it("still says why after a press on a control that's off (#2801)", () => {
    const up = control("Move up");
    up.setAttribute(WHY_ATTRIBUTE, "Already first.");
    over(up);
    up.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    vi.advanceTimersByTime(400);
    expect(tip()?.textContent).toBe("Move upAlready first.");
  });

  it("finds why on an element round a control that takes no attributes of its own (#2801)", () => {
    const link = control("Link…");
    const round = document.createElement("span");
    round.setAttribute(WHY_ATTRIBUTE, "No text selected: select some words first.");
    link.replaceWith(round);
    round.append(link);
    over(link);
    vi.advanceTimersByTime(400);
    expect(tip()?.querySelector(".wf-tip-why")?.textContent).toBe(
      "No text selected: select some words first.",
    );
  });

  it("turns a control off only with why (#2801)", () => {
    expect(canvasOff(undefined)).toEqual({});
    expect(canvasOff(reason("editPanel.list.first"))).toEqual({
      disabled: true,
      [WHY_ATTRIBUTE]: "Already first.",
    });
  });

  it("stops showing them", () => {
    const add = control("Add a section here");
    stop();
    over(add);
    vi.advanceTimersByTime(400);
    expect(tip()).toBeNull();
  });
});
