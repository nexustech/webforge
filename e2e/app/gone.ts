import { errors, expect, type Locator } from "@playwright/test";
import { shortLimit } from "@webforge/test-run/limits";
import { OPEN_WAIT, timeForRun } from "./budget.js";

/** What a dialog or popover still in the page looked like, read there in one moment (#1671). */
export type Kept = {
  /** Its `data-state`: `open` if it never closed, `closed` if it's on its way out. */
  readonly state: string | null;
  /** Its animations and its children's, each as "name state at time". */
  readonly animations: readonly string[];
  /** The window's `document.visibilityState`. */
  readonly visibility: string;
  /** Between two animation frames, in ms; -1 when no frame came within a second. */
  readonly frameGapMs: number;
  readonly opacity: string;
  readonly pointerEvents: string;
};

/**
 * What keeps `target` in the page, if it is: its state, its animations, and whether the window
 * is drawing at all (#1671, #1463). Undefined once it has gone.
 */
async function whatKeeps(target: Locator): Promise<Kept | undefined> {
  if ((await target.count()) === 0) return undefined;
  // Briefly: if it goes between the count and this, the evaluate shouldn't wait the test's whole
  // timeout for it to come back, and it has gone.
  return target
    .first()
    .evaluate(
      async (element): Promise<Kept> => {
        const style = getComputedStyle(element);
        const animations = element.getAnimations({ subtree: true }).map((animation) => {
          const name =
            animation instanceof CSSAnimation
              ? animation.animationName
              : animation.id || "animation";
          return `${name} ${animation.playState} at ${Math.round(Number(animation.currentTime ?? 0))} ms`;
        });
        // Two frames apart: a window that isn't drawing (covered, throttled) never gives the second.
        const frameGapMs = await new Promise<number>((resolve) => {
          const timer = setTimeout(() => resolve(-1), 1000);
          requestAnimationFrame((first) =>
            requestAnimationFrame((second) => {
              clearTimeout(timer);
              resolve(Math.round(second - first));
            }),
          );
        });
        return {
          state: element.getAttribute("data-state"),
          animations,
          visibility: document.visibilityState,
          frameGapMs,
          opacity: style.opacity,
          pointerEvents: style.pointerEvents,
        };
      },
      undefined,
      { timeout: shortLimit(2_000, "what has gone by now is an answer") },
    )
    .catch((error: unknown) => {
      if (error instanceof errors.TimeoutError) return undefined;
      throw error;
    });
}

/** `kept` in words, for a failed wait's message. */
export function describeKept(kept: Kept | undefined): string {
  if (kept === undefined) return "it had gone by the time it was looked at, just after the wait";
  const parts = [
    kept.state === "closed"
      ? "closed, on its way out"
      : `not closed (data-state ${kept.state ?? "none"})`,
    kept.animations.length === 0
      ? "no animation running"
      : `animations: ${kept.animations.join("; ")}`,
    kept.frameGapMs < 0
      ? "no frame drawn within a second: the window isn't drawing"
      : `frames ${kept.frameGapMs} ms apart`,
    `the window ${kept.visibility}`,
    `opacity ${kept.opacity}, pointer-events ${kept.pointerEvents}`,
  ];
  return parts.join("; ");
}

/**
 * Waits for a dialog or popover to leave the page, as `expect(target).toHaveCount(0)` does, within
 * {@link OPEN_WAIT} on CI (a local run's limit times its factor, {@link timeForRun}). If it's still there, the
 * failure says what kept it ({@link whatKeeps}): never closed, an exit animation that didn't end, or
 * a window that stopped drawing (#1671, #1463). Use it for any such wait that has flaked.
 */
export async function expectGone(target: Locator, what: string): Promise<void> {
  const limit = timeForRun(OPEN_WAIT);
  try {
    await expect(target).toHaveCount(0, { timeout: limit });
  } catch (error) {
    const kept = await whatKeeps(target).catch(() => undefined);
    throw new Error(`${what} is still in the page after ${limit} ms: ${describeKept(kept)}`, {
      cause: error,
    });
  }
}
