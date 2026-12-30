// What a site's own components draw for a build of it (C5, #2163, ADR 0028): loaded at the first
// build of a site that has any, as main's start-up has no use for it (#892).
import {
  isStoredComponentType,
  type NodeDoc,
  type OwnDrawing,
  ownDrawingKey,
  pageId,
  type SiteSnapshot,
  type SnapshotComponent,
  sameJson,
  walk,
  withoutGonePictures,
} from "@webforge/model";
import type { DrawnComponent, DrawResult } from "../../shared/ipc/components.js";
import type { BuildProgress } from "../../shared/ipc/site.js";
import { drawingOf, hasDied } from "../../shared/own-drawing-answers.js";
import type { NotDrawn } from "../../shared/what-to-fix.js";
import { unlessStopped } from "../unless-stopped.js";

/**
 * Draws `component`, of the open site, with `props`: C3's `draw`, which checks trust first, and
 * tries one that failed again in a new view when it's asked for `afresh`.
 */
export type DrawOwn = (
  component: DrawnComponent,
  props: Readonly<Record<string, unknown>>,
  options: { readonly afresh: boolean },
) => Promise<DrawResult>;

/** The source of each component a build may draw, by its id. */
export type OwnSources = Readonly<Record<string, string>>;

/** What {@link drawOwnComponents} is given besides the site. */
export type DrawOptions = {
  readonly draw: DrawOwn;
  readonly signal?: AbortSignal | undefined;
  readonly onProgress?: ((progress: BuildProgress) => void) | undefined;
  /**
   * Whether to go on without an element that couldn't be drawn just then: a preview does, as it
   * changes nothing that's live, and its next build draws it again.
   */
  readonly goesOn?: boolean;
  /**
   * Whether one that couldn't be drawn, or hung, gets its one more try, in a new view: as a build
   * does unless it `goesOn`, when the next has another go. Said by itself where nothing follows.
   */
  readonly triesAgain?: boolean;
};

/** What {@link drawOwnComponents} gives. */
export type DrawnForBuild =
  | { readonly status: "drawn"; readonly drawings?: SiteSnapshot["drawings"] }
  | { readonly status: "not-drawn"; readonly problem: NotDrawn }
  | { readonly status: "cancelled" };

/**
 * The most times a build asks for every drawing. The second finds them as they were, unless one
 * broke another's view, and by the fourth the shared view has caught which.
 */
const PASSES_MAX = 4;

/** The parts of a site that say which of its components a build shows, and with what. */
type DrawnSite = Pick<SiteSnapshot, "components" | "layout" | "pages"> & {
  /** Every picture in its Media: one that isn't here counts as deleted. */
  readonly media: readonly Pick<SiteSnapshot["media"][number], "id">[];
};

/** {@link drawOwnComponents} for the open site, as main's builds call it. */
export type DrawForBuild = (
  site: DrawnSite,
  sources: OwnSources,
  options?: Omit<DrawOptions, "draw">,
) => Promise<DrawnForBuild>;

/** An element to draw, one for all that are drawn alike. */
type Wanted = {
  readonly component: SnapshotComponent;
  readonly props: NodeDoc["props"];
  /** Where the first of them is, to tell the person. */
  readonly at: Pick<NotDrawn, "page" | "place">;
};

/** What says that one like `wanted` couldn't be drawn, by its name as it's shown anywhere. */
async function notDrawn({ component, at }: Wanted): Promise<DrawnForBuild> {
  // Loaded only then: a site whose components all draw has no use for the catalogue here (#892).
  const { shownComponentName } = await import("@webforge/site-components/catalogue-data");
  const item = shownComponentName(component.descriptor);
  return { status: "not-drawn", problem: { code: "not-drawn", item, ...at } };
}

/** The elements `site` shows that its own components draw, by {@link ownDrawingKey}. */
function wantedIn(site: DrawnSite): Map<string, Wanted> {
  const components = new Map(Object.values(site.components ?? {}).map((each) => [each.type, each]));
  const wanted = new Map<string, Wanted>();
  if (components.size === 0) return wanted;
  const pictures = new Set<string>(site.media.map(({ id }) => id));
  const visitIn =
    (at: Wanted["at"]) =>
    ({ type, props: given }: NodeDoc) => {
      const component = isStoredComponentType(type) ? components.get(type) : undefined;
      if (component === undefined) return;
      const { fields } = component.descriptor;
      const props = withoutGonePictures(fields, given, (id) => pictures.has(id));
      const key = ownDrawingKey(component, props);
      if (!wanted.has(key)) wanted.set(key, { component, props, at });
    };
  walk(site.layout.header, "header", visitIn({ place: "header" }), true);
  walk(site.layout.footer, "footer", visitIn({ place: "footer" }), true);
  for (const { id, title, doc } of site.pages) {
    walk(doc.content, pageId(id), visitIn({ page: title }), true);
  }
  return wanted;
}

/**
 * Has each of `site`'s own components drawn for a build of it, one element at a time, those alike
 * once, from `sources`. The source is only text here: `draw` runs none its owner hasn't trusted on
 * this computer, and one that isn't there or is blank counts as not trusted.
 *
 * Components share a view, so a later one can show that an earlier drawing was broken by another's
 * doing. So they're all asked for again until nothing changes: `draw` gives one that still holds as
 * it was, at once.
 *
 * One that couldn't be drawn just then, for no fault of its own, is tried once more, in a new view.
 * If that fails too, the build stops (ADR 0028 point 4), naming it: a section the owner did nothing
 * to mustn't go from a live site.
 *
 * One that hung or crashed is the component's fault, but not on one try, as a very busy computer
 * makes a sound one run out of time. Its component gets one more, alone in a new view after all the
 * rest, whatever the canvas found before. Failing that too, it has no drawing and the build goes on.
 *
 * A preview's build, which `goesOn`, tries nothing afresh: it's drawn again at the next edit. What
 * Publish says before it starts goes on too, but `triesAgain`, so it agrees with the publish (#2937).
 */
export async function drawOwnComponents(
  site: DrawnSite,
  sources: OwnSources,
  { draw, signal, onProgress, goesOn = false, triesAgain = !goesOn }: DrawOptions,
): Promise<DrawnForBuild> {
  const wanted = wantedIn(site);
  const drawings: Record<string, OwnDrawing> = {};
  /** The components that couldn't be drawn just then, in a build that goes on: asked for no more. */
  const given = new Set<string>();
  /** The components that hung or crashed, and have had their one more try. */
  const triedAgain = new Set<string>();

  /** What `one` came to, or `undefined` once the build is given up, or its site has closed. */
  const ask = async (
    { component, props }: Wanted,
    afresh: boolean,
  ): Promise<DrawResult | undefined> => {
    const { id, contract, descriptor } = component;
    const source = Object.hasOwn(sources, id) ? (sources[id] ?? "") : "";
    if (source.trim() === "") return { status: "untrusted" };
    const drawn = draw({ source, contract, descriptor }, props, { afresh });
    // One that takes its time holds up no Cancel: it ends in its view, for nobody.
    const result = signal === undefined ? await drawn : await unlessStopped(drawn, signal);
    return result === undefined || isGivenUp(signal) || isClosed(result) ? undefined : result;
  };

  if (isGivenUp(signal)) return { status: "cancelled" };
  let unsettled: Wanted | undefined;
  for (let pass = 0; pass < PASSES_MAX; pass += 1) {
    let changed = false;
    let done = 0;
    // Grows as it's gone through: one that hung or crashed comes once more, after all the rest.
    const turns = [...wanted];
    for (const [turn, [key, one]] of turns.entries()) {
      const { id } = one.component;
      if (given.has(id)) continue;
      if (pass === 0) onProgress?.({ stage: "components", done, total: wanted.size });
      const isLate = turn >= wanted.size;
      let result = await ask(one, isLate && !triedAgain.has(id));
      if (isLate) triedAgain.add(id);
      if (result !== undefined && drawingOf(result) === undefined)
        result = await ask(one, triesAgain);
      if (result === undefined) return { status: "cancelled" };
      if (hasDied(result) && triesAgain && !triedAgain.has(id)) {
        turns.push([key, one]);
        continue;
      }
      done += 1;
      const drawing = drawingOf(result);
      if (drawing === undefined) {
        if (!goesOn) return notDrawn(one);
        given.add(id);
      }
      if (sameJson(drawings[key], drawing)) continue;
      changed = true;
      unsettled = one;
      if (drawing === undefined) delete drawings[key];
      else drawings[key] = drawing;
    }
    if (!changed) return { status: "drawn", drawings };
  }
  return goesOn || unsettled === undefined ? { status: "drawn", drawings } : notDrawn(unsettled);
}

/** Asked again after each wait, as it can come at any time. */
const isGivenUp = (signal: AbortSignal | undefined): boolean => signal?.aborted === true;

/** Whether the site or the window closed first, so there's nothing left to build. */
const isClosed = (result: DrawResult): boolean =>
  result.status === "failed" &&
  (result.reason === "closed" || result.reason === "no-site" || result.reason === "stale-session");
