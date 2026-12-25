import { plural, t } from "@webforge/i18n/components";
import {
  type ColorRef,
  collectionItems,
  colorFieldsIn,
  countOwnColorUses,
  designAt,
  formatColorRef,
  type IsColorField,
  isPageIn,
  isSharedCopy,
  newOwnColorId,
  type Oklch,
  type OneOffUse,
  OWN_COLOR_NAME_MAX,
  OWN_COLORS_MAX,
  oneOffUsesIn,
  rewriteOneOffUses,
  rewriteOwnColorUses,
  type SiteDoc,
  sameJson,
  type ThemeTokens,
  toOwnColor,
} from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { hexOf, hexToOklch, nearestColour, shadeOf } from "@webforge/themes";
import type { ThemeChange } from "../editor/theme-preview.js";
import { changeTheme, type ThemeAsks, type ThemeSession, theme } from "./theme-edits.js";

/** The theme as it would be with colour `id` of the person's own set to `color` (5.30). */
export function withOwnColor(tokens: ThemeTokens, id: string, color: Oklch): ThemeTokens {
  const next = structuredClone(tokens);
  const colour = next.ownColors?.find((each) => each.id === id);
  if (colour !== undefined) colour.color = { ...color };
  return next;
}

/**
 * Adds `colour` to the person's own in `tokens`, unless it has as many as it takes: checked as the
 * change is made, as another may have been added while it waited ({@link changeTheme}).
 */
function appendOwnColor(
  tokens: ThemeTokens,
  colour: NonNullable<ThemeTokens["ownColors"]>[number],
): void {
  const colors = tokens.ownColors ?? [];
  if (colors.length < OWN_COLORS_MAX) tokens.ownColors = [...colors, colour];
}

/**
 * Adds one of the person's own colours, `name` and `color`, to the theme (TC-1b, #1218): one step.
 * Its new id, which every use of it refers to, or undefined if the theme has as many as it takes.
 */
export async function addOwnColor(
  session: ThemeSession,
  asks: ThemeAsks,
  name: string,
  color: Oklch,
): Promise<string | undefined> {
  const colors = theme(session).ownColors ?? [];
  if (colors.length >= OWN_COLORS_MAX) return undefined;
  const id = newOwnColorId(colors.map((each) => each.id));
  const added = await changeTheme(
    session,
    asks,
    t("theme.history.ownAdded", { name }),
    undefined,
    (tokens) => {
      appendOwnColor(tokens, { id, name, color });
    },
  );
  return added === "changed" ? id : undefined;
}

/** Renames colour `id` (TC-1b): one step. A use refers to its id, so none changes. */
export function renameOwnColor(
  session: ThemeSession,
  asks: ThemeAsks,
  id: string,
  name: string,
): Promise<ThemeChange> {
  const was = theme(session).ownColors?.find((each) => each.id === id);
  if (was === undefined) return Promise.resolve("declined");
  if (was.name === name) return Promise.resolve("already");
  return changeTheme(
    session,
    asks,
    t("theme.history.ownRenamed", { from: was.name, name }),
    undefined,
    (tokens) => {
      const colour = tokens.ownColors?.find((each) => each.id === id);
      if (colour !== undefined) colour.name = name;
    },
  );
}

/** Changes colour `id`'s colour (TC-1b): one step, and every use of it follows. */
export function setOwnColor(
  session: ThemeSession,
  asks: ThemeAsks,
  id: string,
  color: Oklch,
): Promise<ThemeChange> {
  const was = theme(session).ownColors?.find((each) => each.id === id);
  if (was === undefined) return Promise.resolve("declined");
  if (sameJson(was.color, color)) return Promise.resolve("already");
  return changeTheme(
    session,
    asks,
    t("theme.history.ownChanged", { name: was.name }),
    undefined,
    (tokens) => {
      const colour = tokens.ownColors?.find((each) => each.id === id);
      if (colour !== undefined) colour.color = color;
    },
  );
}

/**
 * What becomes of a deleted colour's uses (TC-1b): each given to another of the person's colours,
 * its shade and opacity kept; or each kept as a one-off colour of its own, as it looks now. A
 * colour is never lost silently.
 */
export type OwnColorUses =
  | { readonly kind: "replace"; readonly to: string }
  | { readonly kind: "oneOff" };

/**
 * Deletes colour `id` (TC-1b): one step, with its uses as `uses` says, so none is left referring
 * to a colour the theme no longer has. `isColorField` tells which fields hold colours. Both colours
 * are looked up as the change is made, as another may have changed or deleted them while it waited
 * ({@link changeTheme}): uses whose new colour is gone by then are kept as one-offs instead.
 */
export function deleteOwnColor(
  session: ThemeSession,
  asks: ThemeAsks,
  id: string,
  uses: OwnColorUses,
  isColorField: IsColorField,
): Promise<ThemeChange> {
  const was = theme(session).ownColors?.find((each) => each.id === id);
  if (was === undefined) return Promise.resolve("declined");
  if (uses.kind === "replace" && !theme(session).ownColors?.some((each) => each.id === uses.to)) {
    return Promise.resolve("declined");
  }
  return changeTheme(
    session,
    asks,
    t("theme.history.ownDeleted", { name: was.name }),
    undefined,
    (tokens) => {
      tokens.ownColors = (tokens.ownColors ?? []).filter((each) => each.id !== id);
    },
    {
      site: (draft, before) => {
        const color = before.ownColors?.find((each) => each.id === id)?.color ?? was.color;
        const asOneOff = (ref: ColorRef) =>
          formatColorRef({
            // As it looks on the page: its shade worked out, the same everywhere from now on.
            base: { hex: hexOf(ref.shade === undefined ? color : shadeOf(color, ref.shade)) },
            ...(ref.opacity === undefined ? {} : { opacity: ref.opacity }),
          });
        const replaced =
          uses.kind === "replace" && draft.theme.ownColors?.some((each) => each.id === uses.to);
        rewriteOwnColorUses(draft, id, isColorField, replaced ? toOwnColor(uses.to) : asOneOff);
      },
    },
  );
}

/**
 * Makes one-off colour `hex` one of the person's colours, `name` (TC-3, #1221): added to the
 * theme's list, and every use of it across the site made a reference to it, each keeping its
 * opacity, all in one step, which one undo reverses. Its new id, or undefined if the theme has as
 * many colours as it takes. `isColorField` tells which fields hold colours.
 */
export async function addOneOffToOwnColors(
  session: ThemeSession,
  asks: ThemeAsks,
  hex: string,
  name: string,
  isColorField: IsColorField,
): Promise<string | undefined> {
  const colors = theme(session).ownColors ?? [];
  if (colors.length >= OWN_COLORS_MAX) return undefined;
  const id = newOwnColorId(colors.map((each) => each.id));
  const named = name.trim().slice(0, OWN_COLOR_NAME_MAX);
  const added = await changeTheme(
    session,
    asks,
    t("theme.history.ownFromOneOff", { name: named }),
    undefined,
    (tokens) => {
      appendOwnColor(tokens, { id, name: named, color: hexToOklch(hex) });
    },
    {
      site: (draft) => {
        rewriteOneOffUses(draft, hex, isColorField, toOwnColor(id));
      },
    },
  );
  return added === "changed" ? id : undefined;
}

/**
 * Gives every use of one-off colour `hex` the nearest of the person's colours (TC-4, #1222), each
 * keeping its opacity: one step, named for both, its toast saying how far it reached, with Undo
 * (LF-15). The colour's name, or undefined while they have none, or if it's deleted while the
 * change waits for a version to be saved: then nothing changes. Nothing in the theme changes, so
 * a built-in theme stays as it is. The step's label names no hex, as it's kept and shown in either
 * mode; the toast names it in Advanced mode only (UI rules §8.3, #1738).
 */
export async function applyNearestOwnColor(
  session: ThemeSession,
  asks: ThemeAsks,
  hex: string,
  isColorField: IsColorField,
  advanced: boolean,
): Promise<string | undefined> {
  const nearest = nearestColour(hexToOklch(hex), theme(session).ownColors ?? []);
  if (nearest === undefined) return undefined;
  const labelOf = (name: string) => t("theme.history.oneOffToNearest", { name });
  const site = session.history.document.getState();
  const uses = oneOffUsesIn(site, isColorField).find((each) => each.hex === hex.toLowerCase());
  const pages = pagesShowing(site, uses?.uses ?? []);
  await asks.siteWide.beforeUnaskedChange({
    action: labelOf(nearest.name),
    confirm: labelOf(nearest.name),
    destructive: false,
    affectedPages: pages,
  });
  // Looked up again after the wait: it may have been deleted or renamed meanwhile.
  const now = theme(session).ownColors?.find((each) => each.id === nearest.id);
  if (now === undefined) return undefined;
  session.edit(
    "props",
    labelOf(now.name),
    (draft) => {
      rewriteOneOffUses(draft, hex, isColorField, toOwnColor(nearest.id));
    },
    {
      announce: advanced
        ? plural("theme.changed.oneOffToNearest", pages, { name: now.name, hex })
        : plural("theme.changed.oneOffToNearestSimple", pages, { name: now.name }),
    },
  );
  return now.name;
}

/**
 * How many pages show `uses` (PR 1324's review): a page's own, each once; every page that shows the
 * Header or Footer, for theirs; each page with a copy of a shared section; each post of a design.
 */
export function pagesShowing(site: SiteDoc, uses: readonly OneOffUse[]): number {
  const pages = new Set<string>();
  const all = Object.entries(site.pages);
  for (const { on } of uses) {
    if (on === "header" || on === "footer") {
      for (const [id, page] of all) {
        if (!(on === "header" ? page.settings.hideHeader : page.settings.hideFooter)) pages.add(id);
      }
    } else if (isPageIn(site.pages, on)) {
      pages.add(on);
    } else {
      const design = designAt(site, on);
      if (design !== undefined) {
        for (const post of collectionItems(site, design.id)) pages.add(post.id);
      } else {
        for (const [id, page] of all) {
          const copies = page.doc.content.filter(isSharedCopy);
          if (copies.some((copy) => copy.props.sharedSectionId === on)) pages.add(id);
        }
      }
    }
  }
  return pages.size;
}

/** How many times colour `id` is used across the site: what deleting it asks about. */
export const ownColorUseCount = (
  session: ThemeSession,
  id: string,
  isColorField: IsColorField,
): number => countOwnColorUses(session.history.document.getState(), id, isColorField);

/**
 * Which fields of `library`'s components hold colours: a `color` field, or a list item's
 * (`items.iconColor`). A deleted colour's uses are found in these only (#1218).
 */
export const colorFieldsOf = (library: ComponentLibrary): IsColorField =>
  colorFieldsIn(library.components);

/** Each site's one-offs as last found, with the components they were found by. */
const found = new WeakMap<
  SiteDoc,
  { readonly library: ComponentLibrary; readonly uses: ReturnType<typeof oneOffUsesIn> }
>();

/**
 * Every one-off colour `site` uses, with where (TC-4), kept for the site and the components it was
 * found by: finding them walks the whole site, and the Theme tab's search takes the list off and
 * puts it back at each letter. A site is never changed in place, so another one walks again.
 */
export function oneOffsOf(
  site: SiteDoc,
  library: ComponentLibrary,
): ReturnType<typeof oneOffUsesIn> {
  const known = found.get(site);
  if (known?.library === library) return known.uses;
  const uses = oneOffUsesIn(site, colorFieldsOf(library));
  found.set(site, { library, uses });
  return uses;
}
