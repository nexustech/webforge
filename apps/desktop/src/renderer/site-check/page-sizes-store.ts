import type { ReadonlyStore } from "@webforge/history";
import type { DisabledReasonText } from "@webforge/i18n";
import { reason } from "@webforge/i18n";
import {
  drawnSite,
  EDITOR_ONLY_PROPS,
  mapSiteElements,
  type NodeDoc,
  type SiteCodePiece,
  type SiteDoc,
  sameJson,
} from "@webforge/model";
import { type ComponentLibrary, siteContentFor } from "@webforge/site-components";
import { createStore } from "zustand/vanilla";
import { leftOutOf } from "../editor/code-left-out.js";
import type { MeasuredSite } from "../editor/window-services.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import type { CommandRegistry } from "../shell/commands.js";
import { RECHECK_DELAY_MS, whenIdle } from "./site-check-store.js";

/** `node` without what only the editor shows of it: a list item's field of such a name is kept. */
function asBuilt(node: NodeDoc): NodeDoc {
  const props = Object.entries(node.props);
  const built = props.filter(([name]) => !EDITOR_ONLY_PROPS.has(name));
  if (built.length === props.length) return node;
  return { ...node, props: Object.fromEntries(built) as NodeDoc["props"] };
}

/**
 * `site` without what no size depends on: what only the editor shows, and the day each page was
 * last changed, which any edit sets, a layer's name too.
 */
function sized(site: SiteDoc): SiteDoc {
  const mapped = mapSiteElements(site, asBuilt);
  const pages = Object.entries(mapped.pages).map(([id, { updated: _updated, ...page }]) => [
    id,
    page,
  ]);
  return { ...mapped, pages: Object.fromEntries(pages) as SiteDoc["pages"] };
}

/** What a build of a site reads, to compare: none of its drafts, say, nor an image no page has. */
type Built = {
  readonly site: SiteDoc;
  readonly library: ComponentLibrary;
  content?: ReturnType<typeof siteContentFor>;
};
const contentOf = (built: Built) => (built.content ??= siteContentFor(built.site, built.library));

/** What Site Check's *Page size on a phone* shows (#2286). */
type PageSizesState = {
  /** The latest sizes, and the site they're of; `undefined` until a build gives some. */
  readonly measured: MeasuredSite | undefined;
  /** The open site, as it last was when it paused: a finding whose place has gone isn't shown. */
  readonly now: SiteDoc;
  /** Whether a build now could give other sizes than `measured`. */
  readonly changed: boolean;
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
  /** Whether a publish is under way, which a check would wait for. */
  readonly publishing: ReadonlyStore<boolean>;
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
  { measured, run, commands, publishing, untrustedPieces, onTrusted }: PageSizesOptions,
): PageSizesCheck {
  let checking = false;
  const offNow = () => {
    if (checking) return reason("siteCheck.pageSize.checking");
    if (publishing.getState()) return reason("siteCheck.pageSize.publishing");
    return commands.get(COMMAND_IDS.exportSite)?.enabled === false
      ? reason("siteCheck.pageSize.exporting")
      : undefined;
  };
  const state = createStore<PageSizesState>()(() => ({
    measured: measured.getState(),
    now: document.getState(),
    changed: false,
    off: offNow(),
  }));
  const setOff = () => {
    const off = offNow();
    if (off !== state.getState().off) state.setState({ off });
  };

  let disposed = false;
  /** What the sizes' site was built from. */
  let then: Built | undefined;
  /** More of its code is trusted than when it was built. */
  let codeKept = false;
  const compare = () => {
    const latest = measured.getState();
    if (disposed || latest === undefined) return;
    const now = document.getState();
    const isSame = () => {
      if (now === latest.site || then === undefined) return true;
      const built: Built = { site: sized(now), library: library() };
      if (built.library === then.library && sameJson(built.site, then.site)) return true;
      // What a build reads takes a large site a tenth of a second and more to work out: once only,
      // not at each pause, as a site that's changed is the same again only once that's undone.
      if (state.getState().changed) return false;
      return sameJson(contentOf(built), contentOf(then));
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

  /** Whether code the sizes' build left out is kept now: a build would have more in it. */
  const askCode = async () => {
    const latest = measured.getState();
    if (latest === undefined || latest.codeLeftOut.length === 0) return;
    const pieces = await untrustedPieces(drawnSite(latest.site));
    if (disposed || measured.getState() !== latest) return;
    if (pieces === undefined || leftOutOf(pieces).length >= latest.codeLeftOut.length) return;
    codeKept = true;
    state.setState({ changed: true });
  };
  const taken = () => {
    codeKept = false;
    const latest = measured.getState();
    then = latest && { site: sized(latest.site), library: library() };
    state.setState({ measured: latest, now: document.getState(), changed: false });
    // The site may have been edited, or its code kept, while it was built.
    later();
    void askCode();
  };

  const stops = [
    document.subscribe(later),
    measured.subscribe(taken),
    commands.subscribe(setOff),
    publishing.subscribe(setOff),
    onTrusted(() => void askCode()),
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
