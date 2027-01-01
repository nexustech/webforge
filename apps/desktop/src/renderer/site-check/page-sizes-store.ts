import type { ReadonlyStore } from "@webforge/history";
import type { DisabledReasonText } from "@webforge/i18n";
import { reason } from "@webforge/i18n";
import { type SiteCodePiece, type SiteDoc, sameJson } from "@webforge/model";
import { type ComponentLibrary, siteContentFor } from "@webforge/site-components";
import { createStore } from "zustand/vanilla";
import type { MeasuredSite } from "../editor/window-services.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import type { CommandRegistry } from "../shell/commands.js";
import { siteCodeIn } from "./page-size-lines.js";
import { RECHECK_DELAY_MS, whenIdle } from "./site-check-store.js";

/** What only the editor shows of an element: no build has them. */
const EDITOR_ONLY: ReadonlySet<string> = new Set(["layerName", "editorHidden"]);

/**
 * What `site`'s pages are built from, to compare: without the day each was last changed, which any
 * edit sets, a layer's name too, and no size depends on.
 */
function builtFrom(site: SiteDoc, library: ComponentLibrary) {
  const { snapshot, ...rest } = siteContentFor(site, library);
  const pages = snapshot.pages.map(({ updated: _updated, ...page }) => page);
  return { ...rest, snapshot: { ...snapshot, pages } };
}

/** What Site Check's *Page size on a phone* shows (#2286). */
export type PageSizesState = {
  /** The latest sizes, and the site they're of; `undefined` until a build gives some. */
  readonly measured: MeasuredSite | undefined;
  /** The open site, as it last was when it paused: a finding whose place has gone isn't shown. */
  readonly now: SiteDoc;
  /** Whether a build now could give other sizes than `measured`. */
  readonly changed: boolean;
  /** How many pieces of the site's own code the build left blank, as they aren't trusted here. */
  readonly code: number;
  /** Why *Check Page Sizes* is off, if it is. */
  readonly off: DisabledReasonText | undefined;
};

/** The page sizes Site Check shows, for one window. */
export type PageSizesCheck = {
  readonly state: ReadonlyStore<PageSizesState>;
  /** *Check Page Sizes*: nothing while it's off. Its outcome, if any, comes in `measured`. */
  check(): void;
  dispose(): void;
};

/** What {@link createPageSizes} works with. */
export type PageSizesOptions = {
  /** The latest sizes, whichever build gave them. */
  readonly measured: ReadonlyStore<MeasuredSite | undefined>;
  /** Builds the site and weighs its pages, its progress shown, and keeps what it finds. */
  readonly run: () => Promise<void>;
  readonly commands: Pick<CommandRegistry, "get" | "subscribe">;
  /** The site's code that isn't trusted here; nothing when it isn't known. */
  readonly untrustedPieces: (site: SiteDoc) => Promise<readonly SiteCodePiece[] | undefined>;
  /** Calls its listener each time more of the site's code is trusted. */
  readonly onTrusted: (listener: () => void) => () => void;
};

/**
 * Keeps what Site Check shows of page sizes (#2286). It never builds anything by itself: as
 * `document` changes it only says whether the latest sizes are still of the site as it is, by
 * comparing what the two would be built from, once the person has paused and the window is idle.
 */
export function createPageSizes(
  document: ReadonlyStore<SiteDoc>,
  library: () => ComponentLibrary,
  { measured, run, commands, untrustedPieces, onTrusted }: PageSizesOptions,
): PageSizesCheck {
  let checking = false;
  const offNow = () => {
    if (checking) return reason("siteCheck.pageSize.checking");
    return commands.get(COMMAND_IDS.exportSite)?.enabled === false
      ? reason("siteCheck.pageSize.exporting")
      : undefined;
  };
  const state = createStore<PageSizesState>()(() => ({
    measured: measured.getState(),
    now: document.getState(),
    changed: false,
    code: 0,
    off: offNow(),
  }));
  const setOff = () => {
    const off = offNow();
    if (off !== state.getState().off) state.setState({ off });
  };

  let disposed = false;
  /** What the sizes' site was built from, worked out once it's compared. */
  let content: { readonly of: SiteDoc; readonly is: ReturnType<typeof builtFrom> } | undefined;
  /** Its components then. */
  let libraryThen = library();
  /** More of its code is trusted than when it was built. */
  let codeKept = false;
  const compare = () => {
    const latest = measured.getState();
    if (disposed || latest === undefined) return;
    const now = document.getState();
    const isSame = () => {
      if (now === latest.site) return true;
      if (content?.of !== latest.site) {
        content = { of: latest.site, is: builtFrom(latest.site, libraryThen) };
      }
      return sameJson(builtFrom(now, library()), content.is, EDITOR_ONLY);
    };
    state.setState({ now, changed: codeKept || !isSame() });
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => {
    clearTimeout(timer);
    if (measured.getState() !== undefined) {
      timer = setTimeout(() => whenIdle(compare), RECHECK_DELAY_MS);
    }
  };

  const askCode = async () => {
    const latest = measured.getState();
    if (latest === undefined) return;
    const pieces = await untrustedPieces(latest.site);
    if (!disposed && pieces !== undefined && measured.getState() === latest) return pieces;
    return undefined;
  };
  /** How many pieces of any code the sizes' build left out; `undefined` until main has said. */
  let untrusted: number | undefined;
  const taken = async () => {
    codeKept = false;
    untrusted = undefined;
    libraryThen = library();
    const latest = measured.getState();
    state.setState({ measured: latest, now: document.getState(), changed: false, code: 0 });
    // The site may have been edited while it was built.
    later();
    const pieces = await askCode();
    if (pieces === undefined) return;
    untrusted = pieces.length;
    state.setState({ code: siteCodeIn(pieces) });
  };
  const trusted = async () => {
    if (untrusted === undefined) return;
    const pieces = await askCode();
    if (pieces === undefined || untrusted === undefined || pieces.length >= untrusted) return;
    codeKept = true;
    state.setState({ changed: true });
  };

  const stops = [
    document.subscribe(later),
    measured.subscribe(() => void taken()),
    commands.subscribe(setOff),
    onTrusted(() => void trusted()),
  ];
  return {
    state,
    check() {
      if (offNow() !== undefined) return;
      checking = true;
      setOff();
      void run().finally(() => {
        checking = false;
        setOff();
      });
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      for (const stop of stops) stop();
    },
  };
}
