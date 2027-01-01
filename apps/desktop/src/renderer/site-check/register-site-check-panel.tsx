import { useEditorLevel } from "@webforge/editor-ui";
import type { ReadonlyStore } from "@webforge/history";
import { t } from "@webforge/i18n";
import { elementAt, type SiteDoc } from "@webforge/model";
import {
  type CheckReport,
  checkBuiltPages,
  type FindingPlace,
  ignoreKey,
  type RuleResult,
  type SearchGuide,
} from "@webforge/site-check";
import { ListChecksIcon } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { EditorSession } from "../editor/editor-session.js";
import type { OwnDrawings } from "../editor/own-drawings.js";
import type { SettingsRegistry } from "../editor/settings-registry.js";
import { siteSelectors } from "../editor/site-css.js";
import type { ItemRequests, PageSettingsOpener } from "../editor/window-services.js";
import type { CommandRegistry } from "../shell/commands.js";
import type { PanelRegistry } from "../shell/panels.js";
import { confirmFor, fixFor, jumpTo } from "./actions.js";
import { type SiteCheckAssistant, useAssistantWrites } from "./assistant-writes.js";
import type { BundleActions } from "./bundle.js";
import { toFixCount } from "./counts.js";
import { describeDetail, describePlace } from "./describe.js";
import { notMeasuredLines } from "./page-size-lines.js";
import { createPageSizes, type PageSizesOptions } from "./page-sizes-store.js";
import { type PageSizesShown, SiteCheckPanel } from "./SiteCheckPanel.js";
import { registerSiteCheckCommand } from "./site-check-command.js";
import { createSiteCheck } from "./site-check-store.js";

/** Site Check's panel id: the export shows it when something must be fixed first (X5). */
export const SITE_CHECK_PANEL_ID = "siteCheck";

/** What the panel works on, and where it remembers what is ignored. */
type SiteCheckPanelOptions = {
  readonly session: EditorSession;
  /** What's known of the drawings of the site's own components, which says what's left out (C5). */
  readonly drawings: Pick<OwnDrawings, "catalogue" | "count">;
  readonly settings: SettingsRegistry;
  /** Where the stylesheet's and Publish's commands are, for their fixes. */
  readonly commands: Pick<CommandRegistry, "run">;
  /** Page Settings on a tab, for a page without a description or a link to a draft (#1443). */
  readonly pageSettings: PageSettingsOpener;
  /** Asks the Edit panel for the list's item a finding is in (#2942). */
  readonly itemToShow: Pick<ItemRequests, "setState">;
  /**
   * Where Site Check's own command goes, for the title bar's button with what it found (#1009).
   * Left out, it has none.
   */
  readonly titleBar?: Pick<CommandRegistry, "register" | "update">;
  /** Opens a guide's page on another website in the browser (3.17). */
  readonly openGuide: (guide: SearchGuide) => void;
  /** What the person ignored for the open site, as main loaded it, then kept at what's ignored now. */
  readonly ignored: StoreApi<ReadonlySet<string>>;
  /** Remembers what is ignored with the open site; answers whether the change stands. */
  readonly saveIgnored: (ignored: readonly string[]) => Promise<boolean>;
  /** Says a change wasn't remembered, once the list is put back as it was (#2077). */
  readonly onIgnoredPutBack?: () => void;
  /** Download and bundle (3.9): its *Fix* for a file from another website. */
  readonly bundle?: BundleActions;
  /** Whether the owner has confirmed the addresses Settings allow (#649). */
  readonly allowListConfirmed?: ReadonlyStore<boolean>;
  /** The year the site was last published in, if it has been (F-CM-8). */
  readonly publishedYear?: ReadonlyStore<number | undefined>;
  /** Whether the site has a Netlify destination, where its Netlify Forms send (4.2). */
  readonly onNetlify?: ReadonlyStore<boolean>;
  /** Called while the panel is on screen with a *Must fix* in it: its first-time tip (OB-4). */
  readonly onMustFixSeen?: () => void;
  /** The assistant, for *Write One…* where a description or alt text is missing (#873). */
  readonly assistant?: SiteCheckAssistant;
  /**
   * Kept at how many things the latest check lists to fix, as the title bar counts them: for the
   * export's and Publish's reports (#1171). Left out, nothing is.
   */
  readonly toFix?: StoreApi<number>;
  /** What *Page size on a phone* works with (#2286). */
  readonly pageSizes: PageSizesOptions;
};

/** Whether `place`, a page-size finding's, is still in `site`. */
const isThere = (place: FindingPlace, site: SiteDoc) =>
  (place.kind !== "page" || site.pages[place.pageId] !== undefined) &&
  (place.kind !== "element" || elementAt(site, place.on, place.nodeId) !== undefined);

/** Runs `seen` once `panel` is on screen, now or as its drawer opens; returns what stops waiting. */
function onceShown(panel: HTMLElement, seen: () => void): (() => void) | undefined {
  const check = () => {
    if (panel.offsetHeight > 0) seen();
  };
  check();
  if (typeof ResizeObserver !== "function") return undefined;
  const observer = new ResizeObserver(check);
  observer.observe(panel);
  return () => observer.disconnect();
}

/** A rule asked for by its id, and the report there was then: the next may be the first with it. */
type RuleToShow = { readonly rule: string; readonly asked: CheckReport };

/**
 * Puts Site Check in the bottom drawer (F-CHK-1, UI1), in Simple and Advanced mode (T2). It checks
 * the site in the background as it changes; a finding jumps to where it is, and some have a *Fix*.
 * A request to show it can name a rule by its id, which it scrolls to: what a count elsewhere counted
 * (#2937). Returns a function that removes the panel, and the command if any, and stops checking.
 */
export function registerSiteCheckPanel(
  panels: PanelRegistry,
  {
    session,
    drawings,
    settings,
    commands,
    pageSettings,
    itemToShow,
    titleBar,
    openGuide,
    ignored,
    saveIgnored,
    onIgnoredPutBack,
    bundle,
    allowListConfirmed,
    publishedYear,
    onNetlify,
    onMustFixSeen,
    assistant,
    toFix,
    pageSizes: pageSizesOptions,
  }: SiteCheckPanelOptions,
): () => void {
  const siteCheck = createSiteCheck(session.history.document, {
    catalogue: drawings.catalogue,
    drawings: drawings.count,
    ignored: [...ignored.getState()],
    saveIgnored,
    ...(onIgnoredPutBack === undefined ? {} : { onPutBack: onIgnoredPutBack }),
    ...(allowListConfirmed === undefined ? {} : { allowListConfirmed }),
    ...(publishedYear === undefined ? {} : { publishedYear }),
    ...(onNetlify === undefined ? {} : { onNetlify }),
    usedSelectors: (site) => siteSelectors(site, session),
  });
  toFix?.setState(toFixCount(siteCheck.state.getState().report), true);
  const stopToFix = siteCheck.state.subscribe(({ report, ignored: latest }, before) => {
    if (latest !== before.ignored) ignored.setState(latest, true);
    if (report !== before.report) toFix?.setState(toFixCount(report), true);
  });
  const pageSizes = createPageSizes(
    session.history.document,
    () => session.library,
    pageSizesOptions,
  );
  // Here, not in the panel, whose drawer may be closed when a rule is asked for.
  const toShow = createStore<{ readonly wanted?: RuleToShow | undefined }>(() => ({}));
  const stopShow = panels.onShow((id, rule) => {
    if (id !== SITE_CHECK_PANEL_ID) return;
    const asked = siteCheck.state.getState().report;
    toShow.setState({ wanted: rule === undefined ? undefined : { rule, asked } });
  });
  const actions = {
    session,
    panels,
    settings,
    commands,
    pageSettings,
    itemToShow,
    openGuide,
    ...(bundle === undefined ? {} : { bundle }),
  };

  /**
   * What the panel shows of page sizes, and how many of their findings are ignored: nothing of a
   * page that has gone since, which comes back with an Undo.
   */
  function usePageSizes(): { readonly shown: PageSizesShown; readonly ignored: number } {
    const { measured, now, changed, code, off } = useStore(pageSizes.state);
    const ignored = useStore(siteCheck.state, (each) => each.ignored);
    const found = useMemo(
      () =>
        measured === undefined
          ? undefined
          : checkBuiltPages({
              site: measured.site,
              catalogue: drawings.catalogue(),
              weights: measured.sizes,
            }).results,
      [measured],
    );
    const results = found?.map((result): RuleResult => {
      const there = result.findings.filter(({ place }) => isThere(place, now));
      const findings = there.filter(({ key }) => !ignored.has(ignoreKey(result.rule, key)));
      return { ...result, findings, ignored: there.length - findings.length };
    });
    return {
      shown: {
        results,
        changed,
        notMeasured: measured === undefined ? [] : notMeasuredLines(measured.sizes, code),
        off,
        onCheck: pageSizes.check,
      },
      ignored: results?.reduce((count, result) => count + result.ignored, 0) ?? 0,
    };
  }

  function SiteCheck() {
    const report = useStore(siteCheck.state, (state) => state.report);
    const sizes = usePageSizes();
    const writes = useAssistantWrites(session, assistant);
    // The site the report was found in, never the document read here: a read from `session`
    // would be the first render's site, which elements added since aren't in (#1170).
    const site = useStore(siteCheck.state, (state) => state.site);
    // A ratio in Advanced mode only (UI rules §8.3, #1738).
    const advanced = useEditorLevel() === "advanced";
    const mustFix = report.results.some(
      (result) => result.level === "must" && result.findings.length > 0,
    );
    // Seen once the panel is on screen with a *Must fix* in it: the drawer may be closed.
    const shown = useRef<HTMLDivElement>(null);
    useEffect(() => {
      // The wrapper draws no box of its own (`contents`): the panel inside it is measured.
      const panel = shown.current?.firstElementChild;
      if (!mustFix || !(panel instanceof HTMLElement) || onMustFixSeen === undefined) return;
      return onceShown(panel, onMustFixSeen);
    }, [mustFix]);
    const wanted = useStore(toShow, (state) => state.wanted);
    useEffect(() => {
      const panel = shown.current?.firstElementChild;
      if (wanted === undefined || !(panel instanceof HTMLElement)) return;
      const done = () => toShow.setState({ wanted: undefined });
      const row = panel.querySelector(`[data-rule="${CSS.escape(wanted.rule)}"]`);
      if (row === null) {
        if (report !== wanted.asked) done();
        return;
      }
      return onceShown(panel, () => {
        row.scrollIntoView({ block: "start" });
        done();
      });
    }, [wanted, report]);
    return (
      <div ref={shown} className="contents">
        <SiteCheckPanel
          report={report}
          pageSizes={sizes.shown}
          // One-time tips marked *Done* aren't brought back, so they aren't counted.
          ignored={report.results.reduce(
            (count, result) => count + (result.oneTime === true ? 0 : result.ignored),
            sizes.ignored,
          )}
          describe={(finding) => ({
            place: describePlace(finding, site, session.library),
            detail: describeDetail(finding, site, session.library, advanced),
          })}
          fixFor={(rule, finding) => fixFor(rule, finding, actions)}
          confirmFor={(rule, finding) => confirmFor(rule, finding, actions)}
          writeFor={writes.writeFor}
          onJump={(finding) => jumpTo(finding.place, actions)}
          onIgnore={(rule, finding) => siteCheck.ignore(rule, finding.key)}
          onRestore={() => siteCheck.restoreIgnored()}
        />
        {writes.dialog}
      </div>
    );
  }

  const remove = panels.register({
    id: SITE_CHECK_PANEL_ID,
    slot: "drawer",
    title: t("siteCheck.title"),
    icon: ListChecksIcon,
    component: SiteCheck,
  });
  const removeCommand =
    titleBar === undefined
      ? undefined
      : registerSiteCheckCommand(titleBar, {
          panels,
          panelId: SITE_CHECK_PANEL_ID,
          state: siteCheck.state,
        });
  return () => {
    stopToFix();
    stopShow();
    removeCommand?.();
    remove();
    siteCheck.dispose();
    pageSizes.dispose();
  };
}
