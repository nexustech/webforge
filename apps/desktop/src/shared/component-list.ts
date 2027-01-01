import type { OwnDrawing, OwnDrawingsByKey, SnapshotComponent } from "@webforge/model";
import {
  type ComponentLibrary,
  drawnForBuild,
  siteLibrary,
  withStoredComponents,
} from "@webforge/site-components";

/** A site's own components by id, as its file or a build's snapshot has them (C1). */
type OwnComponents = Readonly<Record<string, SnapshotComponent>>;

/** One of its Media: a picture, unless it says otherwise. */
type MediaEntry = { readonly id: string; readonly kind?: string };

/** Each part's list, made once while the part is the same object: a site edit leaves it so. */
const lists = new WeakMap<OwnComponents, ComponentLibrary>();

/**
 * A site's list of components (#2158, C1), in the editor and in the worker that builds it:
 * Webforge's own, with the site's own from its `components` part. A site with none has Webforge's
 * list itself, the same object on every edit, so nothing that keeps work by the list does it
 * again. Two lists of the same components are named alike (`key`), so the export's page cache
 * keeps a page drawn with either.
 */
export function componentsFor(site: {
  readonly components?: OwnComponents | undefined;
}): ComponentLibrary {
  const own = site.components;
  if (own === undefined || Object.keys(own).length === 0) return siteLibrary;
  const kept = lists.get(own);
  if (kept !== undefined) return kept;
  const list = withStoredComponents(siteLibrary, Object.values(own));
  lists.set(own, list);
  return list;
}

/**
 * {@link componentsFor} for the worker that builds `site`, with what its own components drew, as
 * main made it for this build (C5, #2163): one without a drawing is left out.
 */
export function componentsToBuild(site: {
  readonly components?: OwnComponents | undefined;
  readonly drawings?: OwnDrawingsByKey | undefined;
  /** Its Media: a snapshot's pictures, or every item of the site's own. */
  readonly media: Readonly<Record<string, MediaEntry>> | readonly MediaEntry[];
}): ComponentLibrary {
  const own = Object.values(site.components ?? {});
  if (own.length === 0) return siteLibrary;
  const pictures = new Set(
    Object.values(site.media).flatMap(({ id, kind = "image" }) => (kind === "image" ? [id] : [])),
  );
  const drawn = drawnForBuild(site.drawings ?? {}, (id) => pictures.has(id));
  return withStoredComponents(siteLibrary, own, drawn);
}

/** A list with one of a site's own components alone, whose elements all drew `drawing` (#2170). */
export const componentDrawnAs = (
  component: SnapshotComponent,
  drawing: OwnDrawing,
): ComponentLibrary => withStoredComponents(siteLibrary, [component], () => () => drawing);
