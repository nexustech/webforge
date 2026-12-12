import {
  type FileMeta,
  type ImageMeta,
  mediaIdSchema,
  type PageId,
  type SiteDoc,
} from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { starterSite } from "../../shared/starter-site.js";
import type { CanvasPointer } from "../editor/canvas-pointer.js";
import { createEditorSession, type EditorSession } from "../editor/editor-session.js";
import { createOwnThemes, type OwnThemes } from "../editor/own-themes.js";
import { type CommandRegistry, createCommandRegistry } from "../shell/commands.js";
import {
  createSiteWideConfirm,
  type SiteWideAction,
  type SiteWideConfirm,
} from "../shell/confirm-site-wide.js";
import {
  type ContextualToolbarRegistry,
  createContextualToolbars,
} from "../shell/contextual-toolbars.js";
import { createPanelRegistry, type PanelRegistry } from "../shell/panels.js";
import { createPreferencesStore, type PreferencesStore } from "../shell/preferences-store.js";
import type { ThemePanelDeps } from "../theme/register-theme-panel.js";
import { createStudio } from "../theme/studio/studio-state.js";
import type { StyleAsks } from "../theme/style/style-apply.js";
import type { ThemeAsks } from "../theme/theme-edits.js";
import { fakeFonts } from "./fake-fonts.js";
import { storyPreloadApi } from "./story-preload.js";

/**
 * The renderer's own fixtures (2.20, B6), for tests and stories in every area: an editor session
 * and the registries an area registers into. The fake canvas engine is in
 * `@webforge/test-utils/renderer`; a fake preload API in `./preload.ts` (tests only).
 */

/** A photo in Media, as the media tests and the clipboard's use it: the shop, with no alt text yet. */
export const PHOTO: ImageMeta = {
  id: mediaIdSchema.parse("photo"),
  hash: "a".repeat(64),
  name: "shop",
  fileName: "shop.jpg",
  kind: "image",
  mimeType: "image/jpeg",
  width: 1600,
  height: 1000,
  alt: "",
};

/** A document in Media: the price list, a PDF. */
export const PRICES: FileMeta = {
  id: mediaIdSchema.parse("prices"),
  hash: "b".repeat(64),
  name: "prices",
  fileName: "prices.pdf",
  kind: "file",
  mimeType: "application/pdf",
};

/**
 * Names 60 characters long, for UI rules §8.5's "long" state (#1767, #1731): a story or test with
 * the longest names someone is likely to give, to show none is cut where it mustn't be. A site, a
 * page, a site's file and the folder it's in; one that needs another kind adds it here.
 */
export const LONG_NAMES = {
  site: "Hightown Plumbing, Heating, and Bathroom Renovations Limited",
  page: "Boiler Servicing, Repairs and Emergency Callouts Across Town",
  fileName: "Hightown Plumbing Heating & Bathroom Renovations 2026.wforge",
  folder: String.raw`D:\Customer websites\2026\Hightown Plumbing, Heating & Baths`,
} as const;

/**
 * An editor session on `site` (a new site's starter page by default), with the site library, on
 * `pageId` or the home page: what a panel, command or dialog works on.
 */
export function sessionWith(site: SiteDoc = starterSite(), pageId?: PageId): EditorSession {
  return createEditorSession(siteLibrary, site, pageId ?? site.homePageId);
}

/** The registries an area registers into, empty, and the preferences it reads. */
export type TestRegistries = {
  readonly panels: PanelRegistry;
  readonly commands: CommandRegistry;
  readonly toolbars: ContextualToolbarRegistry;
  readonly preferences: PreferencesStore;
};

/**
 * Empty registries, as the app creates them: commands with Windows' keys unless `mac`, so a test
 * doesn't depend on the machine it runs on.
 */
export function registriesForTest({
  mac = false,
}: {
  readonly mac?: boolean;
} = {}): TestRegistries {
  return {
    panels: createPanelRegistry(),
    commands: createCommandRegistry({ mac }),
    toolbars: createContextualToolbars(),
    preferences: createPreferencesStore(),
  };
}

/** A {@link siteWideForTest}: the window's site-wide confirmations, with what they were asked. */
export type SiteWideForTest = SiteWideConfirm & {
  /** Each question asked, in order. */
  readonly asked: readonly SiteWideAction[];
  /** The answer to the next question: a test sets it to answer no, then yes. */
  agree: boolean;
};

/**
 * The window's site-wide confirmations (D7) for a test or a story, answering each question at once
 * with `agree`: yes unless it's given or set to no. The real ones otherwise, so Version History's
 * hook still runs. Every part of the editor that changes more than the page shown is given one
 * (#2011): none has a path that changes the site without asking.
 */
export function siteWideForTest({
  agree = true,
}: {
  readonly agree?: boolean;
} = {}): SiteWideForTest {
  const confirm = createSiteWideConfirm();
  const asked: SiteWideAction[] = [];
  const fixture: SiteWideForTest = {
    ...confirm,
    asked,
    agree,
    confirmSiteWide(action) {
      asked.push(action);
      const answered = confirm.confirmSiteWide(action);
      confirm.answer(fixture.agree);
      return answered;
    },
  };
  return fixture;
}

/** The person's own themes (My themes, 2.23) for a test or a story, kept in a story's preload API. */
export function ownThemesForTest(): OwnThemes {
  return createOwnThemes(() => storyPreloadApi().themes);
}

/** A {@link themeAsksForTest}: what a theme change asks with, its confirmations to hand. */
export type ThemeAsksForTest = ThemeAsks & { readonly siteWide: SiteWideForTest };

/**
 * What a theme change asks with (D7, 2.23), as the window gives it: {@link siteWideForTest}, and the
 * names of the person's own themes, so a change to a built-in theme saves their own as in the app.
 */
export function themeAsksForTest({
  agree = true,
  names = ownThemesForTest(),
}: {
  readonly agree?: boolean;
  readonly names?: ThemeAsks["names"];
} = {}): ThemeAsksForTest {
  return { siteWide: siteWideForTest({ agree }), names };
}

/** What the Theme tab is registered with (2.3a), as the window gives it, in Simple mode unless told. */
export function themePanelDepsForTest({
  preferences = createPreferencesStore(),
}: {
  readonly preferences?: PreferencesStore;
} = {}): ThemePanelDeps {
  return {
    siteWide: siteWideForTest(),
    studio: createStudio(),
    ownThemes: ownThemesForTest(),
    fonts: () => fakeFonts(),
    preferences,
  };
}

/**
 * What *Style this ‹kind›…* applies with (3.13a), as the window gives it: one
 * {@link siteWideForTest} for a change beyond the page and the theme's look alike.
 */
export function styleAsksForTest({ agree = true }: { readonly agree?: boolean } = {}): StyleAsks & {
  readonly siteWide: SiteWideForTest;
} {
  const theme = themeAsksForTest({ agree });
  return { siteWide: theme.siteWide, theme };
}

/** A {@link canvasPointerForTest}: a canvas pointer, with what it was told to show. */
export type CanvasPointerForTest = CanvasPointer & {
  /** Each call, in order: what it outlined, and where it marked a drop. */
  readonly calls: readonly (
    | readonly ["outline", string | null]
    | readonly ["markDrop", Parameters<CanvasPointer["markDrop"]>[0]]
  )[];
};

/** The canvas's pointer for a panel drawn without a canvas: it records what it's told to show. */
export function canvasPointerForTest(): CanvasPointerForTest {
  const calls: CanvasPointerForTest["calls"][number][] = [];
  return {
    calls,
    outline: (nodeId) => calls.push(["outline", nodeId]),
    markDrop: (mark) => calls.push(["markDrop", mark]),
  };
}
