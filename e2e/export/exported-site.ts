import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";

/**
 * Where the setup project exports the fixture sites for the browser projects to open, each in a
 * folder of its own (`sites/`, #1983). CI sets WEBFORGE_EXPORTED_SITE_DIR: the E2E job exports there
 * and uploads it, and the "Exported site" jobs, one for Chromium and one for Firefox and WebKit, run
 * the browser projects on the downloaded copy, in Playwright's container (no setup).
 */
export const EXPORTED_SITE_DIR =
  process.env.WEBFORGE_EXPORTED_SITE_DIR ?? join(tmpdir(), "webforge-e2e-exported-site");

/**
 * Whether the templates are exported and checked (3.10): always, but in CI only when what they're
 * made from can have changed (`WEBFORGE_EXPORT_TEMPLATES=0` otherwise, from `changes`' output).
 */
export const CHECK_TEMPLATES = process.env.WEBFORGE_EXPORT_TEMPLATES !== "0";

/** The parts of the strip of slides that `root` is or holds (`carouselFrame`). */
export const stripParts = (root: Locator) => ({
  track: root.locator("[data-wf-carousel-track]"),
  slides: root.locator("[data-wf-carousel-track] > *"),
  dots: root.getByRole("group", { name: "Choose a slide" }),
  status: root.locator("[data-wf-carousel-status]"),
  button: (label: string) => root.getByRole("button", { name: label, exact: true }),
});

/** `target`'s box in the window, which fails when it isn't drawn. */
export async function boxOf(target: Locator) {
  const box = await target.boundingBox();
  if (box === null) throw new Error("Not visible");
  return box;
}

/** How much further than its window the page scrolls to the side, in px. */
export const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Gives the pages opened next the theme's Spacing `unit`, before their scripts run. */
export const useSpacing = (page: Page, unit: string) =>
  page.addInitScript((value) => {
    const set = () => document.documentElement.style.setProperty("--spacing", value);
    // Firefox has the root by now. In the others it's the first element to come.
    if (document.firstElementChild !== null) {
      set();
      return;
    }
    new MutationObserver((_, seen) => {
      // The doctype alone, if the browser stopped between the two (#2984).
      if (document.documentElement === null) return;
      seen.disconnect();
      set();
    }).observe(document, { childList: true });
  }, unit);

/** Springy, a hover's Movement: the theme's `--ease-spring`, as a browser gives it. */
export const SPRINGY = "cubic-bezier(0.34, 1.56, 0.64, 1)";

/**
 * Makes `target`'s transitions too slow to end in a test's time, as they are in a page drawing no
 * frames, so one is still running when {@link ended} reads it, in every browser (#2537).
 */
export async function slowed(target: Locator): Promise<void> {
  await target.evaluate((element) => {
    (element as HTMLElement).style.transitionDuration = "600s";
  });
}

/** What {@link ended} reads: what was moving the element, and the style it ended in. */
export type Ended = {
  /** The property of each transition still running on the element when it was read. */
  readonly transitions: readonly string[];
  /** The name of each CSS animation running on it then (another kind, by its `id`). */
  readonly animations: readonly string[];
  /** Each property asked for, as `getComputedStyle` gives it once they ended. */
  readonly style: Readonly<Record<string, string>>;
};

/**
 * `target`'s style once whatever moves it has ended: every animation and transition on it finished
 * at once, so no frame is waited for (#2537). In a page that draws no frames, as Windows CI's
 * windows sometimes don't (#1671), a transition stands where it is, and a poll for its end waits
 * for good. One that never ends, or runs at a playback rate of 0, can't be finished, and is left
 * running; a paused one is finished. `properties` are CSS names (`box-shadow`).
 */
export function ended(target: Locator, properties: readonly string[]): Promise<Ended> {
  return target.evaluate((element, names) => {
    const running = element.getAnimations();
    const transitions = running
      .filter((animation) => animation instanceof CSSTransition)
      .map((transition) => transition.transitionProperty);
    const animations = running
      .filter((animation) => !(animation instanceof CSSTransition))
      .map((animation) =>
        animation instanceof CSSAnimation ? animation.animationName : animation.id,
      );
    // `finish()` throws for these two.
    for (const animation of running) {
      const endless = animation.effect?.getComputedTiming().endTime === Number.POSITIVE_INFINITY;
      if (!endless && animation.playbackRate !== 0) animation.finish();
    }
    const style = getComputedStyle(element);
    return {
      transitions,
      animations,
      style: Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name)])),
    };
  }, properties);
}
