import type { Locator } from "@playwright/test";
import { ACTION_BAR, COMPONENT } from "@webforge/engine/puck-dom";
import { timeForRun } from "./budget.js";

// What a test presses on can move as it's pressed: the selected element's bar takes its place after
// it shows (#1177) and widens when text editing adds its format menu; the canvas lays out a new
// element once its styles arrive; a grip moves as its section's padding is measured (#1789). A
// person's eye settles on a target before they press it; a test waits for the same (#1462, #1831).

/** How long apart the two looks at a target are. */
const LOOK_MS = 100;

/** How long a target may take to settle before the wait fails, on CI; longer on a slower machine. */
const SETTLE_MS = 5_000;

/** A box on the window, as Playwright's `boundingBox` gives it. */
type Box = NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>;

/** What {@link settled} takes. */
export type SettleOptions = {
  /**
   * The point a press will land on, from the target's top-left corner in the window's pixels, as
   * Playwright's `position` is; its centre by default. The press must hit the target there:
   * the target, something inside it, or the Puck wrapper around it, which takes the pointer for an
   * element on the canvas. `false` when something is laid over the target on purpose.
   */
  readonly at?: { readonly x: number; readonly y: number } | false;
};

/**
 * Waits until `target` is the same element in the same place across two looks {@link LOOK_MS}
 * apart, and a press at `at` would hit it, then returns its box on the window. Logs what kept it
 * meanwhile: its place (by how much, how long after the first look), the element itself drawn anew,
 * or what covers the point, so CI's logs say why it waited.
 *
 * The point is mapped into the target's own document at the canvas's zoom: the canvas's frame is
 * scaled, so a point on the window is `1 / zoom` as far in the frame's pixels (#1831).
 *
 * "Still" isn't "done moving": a box that hasn't started to move yet is still too. A zoom or a
 * window's size that the canvas is still fitting is waited for with `settledFit`
 * (`canvas-click.ts`), not with this.
 */
export async function settled(
  target: Locator,
  name = "the target",
  options: SettleOptions = {},
): Promise<Box> {
  const at = options.at;
  if (at !== false) await target.scrollIntoViewIfNeeded();
  const look = () =>
    target.evaluate(
      (element, { at, wrapper }) => {
        const marked = element as Element & { wfSettle?: true };
        const seen = marked.wfSettle === true;
        marked.wfSettle = true;
        const rect = element.getBoundingClientRect();
        let covered: string | null = null;
        if (at !== false) {
          const frame = element.ownerDocument.defaultView?.frameElement as
            | HTMLElement
            | null
            | undefined;
          const zoom =
            frame !== null && frame !== undefined && frame.offsetWidth > 0
              ? frame.getBoundingClientRect().width / frame.offsetWidth
              : 1;
          const x = at === undefined ? rect.left + rect.width / 2 : rect.left + at.x / zoom;
          const y = at === undefined ? rect.top + rect.height / 2 : rect.top + at.y / zoom;
          const hit = element.ownerDocument.elementFromPoint(x, y);
          if (hit === null) covered = "nothing";
          else if (hit !== element && !element.contains(hit) && hit !== element.closest(wrapper)) {
            covered = `${hit.tagName.toLowerCase()}.${String(hit.className).slice(0, 60)}`;
          }
        }
        return { seen, x: Math.round(rect.x), y: Math.round(rect.y), covered };
      },
      { at, wrapper: COMPONENT },
    );
  const limit = timeForRun(SETTLE_MS);
  const start = Date.now();
  let last = await look();
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
    const next = await look();
    const moved = next.x !== last.x || next.y !== last.y;
    if (next.seen && !moved && next.covered === null) {
      const box = await target.boundingBox();
      if (box !== null) return box;
    }
    const after = Date.now() - start;
    console.log(
      !next.seen
        ? `[settle] ${name} was drawn anew, ${after} ms after it showed`
        : moved
          ? `[settle] ${name} moved ${next.x - last.x}, ${next.y - last.y} px, ${after} ms after it showed`
          : `[settle] ${name} is covered at the press's point by ${next.covered}, ${after} ms after it showed`,
    );
    if (after > limit) {
      throw new Error(
        next.covered === null
          ? `${name} didn't settle in ${limit} ms`
          : `${name} didn't settle in ${limit} ms: a press there hits ${next.covered}`,
      );
    }
    last = next;
  }
}

/**
 * Where `button` is as it's about to be clicked, for a failure to say: the bar's box, the button's,
 * and what's at the button's centre, which a click there lands on.
 */
function placeOf(button: Locator): Promise<string> {
  return button.evaluate((element, bar) => {
    const box = (rect: DOMRect | undefined) =>
      rect === undefined
        ? "none"
        : `${Math.round(rect.x)},${Math.round(rect.y)} ${Math.round(rect.width)}×${Math.round(rect.height)}`;
    const own = element.getBoundingClientRect();
    const hit = element.ownerDocument.elementFromPoint(
      own.x + own.width / 2,
      own.y + own.height / 2,
    );
    const named = (found: Element | null) =>
      found === null
        ? "nothing"
        : `${found.tagName.toLowerCase()}${found.getAttribute("aria-label") === null ? "" : ` "${found.getAttribute("aria-label")}"`}${found === element || element.contains(found) ? " (the button)" : ""}`;
    return `bar at ${box(element.closest(bar)?.getBoundingClientRect())}, button at ${box(own)}, at its centre ${named(hit)}`;
  }, ACTION_BAR);
}

/**
 * Clicks `button`, a button of the selected element's bar, once it has settled ({@link settled}).
 * Returns where it was as it was clicked, for the assertion that follows to say if it fails.
 */
export async function clickSettled(button: Locator, name: string): Promise<string> {
  await settled(button, name);
  const where = await placeOf(button);
  await button.click();
  return `${name} clicked with its ${where}`;
}
