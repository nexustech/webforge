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
import { drawingOf, UNTRUSTED } from "../../shared/own-drawing-answers.js";

/** Draws `component`, of the open site, with `props`: C3's `draw`, which checks trust first. */
export type DrawOwn = (
  component: DrawnComponent,
  props: Readonly<Record<string, unknown>>,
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
};

/** What {@link drawOwnComponents} gives. */
export type DrawnForBuild =
  | { readonly status: "drawn"; readonly drawings?: SiteSnapshot["drawings"] }
  /** Webforge couldn't draw one, twice over: nothing is known to be wrong with the site. */
  | { readonly status: "not-drawn" }
  | { readonly status: "cancelled" };

/**
 * The most times a build asks for every drawing. The second finds them as they were, unless one
 * broke another's view, and by the fourth the shared view has caught which.
 */
const PASSES_MAX = 4;

/** The parts of a site that say which of its components a build shows, and with what. */
type DrawnSite = Pick<SiteSnapshot, "components" | "layout" | "pages" | "media">;

/** {@link drawOwnComponents} for the open site, as main's builds call it. */
export type DrawForBuild = (
  site: DrawnSite,
  sources: OwnSources,
  options?: Omit<DrawOptions, "draw">,
) => Promise<DrawnForBuild>;

/** An element to draw, one for all that are drawn alike. */
type Wanted = { readonly component: SnapshotComponent; readonly props: NodeDoc["props"] };

/** The elements `site` shows that its own components draw, by {@link ownDrawingKey}. */
function wantedIn(site: DrawnSite): Map<string, Wanted> {
  const components = new Map(Object.values(site.components ?? {}).map((each) => [each.type, each]));
  const wanted = new Map<string, Wanted>();
  if (components.size === 0) return wanted;
  const pictures = new Set<string>(site.media.map(({ id }) => id));
  const visit = ({ type, props: given }: NodeDoc) => {
    const component = isStoredComponentType(type) ? components.get(type) : undefined;
    if (component === undefined) return;
    const { fields } = component.descriptor;
    const props = withoutGonePictures(fields, given, (id) => pictures.has(id));
    wanted.set(ownDrawingKey(component, props), { component, props });
  };
  walk(site.layout.header, "header", visit, true);
  walk(site.layout.footer, "footer", visit, true);
  for (const { id, doc } of site.pages) walk(doc.content, pageId(id), visit, true);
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
 * One that couldn't be drawn just then, for no fault of its own, is tried once more. If that fails
 * too, the build stops (ADR 0028 point 4): a section the owner did nothing to mustn't go from a
 * live site.
 */
export async function drawOwnComponents(
  site: DrawnSite,
  sources: OwnSources,
  { draw, signal, onProgress, goesOn = false }: DrawOptions,
): Promise<DrawnForBuild> {
  const wanted = wantedIn(site);
  const drawings: Record<string, OwnDrawing> = {};
  /** The components that couldn't be drawn just then, in a build that goes on: asked for no more. */
  const given = new Set<string>();

  /** Asks for `one`: its drawing, `undefined` for none just then, or `closed` with the site. */
  const askFor = async ({
    component,
    props,
  }: Wanted): Promise<OwnDrawing | "closed" | undefined> => {
    const { id, contract, descriptor } = component;
    const source = Object.hasOwn(sources, id) ? (sources[id] ?? "") : "";
    if (source.trim() === "") return UNTRUSTED;
    if (given.has(id)) return undefined;
    const ask = () => draw({ source, contract, descriptor }, props);
    let result = await ask();
    if (drawingOf(result) === undefined && !isClosed(result) && !isGivenUp(signal)) {
      result = await ask();
    }
    return isClosed(result) ? "closed" : drawingOf(result);
  };

  if (isGivenUp(signal)) return { status: "cancelled" };
  for (let pass = 0; pass < PASSES_MAX; pass += 1) {
    let changed = false;
    let done = 0;
    for (const [key, one] of wanted) {
      if (pass === 0) onProgress?.({ stage: "components", done, total: wanted.size });
      done += 1;
      const drawing = await askFor(one);
      if (drawing === "closed" || isGivenUp(signal)) return { status: "cancelled" };
      if (drawing === undefined) {
        if (!goesOn) return { status: "not-drawn" };
        given.add(one.component.id);
      }
      if (sameJson(drawings[key], drawing)) continue;
      changed = true;
      if (drawing === undefined) delete drawings[key];
      else drawings[key] = drawing;
    }
    if (!changed) return { status: "drawn", drawings };
  }
  return goesOn ? { status: "drawn", drawings } : { status: "not-drawn" };
}

/** Asked again after each wait, as it can come at any time. */
const isGivenUp = (signal: AbortSignal | undefined): boolean => signal?.aborted === true;

/** Whether the site or the window closed first, so there's nothing left to build. */
const isClosed = (result: DrawResult): boolean =>
  result.status === "failed" &&
  (result.reason === "closed" || result.reason === "no-site" || result.reason === "stale-session");
