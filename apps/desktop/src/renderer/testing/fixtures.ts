import { formatList, t } from "@webforge/i18n";
import {
  type FileMeta,
  type ImageMeta,
  mediaIdSchema,
  type PageEntry,
  type PageId,
  type SiteDoc,
} from "@webforge/model";
import { createStore } from "zustand/vanilla";
import { componentsFor } from "../../shared/component-list.js";
import { DEFAULT_PREFERENCES } from "../../shared/ipc/prefs.js";
import type { Preferences, PreferencesChange } from "../../shared/ipc-contract.js";
import { starterSite } from "../../shared/starter-site.js";
import { type AskFirst, announceSkipped, askFirstFor } from "../editor/ask-first.js";
import type { CanvasPointer } from "../editor/canvas-pointer.js";
import { type CodeTrust, createCodeTrust } from "../editor/code-trust.js";
import { createEditorSession, type EditorSession } from "../editor/editor-session.js";
import { createOwnDrawings, type OwnDrawings } from "../editor/own-drawings.js";
import type { MeasuredSite } from "../editor/window-services.js";
import type { AppSettingsDeps } from "../settings/app-settings.js";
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
import {
  createPreferencesStore,
  type EditorPreferences,
  type PreferencesStore,
} from "../shell/preferences-store.js";
import type { SavingFirst } from "../shell/SavingFirstNote.js";
import type { PageSizesOptions } from "../site-check/page-sizes-store.js";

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

/** The name of one of the site's own components at its longest, 100 characters, for the same state. */
export const LONGEST_COMPONENT_NAME =
  "Opening times, bank holidays and seasonal closures for the bakery, the tea room and all of our shops";

/**
 * A long step's label, for the long state of a list of steps (#1754, #2707, #2708): Site Settings
 * saved with three of its sections changed, its sections joined as the language joins a list, as
 * the Site Settings command names it (`savedLabel` in `site-settings/settings-form.ts`).
 */
export const longStepLabel = (): string =>
  t("site.settings.historySections", {
    sections: formatList(
      (["general", "contact", "search"] as const).map((part) => t(`site.settings.section.${part}`)),
    ),
  });

/**
 * An editor session on `site` (a new site's starter page by default), with the site library, on
 * `pageId` or the home page: what a panel, command or dialog works on.
 */
export function sessionWith(site: SiteDoc = starterSite(), pageId?: PageId): EditorSession {
  return createEditorSession(componentsFor, site, pageId ?? site.homePageId);
}

/** Edits page `pageId` of `session`'s site by `change`, as one undo step: its title, a post's fields. */
export function editPage(
  session: EditorSession,
  pageId: PageId,
  change: (page: PageEntry) => void,
): void {
  session.edit("props", "Edited", (draft) => {
    const page = draft.pages[pageId];
    if (page !== undefined) change(page);
  });
}

/**
 * What the app's parts of Settings are registered with (LF-12), as the window gives it, for a test
 * or a story (#2011): the default preferences, AI apps that opens nothing, version 1.0.0, and
 * updates whose way of looking main hasn't said yet. `deps` replaces any of them.
 */
export function appSettingsDepsForTest(deps: Partial<AppSettingsDeps> = {}): AppSettingsDeps {
  return {
    preferences: preferencesForTest(),
    openAiApps: () => undefined,
    appVersion: "1.0.0",
    updatesAutomatic: () => undefined,
    ...deps,
  };
}

/** A {@link preferencesForTest}: the editor's preferences, with each change it was given. */
export type PreferencesForTest = PreferencesStore & {
  /** Each change saved, in order, as the app would send it to main. */
  readonly saved: readonly PreferencesChange[];
};

/**
 * The editor's preferences for a test or a story (#2011): the defaults, with `preferences` over
 * them, in Design mode unless `mode` says. It saves nowhere, keeping each change in `saved`.
 */
export function preferencesForTest({
  preferences = {},
  mode,
}: {
  readonly preferences?: Partial<Preferences>;
  readonly mode?: EditorPreferences["mode"];
} = {}): PreferencesForTest {
  const saved: PreferencesChange[] = [];
  const store = createPreferencesStore(
    { preferences: { ...DEFAULT_PREFERENCES, ...preferences }, mode },
    {
      preferences: async (change) => {
        saved.push(change);
      },
    },
  );
  return { ...store, saved };
}

/** The registries an area registers into, empty, and what the window gives them all. */
export type TestRegistries = {
  readonly panels: PanelRegistry;
  readonly commands: CommandRegistry;
  readonly toolbars: ContextualToolbarRegistry;
  readonly preferences: PreferencesForTest;
  /** The window's site-wide confirmations (D7): see {@link siteWideForTest}. */
  readonly siteWide: SiteWideForTest;
  /** The canvas's pointer, for Layers and Find: see {@link canvasPointerForTest}. */
  readonly canvas: CanvasPointerForTest;
};

/**
 * Empty registries, as the app creates them: commands with Windows' keys unless `mac`, so a test
 * doesn't depend on the machine it runs on. With the default preferences, site-wide confirmations
 * that agree, and a canvas pointer, so a story or a test registers a panel as its area does.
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
    preferences: preferencesForTest(),
    siteWide: siteWideForTest(),
    canvas: canvasPointerForTest(),
  };
}

/** A {@link siteWideForTest}: the window's site-wide confirmations, with what they were asked. */
export type SiteWideForTest = SiteWideConfirm & {
  /** Each question asked, in order. */
  readonly asked: readonly SiteWideAction[];
  /** The answer to the next question: a test sets it to answer no, then yes. */
  agree: boolean;
  /** The person's *Ask before changes…* (#2543): off, a skippable question is skipped. */
  askFirst: boolean;
};

/**
 * The window's site-wide confirmations (D7) for a test or a story, answering each question at once
 * with `agree`: yes unless it's given or set to no. The real ones otherwise, so Version History's
 * hook still runs. Every part of the editor that changes more than the page shown is given one
 * (#2011): none has a path that changes the site without asking.
 */
export function siteWideForTest({
  agree = true,
  askFirst = true,
}: {
  readonly agree?: boolean;
  readonly askFirst?: boolean;
} = {}): SiteWideForTest {
  const confirm = createSiteWideConfirm({ askFirst: () => fixture.askFirst });
  const asked: SiteWideAction[] = [];
  const fixture: SiteWideForTest = {
    ...confirm,
    asked,
    agree,
    askFirst,
    confirmSiteWide(action) {
      const answered = confirm.confirmSiteWide(action);
      // Skipped, it's never open: only an asked question is recorded and answered.
      if (confirm.current() !== null) {
        asked.push(action);
        confirm.answer(fixture.agree);
      }
      return answered;
    },
  };
  return fixture;
}

/**
 * The window's {@link AskFirst} for a test or a story (#2543): the person's *Ask before changes…*
 * as `askFirst` says (on unless told), announcing on `session` (nowhere unless given), and their
 * *Don't ask me again* changing `preferences`.
 */
export function askFirstForTest({
  askFirst = true,
  session = { announceNext: () => undefined },
  preferences = preferencesForTest({ preferences: { askFirst } }),
}: {
  readonly askFirst?: boolean;
  readonly session?: Pick<EditorSession, "announceNext">;
  readonly preferences?: PreferencesStore;
} = {}): AskFirst {
  return askFirstFor(preferences, session, () => undefined);
}

/**
 * What each step made through a question `siteWide` skipped was announced as (#2543), wired as the
 * window wires it (`announceSkipped`): each notice's words, in order.
 */
export function skippedNoticesForTest(
  siteWide: Pick<SiteWideConfirm, "onSkipped">,
  session: Pick<EditorSession, "announceNext" | "onEntryAdded">,
): readonly string[] {
  const notices: string[] = [];
  announceSkipped(siteWide, askFirstForTest({ session }));
  session.onEntryAdded((_entry, _kind, announced) => {
    if (typeof announced === "object" && announced.unasked === true)
      notices.push(announced.message);
  });
  return notices;
}

/**
 * Version History saving a version first, as a change waiting for it reads it (#1949): always, or
 * never. For a control that says it waits, without a site-wide question to start the save.
 */
export function savingFirstForTest(saving = true): SavingFirst {
  return { savingFirst: () => saving, subscribe: () => () => undefined };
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

/** What the site's own components drew for `session`'s window (C4): nothing yet, and none is asked for. */
export const ownDrawingsForTest = (session: EditorSession): OwnDrawings =>
  createOwnDrawings({
    draw: () => Promise.reject(new Error("nothing is drawn in this test")),
    session,
    sessionId: () => "",
    onTrusted: () => () => undefined,
    onSpoiled: () => () => undefined,
  });

/** The code trust step of `session`'s window, of which main trusts nothing yet, and then all it's told to. */
export function codeTrustForTest(session: EditorSession): CodeTrust {
  const trusted = new Set<string>();
  const keyOf = ({ kind, text }: { kind: string; text: string }) => `${kind}:${text}`;
  return createCodeTrust({
    api: {
      untrusted: async (_session, pieces) => ({
        status: "checked",
        untrusted: pieces.flatMap((piece, at) => (trusted.has(keyOf(piece)) ? [] : [at])),
      }),
      trust: async (_session, pieces) => {
        for (const piece of pieces) trusted.add(keyOf(piece));
        return { status: "trusted" };
      },
    },
    session,
    sessionId: () => "",
    review: () => undefined,
    notify: () => undefined,
  });
}

/** What the code fields read besides the session (#1223): the addresses Settings allow are the owner's. */
export const CODE_FOR_TEST = { allowListConfirmed: createStore<boolean>()(() => true) };

/** What Site Check's *Page size on a phone* works with (#2286): never checked, unless `given`. */
export const pageSizesForTest = (given: Partial<PageSizesOptions> = {}): PageSizesOptions => ({
  measured: createStore<MeasuredSite | undefined>()(() => undefined),
  run: async () => undefined,
  commands: createCommandRegistry(),
  publishing: createStore<boolean>()(() => false),
  untrustedPieces: async () => [],
  onTrusted: () => () => undefined,
  ...given,
});
