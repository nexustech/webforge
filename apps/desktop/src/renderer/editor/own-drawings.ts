import type { CanvasEngine } from "@webforge/engine";
import type { ReadonlyStore } from "@webforge/history";
import {
  createRecentlyUsed,
  hasPicture,
  type NodeDoc,
  nodesShownOn,
  type OwnDrawing,
  type OwnDrawingsByKey,
  ownDrawingKey,
  type SiteDoc,
  type StoredComponent,
  sameJson,
  withoutGonePictures,
} from "@webforge/model";
import {
  cleanedDrawing,
  enlargeClasses,
  frameClasses,
  OWN_DRAWING_CLASSES,
} from "@webforge/site-components";
import {
  type Catalogue,
  catalogueWith,
  type DrawingsOf,
  drawnValues,
} from "@webforge/site-components/catalogue-data";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { ComponentsApi } from "../../shared/ipc/components.js";
import { drawingOf, hasDied, UNTRUSTED } from "../../shared/own-drawing-answers.js";
import { reportFailure } from "../log.js";

import type { EditorSession } from "./editor-session.js";
import { canvasLayout } from "./shared-layout.js";
import { classesOfHtml, cssCandidates, type DrawnClasses } from "./site-css.js";

/** The most kept of what was drawn, in characters with the values it's kept by, for a page shown again. */
const KEPT_MAX = 20_000_000;

/** How long until a draw that found the compiler or the view not started is asked for once more. */
export const DRAW_AGAIN_MS = 60_000;

/** The longest a drawing waits for the CSS it needs, which may never come: a compile can fail. */
export const UNSTYLED_MS = 1000;

/**
 * The most class names of the site's own components the canvas's CSS is compiled for, those of pages
 * left among them, and the most of those after a variant (`md:p-4`). Each is compiled and checked
 * alone first: an ordinary one takes a tenth of a millisecond, but daisyUI's take up to 100 times as
 * long, and a variant makes a new one of each without end (`max-[1px]:select`). With 4,900 of those
 * every compile ran out of its time, and nothing on the canvas was styled again (#2163).
 *
 * One page past either by itself shows the components that don't fit without their styles, on the
 * canvas only, and the Edit panel says so ({@link OwnDrawings.unstyled}, #2165).
 */
export const CLASSES_MAX = 3_000;
export const VARIANT_CLASSES_MAX = 800;

/** Whether the canvas's CSS can be compiled for the classes `names` in time. */
const canCompile = (names: ReadonlySet<string>): boolean =>
  names.size <= CLASSES_MAX &&
  [...names].filter((name) => name.includes(":")).length <= VARIANT_CLASSES_MAX;

/** The classes of those of `drawings` that can all be compiled for, the first ones first. */
function classesThatFit(drawings: readonly OwnDrawing[]): ReadonlySet<string> {
  let fitting: ReadonlySet<string> = new Set();
  for (const drawing of drawings) {
    const more = new Set([...fitting, ...classesOf(drawing)]);
    if (canCompile(more)) fitting = more;
  }
  return fitting;
}

/** What {@link createOwnDrawings} works with. */
type OwnDrawingsOptions = {
  readonly draw: ComponentsApi["draw"];
  readonly session: Pick<EditorSession, "history" | "ui" | "catalogue">;
  /** This opening of the site, as main knows it (R6). */
  readonly sessionId: () => string;
  /** Calls `listener` each time main trusts more of the site's code. Returns how to stop. */
  readonly onTrusted: (listener: () => void) => () => void;
  /** Calls `listener` each time some of what main answered no longer holds. Returns how to stop. */
  readonly onSpoiled: ComponentsApi["onSpoiled"];
};

/** What the site's own components drew for the canvas; see {@link createOwnDrawings}. */
export type OwnDrawings = DrawnClasses & {
  /** Draws for `engine` until the returned call. */
  connect(engine: Pick<CanvasEngine, "setDrawings" | "onStyled">): () => void;
  /**
   * What's known of the drawings on page `pageId` of `site`, as a build is given them, for the
   * page's HTML as it's exported (3.14). Asks for none: the canvas has those of the page it shows.
   */
  drawnOn(site: SiteDoc, pageId: SiteDoc["homePageId"]): OwnDrawingsByKey;
  /**
   * The session's catalogue with which of the site's own components are left out of a website, as
   * far as is known: what Site Check reads. One that hung or crashed counts as not known until main
   * says so of a publish: a build tries it once more, and may well draw it. The same object while
   * the site's components, its Media and the drawings are.
   */
  catalogue(): Catalogue;
  /**
   * {@link catalogue} as `site` has it, the open site or a draft of it: a held reply's own components
   * are its draft's (#2169). One it made or changed isn't drawn yet, so nothing is known of it. The
   * same object as {@link catalogue}'s for a site with the open one's components and Media.
   */
  catalogueOf(site: SiteDoc): Catalogue;
  /**
   * {@link catalogue} for the check before a publish starts, the one it can stop. That goes by no `code`
   * problem main told of an earlier one, which may be a time-out: main tries it again, and its own
   * check has the last word.
   */
  catalogueForPublish(): Catalogue;
  /**
   * Takes `drawings`, what main had drawn for a publish it refused: they may be of pages the canvas
   * hasn't shown, and Site Check has to list what main found with them.
   */
  told(drawings: OwnDrawingsByKey): void;
  /** The elements on the page shown without some of their styles: there are too many for the canvas. */
  readonly unstyled: Pick<
    StoreApi<ReadonlySet<string>>,
    "getState" | "getInitialState" | "subscribe"
  >;
  /**
   * `true` once an element on the page shown keeps what it drew before its last change, as it has
   * failed for a minute or more, whatever changed meanwhile (#3213); `false` once none does. One
   * never drawn says so in its place.
   */
  readonly outdated: ReadonlyStore<boolean>;
  /** Draws those again now. */
  readonly retry: () => void;
  /** How many drawings have come: `drawnOn` and `catalogue` may say more each time it changes. */
  readonly count: Pick<StoreApi<number>, "getState" | "getInitialState" | "subscribe">;
};

/** An element of a site's own component on the page shown, and what it's to be drawn with. */
type Wanted = {
  readonly nodeId: string;
  readonly component: StoredComponent;
  readonly props: Readonly<Record<string, unknown>>;
  /** Names what it's drawn from: two elements with the same are drawn alike. */
  readonly key: string;
};

/** A drawing in an element's place, and the {@link Wanted.key} it was drawn from. */
type Placed = { readonly drawing: OwnDrawing; readonly key: string };

/** What main answered of an element, and whether its component hung or crashed. */
type Answer = { readonly drawing: OwnDrawing; readonly isDead: boolean };

/** One that waits for its CSS: its component as it was drawn, and what ends the wait. */
type Held = Placed & {
  readonly component: StoredComponent;
  readonly timer: ReturnType<typeof setTimeout>;
};

/**
 * The elements on page `pageId` that the site's own components draw, as the canvas shows it.
 */
function wantedOn(
  site: SiteDoc,
  pageId: SiteDoc["homePageId"],
  nameOf: (c: StoredComponent) => number,
) {
  const components = new Map(Object.values(site.components).map((each) => [each.type, each]));
  if (components.size === 0) return [];
  const wanted: Wanted[] = [];
  for (const node of nodesShownOn(site, pageId)) {
    const component = components.get(node.type);
    if (component !== undefined) wanted.push(wantedFor(site, node, component, nameOf(component)));
  }
  return wanted;
}

/**
 * What each element is drawn from, by its props, which the document keeps while they're unchanged:
 * working it out cleans its rich text, and every edit of the page asks for every element's.
 */
const drawnFrom = new WeakMap<
  NodeDoc["props"],
  { readonly descriptor: StoredComponent["descriptor"]; readonly values: string }
>();

/** The values `component` is given for an element with `props`, as main gives them, as text. */
function valuesOf(props: NodeDoc["props"], { descriptor }: StoredComponent): string {
  const known = drawnFrom.get(props);
  if (known?.descriptor === descriptor) return known.values;
  const values = JSON.stringify(drawnValues(descriptor, props));
  drawnFrom.set(props, { descriptor, values });
  return values;
}

/** `props` as `component` is drawn with them: without a picture gone from `site`'s Media (C5, #2163). */
const drawnProps = (
  { media }: Pick<SiteDoc, "media">,
  props: NodeDoc["props"],
  { descriptor }: StoredComponent,
): NodeDoc["props"] => withoutGonePictures(descriptor.fields, props, (id) => hasPicture(media, id));

/** The {@link Wanted.key} of an element of `component`, whose version is `name`, with `props`. */
const keyOf = (props: NodeDoc["props"], component: StoredComponent, name: number): string =>
  `${name}:${valuesOf(props, component)}`;

/**
 * `node` as it's asked for: only its component's own fields, so hiding it draws nothing again. Its
 * key is what the component is given, which of a picture, a link or a text is only whether there is
 * one, so changing one for another draws nothing again either.
 */
function wantedFor(
  site: Pick<SiteDoc, "media">,
  node: NodeDoc,
  component: StoredComponent,
  name: number,
): Wanted {
  const given = drawnProps(site, node.props, component);
  const own = Object.keys(component.descriptor.fields).filter((field) =>
    Object.hasOwn(given, field),
  );
  const props = Object.fromEntries(own.map((field) => [field, given[field]]));
  return {
    nodeId: node.props.id,
    component,
    props,
    key: keyOf(given, component, name),
  };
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
 * - **A drawing with classes the canvas has no CSS for yet waits for it,** a second at the most for
 *   each element, so it's never seen unstyled first; what was there stays meanwhile.
 * - **What was drawn is kept by its values,** so a duplicate, an undo and a page shown again have
 *   theirs at once. Why something can't be drawn is kept too: with these values, or, when it's the
 *   component's own doing, until its source changes.
 * - **No drawing is kept once main says some no longer holds,** nor shown if it still waits, as
 *   another component broke the view it was drawn in: what's shown stays while it's asked for again.
 *   Nor is it kept that one hung or crashed, as a build may have drawn it since.
 * - **One that couldn't be drawn just then is asked for once more, after a minute.** What it drew
 *   before its last change stays meanwhile, and {@link OwnDrawings.outdated} says so once one fails a
 *   minute or more after its first failure since it was last drawn, whatever changed between (#3213).
 */
export function createOwnDrawings({
  draw,
  session,
  sessionId,
  onTrusted,
  onSpoiled,
}: OwnDrawingsOptions): OwnDrawings {
  const classes = createStore<readonly string[]>(() => []);
  const styled = createStore<ReadonlySet<string>>(() => new Set());
  const count = createStore<number>(() => 0);
  const unstyled = createStore<ReadonlySet<string>>(() => new Set());
  const outdated = createStore<boolean>(() => false);
  /** Asks the canvas connected last for what it gave up on. */
  let retryShown: () => void = () => undefined;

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
  const newByValues = () =>
    createRecentlyUsed<{ readonly drawing: OwnDrawing; readonly size: number }>(
      KEPT_MAX,
      ({ size }) => size,
    );
  let byValues = newByValues();
  /** The versions of components that can't be drawn whatever their values, and why. */
  const byComponent = new WeakMap<StoredComponent, OwnDrawing>();
  /** Those that hung or crashed: main says when to ask again, as a build's own try may do better. */
  let died = new WeakMap<StoredComponent, OwnDrawing>();
  let untrusted = new WeakSet<StoredComponent>();
  /**
   * What main drew for a publish, by {@link Wanted.key}: for {@link OwnDrawings.catalogue} alone,
   * as a build checks more of a drawing than the canvas does. Gone once any of it may be out of date.
   */
  let toldByMain = new Map<string, OwnDrawing>();
  /** What's sure of an element: not that its component hung or crashed, which a build tries again. */
  const sureOf = ({ component, key }: Pick<Wanted, "component" | "key">): OwnDrawing | undefined =>
    untrusted.has(component)
      ? UNTRUSTED
      : (byComponent.get(component) ?? byValues.get(key)?.drawing);
  /** What it shows: its own drawing if there is one, as a build gives it, whatever others came to. */
  const known = (one: Pick<Wanted, "component" | "key">): OwnDrawing | undefined =>
    sureOf(one) ?? died.get(one.component);

  const changed = () => count.setState((drawn) => drawn + 1, true);
  const forgetTold = () => {
    if (toldByMain.size === 0) return;
    toldByMain = new Map();
    changed();
  };

  const keep = ({ component, key }: Wanted, { drawing, isDead }: Answer) => {
    if (isDead) died.set(component, drawing);
    else if (!("problem" in drawing) || drawing.problem === "values") {
      const size = key.length + ("html" in drawing ? drawing.html.length : 0);
      byValues.set(key, { drawing, size });
    } else if (drawing.problem === "untrusted") untrusted.add(component);
    else byComponent.set(component, drawing);
    changed();
  };

  /** Whether the canvas has the CSS `drawing` needs, as far as a compile takes its classes. */
  const isStyled = (drawing: OwnDrawing): boolean => {
    const has = styled.getState();
    return cssCandidates(classesOf(drawing)).every((name) => has.has(name));
  };

  /** Adds what `drawing` is styled with to the classes the canvas's CSS is compiled for. */
  const collect = (drawing: OwnDrawing, others: readonly Placed[]) => {
    const have = new Set(classes.getState());
    const found = classesOf(drawing).filter((name) => !have.has(name));
    if (found.length === 0) return;
    for (const name of found) have.add(name);
    // A page left keeps its classes, so it's styled when it's shown again, until there are too many:
    // then only this page's count. The latest drawing comes first, so one page with too many by
    // itself still styles what's being edited, and shows others whole or without their styles.
    const next = canCompile(have)
      ? have
      : classesThatFit([drawing, ...others.map((each) => each.drawing)]);
    classes.setState([...next], true);
  };

  const connect: OwnDrawings["connect"] = (engine) => {
    /** What each element on the page shows now: its last drawing, or why it has none. */
    const shown = new Map<string, Placed>();
    /** The drawings to show in their places once the canvas has the CSS they need. */
    const held = new Map<string, Held>();
    /** Each element on the page, as it's wanted now. */
    let wanted = new Map<string, Wanted>();
    /** The elements still to be drawn, by component id: the one asked for longest ago first. */
    const waiting = new Map<string, Set<string>>();
    /** The components with a draw under way. */
    const drawing = new Set<string>();
    let ready = false;
    let stopped = false;
    /** Asks once more for what couldn't be drawn just then, at `at`. */
    let again: { readonly at: number; readonly timer: ReturnType<typeof setTimeout> } | undefined;
    /** Whether that has come since the page changed: after its minute, one failing waits for a change. */
    let askedAgain = false;
    /** Asks once more in `ms`, or when it's to already, if that's sooner. */
    const askLater = (ms = DRAW_AGAIN_MS) => {
      const at = Date.now() + ms;
      if (again !== undefined && again.at <= at) return;
      clearTimeout(again?.timer);
      const timer = setTimeout(() => {
        again = undefined;
        askedAgain = true;
        askAll();
      }, ms);
      again = { at, timer };
    };
    const dontAskLater = () => {
      clearTimeout(again?.timer);
      again = undefined;
    };
    /**
     * When each element first failed since it was last drawn (#3213). A change to the page doesn't
     * start its minute again: trying again is what people do when nothing moves.
     */
    const failedSince = new Map<string, number>();
    /** Notes that `nodeId` couldn't be drawn just then: asks later, or gives it up after its minute. */
    const failedNow = (nodeId: string) => {
      const since = failedSince.get(nodeId) ?? Date.now();
      failedSince.set(nodeId, since);
      const left = since + DRAW_AGAIN_MS - Date.now();
      if (left > 0) {
        askLater(left);
        return;
      }
      gaveUp.add(nodeId);
      if (!askedAgain) askLater();
    };
    /** Notes that `nodeId` was drawn, or has its drawing already, as after an Undo. */
    const noLongerFailing = (nodeId: string) => {
      failedSince.delete(nodeId);
      gaveUp.delete(nodeId);
    };
    /** The elements given up on, until they're drawn, changed back or gone. */
    const gaveUp = new Set<string>();
    /** Whether what no longer held was asked for again already since the page changed. */
    let askedSpoiled = false;

    /** Works out {@link OwnDrawings.unstyled} from what's shown and the classes there's CSS for. */
    const noteUnstyled = () => {
      const have = new Set(classes.getState());
      const lacking = [...shown].flatMap(([nodeId, placed]) =>
        classesOf(placed.drawing).every((name) => have.has(name)) ? [] : [nodeId],
      );
      unstyled.setState(new Set(lacking), true);
    };

    /** Styles those left without, once what's on the page fits again: another went, or changed. */
    const restyle = () => {
      if (unstyled.getState().size === 0) return;
      const all = new Set(
        [...shown.values(), ...held.values()].flatMap(({ drawing }) => classesOf(drawing)),
      );
      if (canCompile(all)) classes.setState([...all], true);
    };

    /** Works out {@link OwnDrawings.outdated}: what's shown of them was drawn from other values. */
    const noteOutdated = () => {
      for (const nodeId of gaveUp) {
        const one = wanted.get(nodeId);
        const isOld = one !== undefined && known(one) === undefined;
        if (!isOld || shown.get(nodeId)?.key === one.key) gaveUp.delete(nodeId);
      }
      outdated.setState(
        [...gaveUp].some((nodeId) => shown.has(nodeId)),
        true,
      );
    };

    const tell = () => {
      engine.setDrawings((nodeId) => shown.get(nodeId)?.drawing);
      noteUnstyled();
      restyle();
    };

    /** Drops what waits in the place of `nodeId`. The next to wait there has a second of its own. */
    const drop = (nodeId: string) => {
      clearTimeout(held.get(nodeId)?.timer);
      held.delete(nodeId);
    };

    /** Shows `next`, drawn from `one`, in its place once it's styled. Returns whether that's a change. */
    const show = ({ nodeId, key, component }: Wanted, next: OwnDrawing): boolean => {
      if (held.get(nodeId)?.drawing === next) return false;
      const same = shown.get(nodeId)?.drawing === next;
      // Styled already or not: what its CSS is there for now may go.
      if (!same) collect(next, [...shown.values(), ...held.values()]);
      if (same || isStyled(next)) {
        drop(nodeId);
        shown.set(nodeId, { drawing: next, key });
        return !same;
      }
      // From when one first waited here: typing on mustn't put it off.
      const timer =
        held.get(nodeId)?.timer ?? setTimeout(() => showHeld((id) => id === nodeId), UNSTYLED_MS);
      held.set(nodeId, { drawing: next, key, component, timer });
      return false;
    };

    /** Shows the drawings that wait, of those `isReady` says may be shown. */
    const showHeld = (isReady: (nodeId: string, drawing: OwnDrawing) => boolean) => {
      let changed = false;
      for (const [nodeId, { drawing: next, key }] of held) {
        if (!isReady(nodeId, next)) continue;
        drop(nodeId);
        shown.set(nodeId, { drawing: next, key });
        changed = true;
      }
      if (changed) tell();
    };

    const ask = async (one: Wanted): Promise<Answer | undefined> => {
      const { source, contract, descriptor } = one.component;
      try {
        const result = await draw(sessionId(), { source, contract, descriptor }, one.props);
        const drawing = drawingOf(result);
        return drawing === undefined ? undefined : { drawing, isDead: hasDied(result) };
      } catch (error) {
        // silent: it's drawn again once, after a minute; the canvas's notice says so if that fails.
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
        if (answer === undefined) failedNow(nodeId);
        // Else it was trusted while it was asked for: that answer is out of date, and it waits again.
        else if (answer.drawing !== UNTRUSTED || trust === untrusted) {
          keep(one, answer);
          noLongerFailing(nodeId);
          // The values have changed since: a drawing shows all the same until theirs comes, so
          // what's being typed is followed, unless theirs is here or shown already (an Undo) or the
          // component is another now. Why the old ones couldn't be drawn says nothing of these.
          const now = wanted.get(nodeId);
          if (
            "html" in answer.drawing &&
            now?.component === one.component &&
            known(now) === undefined &&
            shown.get(nodeId)?.key !== now.key &&
            show(one, answer.drawing)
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
        noLongerFailing(one.nodeId);
        changed = show(one, drawn) || changed;
      }
      if (changed) tell();
      noteOutdated();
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
      for (const [nodeId, { component }] of held) {
        const now = wanted.get(nodeId);
        // An Undo to what's shown leaves nothing to wait for.
        if (now?.component !== component || shown.get(nodeId)?.key === now.key) drop(nodeId);
      }
      if (gone) tell();
      // All are asked for now: one that fails again is asked for at what's left of its minute.
      dontAskLater();
      askedAgain = false;
      askedSpoiled = false;
      askAll();
    };

    const stop = [
      styled.subscribe(() => showHeld((_, next) => isStyled(next))),
      classes.subscribe(noteUnstyled),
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
        forgetTold();
        askAll();
      }),
      onSpoiled(() => {
        byValues = newByValues();
        died = new WeakMap();
        forgetTold();
        // One that waited in a place with nothing in it yet has to be asked for, however often.
        if ([...held.keys()].some((nodeId) => !shown.has(nodeId)) && askedSpoiled) {
          dontAskLater();
          askedAgain = false;
        }
        for (const nodeId of held.keys()) drop(nodeId);
        // At once the first time: two that break each other's view would go on and on.
        if (!askedSpoiled) askAll();
        else if (!askedAgain) askLater();
        askedSpoiled = true;
      }),
    ];
    update();
    const retryHere = () => {
      // Their minute is over already, so one that fails now is said at once.
      gaveUp.clear();
      askAll();
    };
    retryShown = retryHere;
    return () => {
      stopped = true;
      if (retryShown === retryHere) retryShown = () => undefined;
      outdated.setState(false, true);
      dontAskLater();
      for (const nodeId of held.keys()) drop(nodeId);
      for (const each of stop) each();
      unstyled.setState(new Set(), true);
    };
  };

  const drawnOn: OwnDrawings["drawnOn"] = (site, pageId) =>
    Object.fromEntries(
      wantedOn(site, pageId, nameOf).flatMap((one) => {
        const drawing = known(one);
        return drawing === undefined
          ? []
          : [[ownDrawingKey(one.component, one.props), drawing] as const];
      }),
    );

  let last:
    | (Pick<SiteDoc, "components" | "media"> & { count: number; catalogue: Catalogue })
    | undefined;
  /** The catalogue with what's left out by `drawingOf`, which says what's known of an element. */
  const catalogueBy = (
    { components, media }: Pick<SiteDoc, "components" | "media">,
    drawingOf: (one: Pick<Wanted, "component" | "key">) => OwnDrawing | undefined,
  ): Catalogue => {
    // Looked up as an element is asked about, so an edit of a page works nothing out here.
    const drawingsOf: DrawingsOf = ({ id }) => {
      const component = components[id];
      if (component === undefined) return () => undefined;
      const name = nameOf(component);
      return (props) => {
        const given = drawnProps({ media }, props as NodeDoc["props"], component);
        return drawingOf({ component, key: keyOf(given, component, name) });
      };
    };
    return catalogueWith(Object.values(components), drawingsOf);
  };
  /** The catalogue of `site` by all that's known: what main told of a publish first. */
  const catalogueKnown = (site: SiteDoc) =>
    catalogueBy(site, (one) => toldByMain.get(one.key) ?? sureOf(one));
  const catalogue = () => {
    const site = session.history.document.getState();
    const { components, media } = site;
    if (Object.keys(components).length === 0) return session.catalogue();
    if (
      last?.components !== components ||
      last.media !== media ||
      last.count !== count.getState()
    ) {
      last = { components, media, count: count.getState(), catalogue: catalogueKnown(site) };
    }
    return last.catalogue;
  };
  const catalogueOf: OwnDrawings["catalogueOf"] = (site) => {
    const open = session.history.document.getState();
    // These two are all of a site it's made from: one with the same has the one kept.
    return site.components === open.components && site.media === open.media
      ? catalogue()
      : catalogueKnown(site);
  };
  const catalogueForPublish = () => {
    const site = session.history.document.getState();
    if (Object.keys(site.components).length === 0) return session.catalogue();
    return catalogueBy(site, (one) => {
      const told = toldByMain.get(one.key);
      const mayPass = told !== undefined && "problem" in told && told.problem === "code";
      return (mayPass ? undefined : told) ?? sureOf(one);
    });
  };

  const told: OwnDrawings["told"] = (drawings) => {
    const site = session.history.document.getState();
    const next = new Map<string, OwnDrawing>();
    for (const id of site.pageOrder) {
      for (const { component, props, key } of wantedOn(site, id, nameOf)) {
        // The Header's and Footer's are on every page.
        if (next.has(key)) continue;
        const drawing = drawings[ownDrawingKey(component, props)];
        if (drawing === undefined) continue;
        // The one held already, if it's the same: it's cleaned once, however often main says so.
        const held = [toldByMain.get(key), byValues.get(key)?.drawing];
        next.set(key, held.find((each) => sameJson(each, drawing)) ?? drawing);
      }
    }
    const before = toldByMain;
    toldByMain = next;
    // Publish asks each time it opens: with nothing new, Site Check has nothing to check again.
    const isNew = [...next].some(([key, drawing]) => before.get(key) !== drawing);
    if (isNew || next.size !== before.size) changed();
  };

  return {
    classes,
    styledWith: (names) => styled.setState(names, true),
    connect,
    drawnOn,
    catalogue,
    catalogueOf,
    catalogueForPublish,
    told,
    unstyled,
    outdated,
    retry: () => retryShown(),
    count,
  };
}

/** Each drawing's classes, found once: it's asked about as it comes, and at each compile it waits for. */
const classesFound = new WeakMap<OwnDrawing, readonly string[]>();

/** The classes in `drawing` as it's shown, and none for one that isn't. */
function classesOf(drawing: OwnDrawing): readonly string[] {
  const known = classesFound.get(drawing);
  if (known !== undefined) return known;
  const shown = cleanedDrawing(drawing);
  const found =
    "html" in shown
      ? [
          ...new Set([
            ...OWN_DRAWING_CLASSES,
            ...classesOfHtml(shown.html),
            ...enlargeClasses(shown.html),
            ...frameClasses(shown.html),
          ]),
        ]
      : [];
  classesFound.set(drawing, found);
  return found;
}

/** Whether page `pageId` shows the same of `before` and `after`, as far as drawings go. */
const shownAlike = (before: SiteDoc, after: SiteDoc, pageId: SiteDoc["homePageId"]): boolean =>
  before.components === after.components &&
  before.media === after.media &&
  before.pages[pageId]?.doc === after.pages[pageId]?.doc &&
  before.sharedSections === after.sharedSections &&
  canvasLayout(before, pageId) === canvasLayout(after, pageId);
