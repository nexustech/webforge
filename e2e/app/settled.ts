import type { Locator } from "@playwright/test";
import { ACTION_BAR, COMPONENT, COMPONENT_ATTRIBUTE } from "@webforge/engine/puck-dom";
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

/** A length rounded to a tenth of a pixel, as boxes are compared and told. */
const tenth = (value: number) => Math.round(value * 10) / 10;

/**
 * What a press's point hit, against its target, as the target's page saw it: what
 * {@link landsOn} decides by.
 */
type Landing = {
  /** Whether it hit the target or something inside it. */
  readonly inside: boolean;
  /** Whether what it hit is one of Puck's wrappers itself. */
  readonly onWrapper: boolean;
  /** Puck's id for the nearest wrapper around what it hit, itself included; `null` outside any. */
  readonly hitOwner: string | null;
  /** Puck's id for the wrapper around the target, read when the target was found. */
  readonly targetOwner: string | null;
  /** Whether the target was still on its page, or had been drawn anew since it was found. */
  readonly connected: boolean;
};

/**
 * Whether a press landed on its target: on it, inside it, or on the Puck wrapper around it, which
 * takes the pointer for an element on the canvas. A target drawn anew since it was found (rich
 * text's stand-in swapped for its editor, say) is gone from its page, and its new self takes the
 * press: anything in its wrapper counts then, by the wrapper's id (#2263). `undefined` when that
 * can't be told: drawn anew, with no wrapper to go by.
 */
function landsOn(landing: Landing): boolean | undefined {
  if (landing.inside) return true;
  const ownWrapper = landing.hitOwner !== null && landing.hitOwner === landing.targetOwner;
  if (landing.connected) return landing.onWrapper && ownWrapper;
  return landing.targetOwner === null ? undefined : ownWrapper;
}

/**
 * One look at `target`: its box, whether it was drawn anew since the last look, an animation still
 * running on it or around it, and what a press at `at` would hit instead of it (`null` when it
 * hits it), as {@link settled} looks twice and {@link coveredAt} once.
 */
function lookAt(target: Locator, at: SettleOptions["at"]) {
  const look = target.evaluate(
    (element, { at, wrapper, attribute }) => {
      const marked = element as Element & { wfSettle?: true };
      const seen = marked.wfSettle === true;
      marked.wfSettle = true;
      const rect = element.getBoundingClientRect();
      const view = element.ownerDocument.defaultView;
      const page = {
        width: view?.innerWidth ?? rect.right,
        height: view?.innerHeight ?? rect.bottom,
      };
      // What shows of it on its page, for a failure to say.
      const shown = {
        left: Math.max(rect.left, 0),
        top: Math.max(rect.top, 0),
        right: Math.min(rect.right, page.width),
        bottom: Math.min(rect.bottom, page.height),
      };
      const size = (width: number, height: number) =>
        `${Math.round(width)} × ${Math.round(height)}`;
      const cut =
        shown.right - shown.left < rect.width - 0.5 || shown.bottom - shown.top < rect.height - 0.5
          ? `only ${size(shown.right - shown.left, shown.bottom - shown.top)} of its ${size(rect.width, rect.height)} at ${Math.round(rect.left)}, ${Math.round(rect.top)} shows on its ${size(page.width, page.height)} page`
          : null;
      let hit: { name: string; landing: Landing } | null = null;
      let missed: string | null = null;
      let outerHit: string | null = null;
      if (at !== false) {
        const frame = view?.frameElement as HTMLElement | null | undefined;
        const zoom =
          frame !== null && frame !== undefined && frame.offsetWidth > 0
            ? frame.getBoundingClientRect().width / frame.offsetWidth
            : 1;
        const x = at === undefined ? rect.left + rect.width / 2 : rect.left + at.x / zoom;
        const y = at === undefined ? rect.top + rect.height / 2 : rect.top + at.y / zoom;
        const named = (hit: Element) =>
          `${hit.tagName.toLowerCase()}.${String(hit.className).slice(0, 60)}`;
        const point = element.ownerDocument.elementFromPoint(x, y);
        const owner = (node: Element) => node.closest(wrapper)?.getAttribute(attribute) ?? null;
        if (point === null) missed = `nothing: ${cut ?? "the point is off its page"}`;
        else {
          hit = {
            name: named(point),
            landing: {
              inside: point === element || element.contains(point),
              onWrapper: point.matches(wrapper),
              hitOwner: owner(point),
              targetOwner: owner(element),
              connected: true,
            },
          };
        }
        if (frame !== null && frame !== undefined) {
          // And in the window, the frame there: the canvas around it may scroll it out of sight
          // sideways, behind a panel, where the frame's own page still has it (#1850).
          const box = frame.getBoundingClientRect();
          const outer = frame.ownerDocument.elementFromPoint(
            box.left + frame.clientLeft * zoom + x * zoom,
            box.top + frame.clientTop * zoom + y * zoom,
          );
          if (outer === null) outerHit = "nothing: the point is off the window";
          else if (outer !== frame) outerHit = `${named(outer)} in the window, not the canvas`;
        }
      }
      // A finite animation still running on it or around it, such as a dialog's opening zoom.
      let animation: string | null = null;
      for (
        let node: Element | null = element;
        node !== null && animation === null;
        node = node.parentElement
      ) {
        const running = node
          .getAnimations()
          .find(
            (each) =>
              each.playState === "running" &&
              each.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY,
          );
        if (running !== undefined) {
          const named = running as Animation & { animationName?: string };
          animation = `${named.animationName ?? running.constructor.name} on ${node.tagName.toLowerCase()}`;
        }
      }
      return {
        seen,
        animation,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        hit,
        missed,
        outerHit,
      };
    },
    { at, wrapper: COMPONENT, attribute: COMPONENT_ATTRIBUTE },
  );
  return look.then(({ seen, animation, rect, hit, missed, outerHit }) => ({
    seen,
    animation,
    x: tenth(rect.x),
    y: tenth(rect.y),
    width: tenth(rect.width),
    height: tenth(rect.height),
    covered:
      at === false ? null : hit === null ? missed : landsOn(hit.landing) ? outerHit : hit.name,
  }));
}

/** What {@link settled} takes. */
export type SettleOptions = {
  /**
   * The point a press will land on, from the target's top-left corner in the window's pixels, as
   * Playwright's `position` is; its centre by default. The press must hit the target there: the
   * target, something inside it, or the Puck wrapper around it, which takes the pointer for an
   * element on the canvas. `false` when something is laid over the target on purpose.
   */
  readonly at?: { readonly x: number; readonly y: number } | false;
  /**
   * Whether to scroll the target into view first, as a press would: `false` to show it can be
   * pressed where it is, with no scroll (#1850). Scrolled by default.
   */
  readonly scroll?: boolean;
};

/**
 * Waits until `target` is the same element, in the same place and the same size, across two looks
 * {@link LOOK_MS} apart, with no animation of it or around it still running, and a press at `at`
 * would hit it; then returns its box on the window. Logs what kept it meanwhile: its box (from what
 * to what, how long after the first look), the element itself drawn anew, an animation, or what
 * covers the point, so CI's logs say why it waited.
 *
 * An animation counts until it ends, even one cut to 0.01 ms under reduced motion (`theme.css`):
 * the page draws its first frame until the next one, which a slow runner can hold back for longer
 * than both looks, as it did a dialog at 95% of its size (#1831).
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
  if (at !== false && options.scroll !== false) await target.scrollIntoViewIfNeeded();
  const look = () => lookAt(target, at);
  const limit = timeForRun(SETTLE_MS);
  const start = Date.now();
  let last = await look();
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
    const next = await look();
    // Its size too: a box still growing in place hasn't settled either.
    const moved =
      next.x !== last.x ||
      next.y !== last.y ||
      next.width !== last.width ||
      next.height !== last.height;
    if (next.seen && !moved && next.animation === null && next.covered === null) {
      const box = await target.boundingBox();
      if (box !== null) return box;
    }
    const after = Date.now() - start;
    console.log(
      !next.seen
        ? `[settle] ${name} was drawn anew, ${after} ms after it showed`
        : moved
          ? `[settle] ${name} moved from ${last.x}, ${last.y} ${last.width} × ${last.height} to ${next.x}, ${next.y} ${next.width} × ${next.height}, ${after} ms after it showed`
          : next.animation !== null
            ? `[settle] ${name} is still animating (${next.animation}), ${after} ms after it showed`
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
 * What a press at `at` on `target` would hit instead of it, at once and only once: the target, as
 * {@link settled} checks it, but without waiting for it to hold still. `null` when the press hits
 * it, or the Puck wrapper around it. For a press that must be made straight away (#2238).
 */
export async function coveredAt(
  target: Locator,
  at: { readonly x: number; readonly y: number } | undefined,
): Promise<string | null> {
  return (await lookAt(target, at)).covered;
}

/** Where a click's press landed on its target's page (#2263). */
export type Press = {
  /** Its point on that page, in the page's pixels. */
  readonly at: string;
  /** What it hit, by its tag and Puck's id for the element it's in: never its text. */
  readonly hit: string;
  /** Whether that's on the target ({@link landsOn}): `undefined` when it can't be told. */
  readonly landed: boolean | undefined;
  /** The target's box at the press, on its page. */
  readonly box: string;
  /**
   * What changed on the page from the watch's start to the press, in order, each with its time in
   * ms: what a miss moved by (#2275). Tags, Puck ids, attribute names, event types and sizes only:
   * never an attribute's value or any text.
   */
  readonly changes: string;
};

/** The most changes a press keeps, the last ones, so a page that keeps changing can't fill a log. */
const MOST_CHANGES = 60;

/** An error that says the page or its frame went away, as a reload or a closed window does. */
const PAGE_GONE =
  /Execution context was destroyed|frame (?:was|got) detached|has been closed|Target closed/i;

/**
 * Watches `target`'s page for the next press, in the capture phase, so a click's own press is seen
 * before anything handles it. Returns a function that takes the watch off and says where that press
 * landed: `null` if no press reached the page, `undefined` if the page went with the click (a
 * reload takes the watch and its record with it) or the record couldn't be read. One listener, for
 * one click, taken off even when the click throws, so it can't change another click's timing.
 *
 * A click that {@link settled} and {@link stillForFrames} passed has still, once in about 40 runs
 * on Linux CI, selected the element below its target (#2130, #2263): this says whether the press
 * itself landed there. With it, what changed meanwhile, by observers and listeners that read no box
 * until the press (a box read lays the page out, which alone hid a miss): on the page, a node added,
 * an attribute set, a picture loaded, a scroll, a section resized; and in the editor around it, the
 * canvas frame resized, a style or class set on it or an element around it, a scroll; with, at the
 * press, the frame's box and zoom. A miss can then say what moved its target, or the canvas (#2275).
 * A resize is reported at the next frame, so one just before the press can be missing, and the
 * first sizes are the starting ones. The last {@link MOST_CHANGES} changes are kept.
 */
export async function watchPress(
  target: Locator,
): Promise<() => Promise<Press | null | undefined>> {
  const watch = await target.evaluateHandle(
    (element, { wrapper, attribute, most }) => {
      const owner = (node: Element) => node.closest(wrapper)?.getAttribute(attribute) ?? null;
      const named = (node: Element) => {
        const tag = node.tagName.toLowerCase();
        const id = owner(node);
        if (id === null) return tag;
        return node.matches(wrapper)
          ? `${tag}[${attribute}="${id}"]`
          : `${tag} in [${attribute}="${id}"]`;
      };
      // Read now: a target drawn anew before the press is told by its wrapper's id.
      const targetOwner = owner(element);
      const page = element.ownerDocument;
      // What changes on the page until the press, without reading a box before it: a box read
      // lays the page out, and that alone has hidden a miss (#2263).
      const start = performance.now();
      const ms = () => Math.round(performance.now() - start);
      // The last `most` changes, and how many earlier ones went: the one just before the press is
      // the one that matters. None after the press.
      const changes: string[] = [];
      let dropped = 0;
      let captured = false;
      const note = (change: () => string) => {
        if (captured) return;
        if (changes.length === most) {
          changes.shift();
          dropped += 1;
        }
        changes.push(`${ms()} ${change()}`);
      };
      const nameOf = (node: Node | null) =>
        node === null
          ? "nothing"
          : node.nodeType === Node.ELEMENT_NODE
            ? named(node as Element)
            : node.nodeName;
      const noteMutations = (records: readonly MutationRecord[]) => {
        for (const each of records) {
          const what =
            each.type === "attributes"
              ? ` @${each.attributeName}`
              : each.type === "childList"
                ? ` +${each.addedNodes.length} -${each.removedNodes.length}`
                : "";
          note(() => `${each.type} ${nameOf(each.target)}${what}`);
        }
      };
      const mutations = new MutationObserver(noteMutations);
      mutations.observe(page, { subtree: true, childList: true, attributes: true });
      const onEvent = (event: Event) =>
        note(() => `${event.type} ${nameOf(event.target as Node | null)}`);
      const events = ["load", "error", "scroll"];
      for (const type of events) page.addEventListener(type, onEvent, { capture: true });
      const sizes = new ResizeObserver((entries) => {
        for (const each of entries) {
          const { width, height } = each.contentRect;
          const shown = each.target === frame ? "the canvas frame" : nameOf(each.target);
          note(() => `resize ${shown} ${Math.round(width)} × ${Math.round(height)}`);
        }
      });
      sizes.observe(page.documentElement);
      for (const section of page.querySelectorAll(`${wrapper}`)) {
        if (section.parentElement?.closest(wrapper) === null) sizes.observe(section);
      }
      // The editor around the page: the canvas frame and what holds it, by tag and how far out,
      // never a class or a style's value. A frame moved or scaled moves every point on its page.
      const frame = (page.defaultView?.frameElement ?? null) as HTMLElement | null;
      const around: Element[] = [];
      for (let each = frame; each !== null; each = each.parentElement) around.push(each);
      const aroundName = (node: Node) => {
        const out = around.indexOf(node as Element);
        return out === 0
          ? "the canvas frame"
          : `${node.nodeName.toLowerCase()} ${out} out from the frame`;
      };
      const editorMutations = new MutationObserver((records) => {
        for (const each of records) {
          note(() => `editor: ${aroundName(each.target)} @${each.attributeName}`);
        }
      });
      for (const each of around) {
        editorMutations.observe(each, { attributes: true, attributeFilter: ["style", "class"] });
      }
      if (frame !== null) sizes.observe(frame);
      const editor = frame?.ownerDocument ?? null;
      const onEditorScroll = (event: Event) => {
        const scrolled = event.target as Node | null;
        note(
          () => `editor: scroll ${scrolled === null ? "nothing" : scrolled.nodeName.toLowerCase()}`,
        );
      };
      editor?.addEventListener("scroll", onEditorScroll, { capture: true });
      const observing = () => {
        mutations.disconnect();
        editorMutations.disconnect();
        sizes.disconnect();
        for (const type of events) page.removeEventListener(type, onEvent, { capture: true });
        editor?.removeEventListener("scroll", onEditorScroll, { capture: true });
      };
      const state = {
        press: null as {
          x: number;
          y: number;
          hit: string;
          landing: Landing | null;
          box: readonly number[];
          changes: string;
        } | null,
        stop: () => {},
      };
      /** The log at the press, with mutations not yet delivered, and the frame's box and zoom. */
      const changesUntilPress = () => {
        noteMutations(mutations.takeRecords());
        for (const each of editorMutations.takeRecords()) {
          note(() => `editor: ${aroundName(each.target)} @${each.attributeName}`);
        }
        captured = true;
        const frameBox = frame?.getBoundingClientRect();
        const zoom =
          frame !== null && frameBox !== undefined && frame.offsetWidth > 0
            ? frameBox.width / frame.offsetWidth
            : 1;
        const shownFrame =
          frameBox === undefined
            ? "no frame"
            : `the frame at ${Math.round(frameBox.x)}, ${Math.round(frameBox.y)} ${Math.round(frameBox.width)} × ${Math.round(frameBox.height)}, zoom ${Math.round(zoom * 1000) / 1000}`;
        const earlier = dropped === 0 ? "" : `(${dropped} earlier not shown) `;
        return `${earlier}${changes.join(" | ") || "nothing"}, then the press at ${ms()} (scrolled ${Math.round(page.defaultView?.scrollY ?? 0)}; ${shownFrame})`;
      };
      const record = (event: PointerEvent) => {
        // The click's own press: one the page dispatches itself isn't it.
        if (state.press !== null || !event.isTrusted) return;
        // By its node type, not `instanceof`: an element the editor's window made and moved into
        // the canvas's frame (a link in text, say) keeps that window's prototypes (#2263).
        const node = event.target as Node | null;
        const hit = node !== null && node.nodeType === Node.ELEMENT_NODE ? (node as Element) : null;
        const rect = element.getBoundingClientRect();
        state.press = {
          x: event.clientX,
          y: event.clientY,
          hit: hit === null ? `no element (${node?.nodeName ?? "nothing"})` : named(hit),
          landing:
            hit === null
              ? null
              : {
                  inside: hit === element || element.contains(hit),
                  onWrapper: hit.matches(wrapper),
                  hitOwner: owner(hit),
                  targetOwner,
                  connected: element.isConnected,
                },
          box: [rect.x, rect.y, rect.width, rect.height],
          changes: changesUntilPress(),
        };
        observing();
      };
      const document = element.ownerDocument;
      document.addEventListener("pointerdown", record, { capture: true });
      state.stop = () => {
        document.removeEventListener("pointerdown", record, { capture: true });
        observing();
      };
      return state;
    },
    { wrapper: COMPONENT, attribute: COMPONENT_ATTRIBUTE, most: MOST_CHANGES },
  );
  return async () => {
    const press = await watch
      .evaluate((state) => {
        state.stop();
        return state.press;
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        if (!PAGE_GONE.test(message)) {
          const first = message.split("\n")[0];
          console.log(`[press] where the click's press landed couldn't be read: ${first}`);
        }
        return undefined;
      });
    await watch.dispose().catch(() => undefined);
    if (press === undefined || press === null) return press;
    const [x = 0, y = 0, width = 0, height = 0] = press.box.map(tenth);
    return {
      at: `${tenth(press.x)}, ${tenth(press.y)}`,
      hit: press.hit,
      landed: press.landing === null ? false : landsOn(press.landing),
      box: `${x}, ${y} ${width} × ${height}`,
      changes: press.changes,
    };
  };
}

/** How long {@link stillForFrames} waits for two frames before it looks without them. */
const FRAMES_MS = 1_000;

/**
 * Whether `target` stays in the same place and the same size across two animation frames, looked
 * at just before a press (#2130), with the canvas frame it's in too, if any. {@link settled}'s
 * looks are 100 ms apart, and a press follows them: on a slow runner the canvas once moved in
 * between, and a click on the FAQ's title landed on its item below. This narrows that window to
 * the press's own few milliseconds.
 *
 * Boxes are compared to a tenth of a pixel, as {@link settled} compares them. A window that draws
 * no frame for {@link FRAMES_MS} (covered or throttled, as Windows CI's have been, #1671) is looked
 * at again then, without the frames, and says so in the log, rather than waiting for a frame that
 * may not come.
 */
export async function stillForFrames(target: Locator): Promise<boolean> {
  const { still, framed } = await target.evaluate(
    (element, waitMs) =>
      new Promise<{ still: boolean; framed: boolean }>((resolve) => {
        const tenth = (value: number) => Math.round(value * 10) / 10;
        const boxes = () =>
          [element, element.ownerDocument.defaultView?.frameElement ?? null]
            .map((each) => {
              const rect = each?.getBoundingClientRect();
              return rect === undefined
                ? ""
                : [rect.x, rect.y, rect.width, rect.height].map(tenth).join(",");
            })
            .join(" ");
        const before = boxes();
        const view = element.ownerDocument.defaultView;
        if (view === null) {
          resolve({ still: true, framed: true });
          return;
        }
        const timer = setTimeout(
          () => resolve({ still: boxes() === before, framed: false }),
          waitMs,
        );
        view.requestAnimationFrame(() =>
          view.requestAnimationFrame(() => {
            clearTimeout(timer);
            resolve({ still: boxes() === before, framed: true });
          }),
        );
      }),
    FRAMES_MS,
  );
  if (!framed) console.log(`[settle] no frame came in ${FRAMES_MS} ms: looked again without one`);
  return still;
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
