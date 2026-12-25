import type { CanvasEngine } from "@webforge/engine";
import type { ReadonlyStore } from "@webforge/history";
import {
  createRecentlyUsed,
  eachNode,
  expandSharedCopies,
  type NodeDoc,
  type SiteDoc,
  type StoredComponent,
} from "@webforge/model";
import { cleanedDrawing, OWN_DRAWING_CLASSES, type OwnDrawing } from "@webforge/site-components";
import { createStore } from "zustand/vanilla";
import { CANDIDATE_LENGTH_MAX } from "../../shared/ipc/canvas.js";
import type { ComponentsApi, DrawFailure, DrawResult } from "../../shared/ipc/components.js";
import { reportFailure } from "../log.js";

import type { EditorSession } from "./editor-session.js";
import { canvasLayout } from "./shared-layout.js";
import { classesOfHtml } from "./site-css.js";

/** The most kept of what was drawn, in characters of HTML, for a page shown again. */
const KEPT_MAX = 20_000_000;

/** How long until a draw that found the compiler or the view not started is asked for once more. */
export const DRAW_AGAIN_MS = 60_000;

/**
 * The most class names the canvas's CSS is compiled for, those of drawings no longer shown among
 * them. Well within what one compile takes with the site's own (`canvasCssRequestSchema`).
 */
export const CLASSES_MAX = 5_000;

/** What {@link createOwnDrawings} works with. */
type OwnDrawingsOptions = {
  readonly draw: ComponentsApi["draw"];
  readonly session: Pick<EditorSession, "history" | "ui">;
  /** This opening of the site, as main knows it (R6). */
  readonly sessionId: () => string;
  /** Calls `listener` each time main trusts more of the site's code. Returns how to stop. */
  readonly onTrusted: (listener: () => void) => () => void;
};

/** What the site's own components drew for the canvas; see {@link createOwnDrawings}. */
export type OwnDrawings = {
  /** The classes in what's drawn, for the canvas's CSS. */
  readonly classes: ReadonlyStore<readonly string[]>;
  /** Draws for `engine` until the returned call. */
  connect(engine: Pick<CanvasEngine, "setDrawings" | "onStyled">): () => void;
};

/** An element of a site's own component on the page shown, and what it's to be drawn with. */
type Wanted = {
  readonly nodeId: string;
  readonly component: StoredComponent;
  readonly props: Readonly<Record<string, unknown>>;
  /** Names what it's drawn from: two elements with the same are drawn alike. */
  readonly key: string;
};

/**
 * What an answer without a drawing says of the component, or undefined where it says nothing of
 * it: Webforge couldn't draw just then, so what was shown stays, and it's worth asking again.
 */
const PROBLEMS = {
  newer: "newer",
  definition: "code",
  compile: "code",
  load: "code",
  "not-a-component": "code",
  failing: "code",
  threw: "values",
  "too-large": "values",
  stopped: undefined,
  start: undefined,
  closed: undefined,
  unknown: undefined,
  "no-site": undefined,
  "stale-session": undefined,
} as const satisfies Record<DrawFailure, string | undefined>;

/** For every element whose component's code isn't trusted here. */
const UNTRUSTED: OwnDrawing = { problem: "untrusted" };

/** `result` as the canvas shows it: a new object, which it's cleaned by once. */
function drawingOf(result: DrawResult): OwnDrawing | undefined {
  if (result.status === "drawn") return { html: result.html };
  if (result.status === "untrusted") return UNTRUSTED;
  const problem = PROBLEMS[result.reason];
  return problem === undefined ? undefined : { problem };
}

/** The size of `drawing`, in characters. */
const sizeOf = (drawing: OwnDrawing): number => ("html" in drawing ? drawing.html.length : 1);

/**
 * The elements on page `pageId` that the site's own components draw, as the canvas shows it: the
 * Header, the page with its copies of shared sections, a post's design and the Footer.
 */
function wantedOn(
  site: SiteDoc,
  pageId: SiteDoc["homePageId"],
  nameOf: (c: StoredComponent) => number,
) {
  const components = new Map(Object.values(site.components).map((each) => [each.type, each]));
  if (components.size === 0) return [];
  const { header, footer } = canvasLayout(site, pageId);
  const content = expandSharedCopies(site.pages[pageId]?.doc.content ?? [], site.sharedSections);
  const wanted: Wanted[] = [];
  for (const { node } of eachNode([...header, ...content, ...footer])) {
    const component = components.get(node.type);
    if (component !== undefined) wanted.push(wantedFor(node, component, nameOf(component)));
  }
  return wanted;
}

/** `node` as it's asked for: only its component's own fields, so hiding it draws nothing again. */
function wantedFor(node: NodeDoc, component: StoredComponent, name: number): Wanted {
  const own = Object.keys(component.descriptor.fields).filter((field) =>
    Object.hasOwn(node.props, field),
  );
  const props = Object.fromEntries(own.map((field) => [field, node.props[field]]));
  return { nodeId: node.props.id, component, props, key: `${name}:${JSON.stringify(props)}` };
}

/**
 * Has main draw the site's own components for the canvas (C4, ADR 0028): each element of one on
 * the page shown, with its values, again as they change. It follows the document, not what the
 * canvas draws, and none of it is a change to the document.
 *
 * - **Nothing is asked for until the canvas has shown the site,** so neither the compiler nor the
 *   hidden view starts while it opens, whatever its components do.
 * - **One ask at a time for each component,** with the latest values, so typing never queues a draw
 *   for each letter, and a slow component holds up its own elements only.
 * - **The last drawing stays until the next comes,** kept here and not in the canvas, which draws
 *   every element anew for another list of components.
 * - **What was drawn is kept by its values,** so a duplicate, an undo and a page shown again have
 *   theirs at once. Why something can't be drawn is kept too: with these values, or, when it's the
 *   component's own doing, until its source changes.
 */
export function createOwnDrawings({
  draw,
  session,
  sessionId,
  onTrusted,
}: OwnDrawingsOptions): OwnDrawings {
  const classes = createStore<readonly string[]>(() => []);

  /** A number for each version of a component, which the document keeps while it's unchanged. */
  const names = new WeakMap<StoredComponent, number>();
  let lastName = 0;
  const nameOf = (component: StoredComponent): number => {
    const known = names.get(component);
    if (known !== undefined) return known;
    lastName += 1;
    names.set(component, lastName);
    return lastName;
  };

  /** What was drawn, or can't be with these values, by {@link Wanted.key}. */
  const byValues = createRecentlyUsed<OwnDrawing>(KEPT_MAX, sizeOf);
  /** The versions of components that can't be drawn whatever their values, and why. */
  const byComponent = new WeakMap<StoredComponent, OwnDrawing>();
  let untrusted = new WeakSet<StoredComponent>();
  const known = ({ component, key }: Wanted): OwnDrawing | undefined =>
    untrusted.has(component) ? UNTRUSTED : (byComponent.get(component) ?? byValues.get(key));

  const keep = ({ component, key }: Wanted, drawing: OwnDrawing) => {
    if (!("problem" in drawing) || drawing.problem === "values") byValues.set(key, drawing);
    else if (drawing.problem === "untrusted") untrusted.add(component);
    else byComponent.set(component, drawing);
  };

  /** Adds what `drawing` is styled with to the classes the canvas's CSS is compiled for. */
  const collect = (drawing: OwnDrawing, shown: Iterable<OwnDrawing>) => {
    const have = new Set(classes.getState());
    const found = classesOf(drawing).filter((name) => !have.has(name));
    if (found.length === 0) return;
    for (const name of found) have.add(name);
    // A page left keeps its classes, so it's styled when it's shown again, up to a point.
    // The latest drawing's come first, so a page with too many still styles what's being edited.
    const next = have.size > CLASSES_MAX ? new Set([drawing, ...shown].flatMap(classesOf)) : have;
    classes.setState([...next].slice(0, CLASSES_MAX), true);
  };

  const connect: OwnDrawings["connect"] = (engine) => {
    /** What each element on the page shows now: its last drawing, or why it has none. */
    const shown = new Map<string, OwnDrawing>();
    /** Each element on the page, as it's wanted now. */
    let wanted = new Map<string, Wanted>();
    /** The elements still to be drawn, by component id: the one asked for longest ago first. */
    const waiting = new Map<string, Set<string>>();
    /** The components with a draw under way. */
    const drawing = new Set<string>();
    let ready = false;
    let stopped = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    /** Whether an ask was already made again since the page last changed. */
    let askedAgain = false;

    const tell = () => engine.setDrawings((nodeId) => shown.get(nodeId));

    /** Shows `next` in the place of `nodeId`. Returns whether that's a change. */
    const show = (nodeId: string, next: OwnDrawing): boolean => {
      if (shown.get(nodeId) === next) return false;
      shown.set(nodeId, next);
      collect(next, shown.values());
      return true;
    };

    const ask = async (one: Wanted): Promise<OwnDrawing | undefined> => {
      const { source, contract, descriptor } = one.component;
      try {
        return drawingOf(await draw(sessionId(), { source, contract, descriptor }, one.props));
      } catch (error) {
        reportFailure("canvas.ownComponents", error);
        return undefined;
      }
    };

    /** Draws what waits of component `id`, one at a time. */
    const drawNext = async (id: string) => {
      const queue = waiting.get(id);
      const [nodeId] = queue ?? [];
      if (queue === undefined || nodeId === undefined || drawing.has(id) || !ready) return;
      queue.delete(nodeId);
      const one = wanted.get(nodeId);
      if (one !== undefined && known(one) === undefined) {
        drawing.add(id);
        const trust = untrusted;
        const answer = await ask(one);
        drawing.delete(id);
        if (stopped) return;
        if (answer === undefined) askAgainLater();
        // Trusted while it was asked for: that answer is out of date.
        else if (answer === UNTRUSTED && trust !== untrusted) queue.add(nodeId);
        else {
          keep(one, answer);
          // The values have changed since: a drawing shows all the same until theirs comes, so
          // what's being typed is followed, unless theirs is here already or the component is
          // another now. Why the old ones couldn't be drawn says nothing of these.
          const now = wanted.get(nodeId);
          if (
            "html" in answer &&
            now?.component === one.component &&
            known(now) === undefined &&
            show(nodeId, answer)
          ) {
            tell();
          }
        }
        showKnown();
      }
      void drawNext(id);
    };

    /** Shows every element whose drawing is known. */
    const showKnown = () => {
      let changed = false;
      for (const one of wanted.values()) {
        const drawn = known(one);
        if (drawn === undefined) continue;
        waiting.get(one.component.id)?.delete(one.nodeId);
        changed = show(one.nodeId, drawn) || changed;
      }
      if (changed) tell();
    };

    /** Asks for every element whose drawing isn't known. */
    const askAll = () => {
      showKnown();
      for (const one of wanted.values()) {
        if (known(one) !== undefined) continue;
        const { id } = one.component;
        const queue = waiting.get(id) ?? new Set();
        waiting.set(id, queue.add(one.nodeId));
        void drawNext(id);
      }
    };

    const askAgainLater = () => {
      if (askedAgain || again !== undefined) return;
      again = setTimeout(() => {
        again = undefined;
        askedAgain = true;
        askAll();
      }, DRAW_AGAIN_MS);
    };

    let last: { readonly site: SiteDoc; readonly pageId: string } | undefined;
    const update = () => {
      const site = session.history.document.getState();
      const { pageId } = session.ui.getState();
      // A site with none of its own, before and after, costs this check alone.
      if (wanted.size === 0 && Object.keys(site.components).length === 0) return;
      if (last !== undefined && last.pageId === pageId && shownAlike(last.site, site, pageId))
        return;
      last = { site, pageId };
      wanted = new Map(wantedOn(site, pageId, nameOf).map((one) => [one.nodeId, one]));
      let gone = false;
      for (const nodeId of shown.keys()) {
        if (!wanted.has(nodeId)) gone = shown.delete(nodeId) || gone;
      }
      if (gone) tell();
      askedAgain = false;
      askAll();
    };

    const stop = [
      engine.onStyled(() => {
        ready = true;
        for (const id of waiting.keys()) void drawNext(id);
      }),
      session.history.document.subscribe(update),
      session.ui.subscribe((state, previous) => {
        if (state.pageId !== previous.pageId) update();
      }),
      onTrusted(() => {
        untrusted = new WeakSet();
        askAll();
      }),
    ];
    update();
    return () => {
      stopped = true;
      clearTimeout(again);
      for (const each of stop) each();
    };
  };

  return { classes, connect };
}

/** The classes in `drawing` as it's shown that a compile takes, and none for one that isn't. */
function classesOf(drawing: OwnDrawing): string[] {
  const shown = cleanedDrawing(drawing);
  if (!("html" in shown)) return [];
  const found = classesOfHtml(shown.html).filter((name) => name.length <= CANDIDATE_LENGTH_MAX);
  return [...OWN_DRAWING_CLASSES, ...found];
}

/** Whether page `pageId` shows the same of `before` and `after`, as far as drawings go. */
const shownAlike = (before: SiteDoc, after: SiteDoc, pageId: SiteDoc["homePageId"]): boolean =>
  before.components === after.components &&
  before.pages[pageId]?.doc === after.pages[pageId]?.doc &&
  before.sharedSections === after.sharedSections &&
  canvasLayout(before, pageId) === canvasLayout(after, pageId);
