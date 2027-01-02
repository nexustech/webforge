import type { ReadonlyStore } from "@webforge/history";
import { SITE_CHECK_IGNORED_MAX, type SiteDoc } from "@webforge/model";
import {
  type CheckInput,
  type CheckReport,
  type CheckRule,
  type Finding,
  ignoreKey,
  reportOf,
  ruleSteps,
  runRule,
  SITE_CHECK_RULES,
  type UsedSelectors,
} from "@webforge/site-check";
import type { Catalogue } from "@webforge/site-components/catalogue-data";
import { TEMPLATE_IMAGE_HASHES } from "@webforge/templates";
import { createStore } from "zustand/vanilla";
import { localDay } from "../../shared/local-day.js";
import { createGenerations } from "../editor/generations.js";

/** How long the site has to stay unchanged before it's checked again: typing doesn't recheck it. */
export const RECHECK_DELAY_MS = 400;

/**
 * Time left in an idle period below which a recheck yields until the next one rather than start
 * another rule, or another piece of one (#3072). Each takes a few milliseconds at most on a large site
 * (ADR 0016).
 */
const IDLE_MARGIN_MS = 4;

/**
 * The longest a recheck waits for an idle period. A window that has none for that long runs what's
 * left a turn after another, so it shows the report in about a second, not a rule a second: 35 rules,
 * 35 s, which left a fixed problem showing in a busy window (#1207).
 */
const IDLE_TIMEOUT_MS = 1000;

/** How long each of those turns is: under a frame, so the window still answers between them (#3072). */
const BUSY_TURN_MS = 12;

/**
 * The least of an idle period a recheck uses, however little is left: with something always moving on a
 * fast screen every one is short, and a large site has thousands of pieces.
 */
const IDLE_TURN_MS = 2;

/** Calls `work` once the renderer is idle; on the next turn where it has no idle callbacks. */
export function whenIdle(work: (deadline?: IdleDeadline) => void): void {
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(work, { timeout: IDLE_TIMEOUT_MS });
  } else {
    setTimeout(work, 0);
  }
}

/** What Site Check shows: the latest check, and what the person ignored. */
type SiteCheckState = {
  readonly report: CheckReport;
  /**
   * The site the report's findings were found in, which names their places: elements added since,
   * or removed, are in this one as the findings have them (#1170).
   */
  readonly site: SiteDoc;
  /** {@link ignoreKey}s of the findings the person ignored. */
  readonly ignored: ReadonlySet<string>;
};

/** Site Check for one window (F-CHK-1): checks the open site as it changes. */
export type SiteCheck = {
  readonly state: ReadonlyStore<SiteCheckState>;
  /** Ignores one finding of `rule`, for this site; remembered with it. */
  ignore(rule: string, key: string): void;
  /** Brings back everything ignored, but not the one-time tips marked *Done* (3.17). */
  restoreIgnored(): void;
  /** Stops checking. */
  dispose(): void;
};

/** What Site Check reads and where it remembers what is ignored. */
type SiteCheckOptions = {
  /** The site's components as data, its own included (#2158): the session's list's, when asked. */
  readonly catalogue: () => Catalogue;
  /** Changes each time `catalogue` may say more of the same site: a component of its own drawn. */
  readonly drawings?: ReadonlyStore<number>;
  /** What the person ignored for the open site, as main loaded it. */
  readonly ignored: readonly string[];
  /**
   * Remembers what is ignored with the open site; answers whether the change stands: `false` when
   * it wasn't remembered, and the site would open without it. Called with one save at a time.
   */
  readonly saveIgnored: (ignored: readonly string[]) => Promise<boolean>;
  /**
   * Called when a change wasn't remembered and the list is put back as the site will open with it
   * (#2077): the person is told. Not called when a later change, which holds it, is saved instead.
   */
  readonly onPutBack?: () => void;
  /**
   * Whether the owner has confirmed the addresses Settings' Custom Code allows (#649): until then
   * they allow nothing. Left out, they never do.
   */
  readonly allowListConfirmed?: ReadonlyStore<boolean>;
  /**
   * The year the site was last published in (F-CM-8), `undefined` when it hasn't been. Left out,
   * Site Check doesn't know.
   */
  readonly publishedYear?: ReadonlyStore<number | undefined>;
  /**
   * Whether the site has a Netlify destination (4.2): its Netlify Forms can send, published there.
   * Left out, they can't.
   */
  readonly onNetlify?: ReadonlyStore<boolean>;
  /** This year; the clock's by default. */
  readonly thisYear?: () => number;
  /**
   * The classes and ids `site`'s pages have (6.8), asked for only while it has a stylesheet of its
   * own. Left out, its rules aren't checked for matching nothing.
   */
  readonly usedSelectors?: (site: SiteDoc) => UsedSelectors;
  /** Today, `YYYY-MM-DD`, in this computer's time zone; the clock's by default. */
  readonly today?: () => string;
};

/**
 * Checks `document`'s site for an export in the background (F-CHK-1): at once, then again once it
 * has stayed unchanged for {@link RECHECK_DELAY_MS}, so typing doesn't run every rule on every
 * keystroke. A recheck runs its rules in the renderer's idle time, as many as an idle period has
 * room for, and a long one in pieces (#3072), so none runs while the person types or a frame is due
 * (ADR 0016); a change while it runs starts it again. Ignoring a finding updates the report at once,
 * without running the rules.
 */
export function createSiteCheck(
  document: ReadonlyStore<SiteDoc>,
  {
    catalogue,
    drawings,
    ignored: initial,
    saveIgnored,
    onPutBack,
    allowListConfirmed,
    publishedYear,
    onNetlify,
    thisYear = () => new Date().getFullYear(),
    usedSelectors,
    today = () => localDay(),
  }: SiteCheckOptions,
): SiteCheck {
  /** The classes and ids of the site last asked about, which each rule's input shares. */
  let selectorsOf: { readonly site: SiteDoc; readonly used: UsedSelectors } | null = null;
  const selectors = (site: SiteDoc): UsedSelectors | undefined => {
    if (usedSelectors === undefined || site.code.css.trim() === "") return undefined;
    if (selectorsOf?.site !== site) selectorsOf = { site, used: usedSelectors(site) };
    return selectorsOf.used;
  };
  const inputOf = (site: SiteDoc): CheckInput => {
    const year = publishedYear?.getState();
    const used = selectors(site);
    return {
      site,
      catalogue: catalogue(),
      allowListConfirmed: allowListConfirmed?.getState() ?? false,
      templateImages: TEMPLATE_IMAGE_HASHES,
      today: today(),
      ...(year === undefined ? {} : { published: { year, thisYear: thisYear() } }),
      ...(onNetlify?.getState() === true ? { host: "netlify" as const } : {}),
      ...(used === undefined ? {} : { usedSelectors: used }),
    };
  };
  const runAll = (site: SiteDoc) =>
    new Map(SITE_CHECK_RULES.map((rule) => [rule, runRule(rule, inputOf(site))]));
  /** What each rule found in the latest check, before anything ignored is left out. */
  let checked = document.getState();
  let found: ReadonlyMap<CheckRule, readonly Finding[]> = runAll(checked);
  const report = (ignored: ReadonlySet<string>) =>
    reportOf((rule) => found.get(rule) ?? [], "export", ignored);
  const firstIgnored = new Set(initial);
  /** What *Done* marked: one-time tips' findings (3.17), which stay done. */
  const isDone = (key: string) =>
    SITE_CHECK_RULES.some(
      (rule) => rule.oneTime === true && key.startsWith(ignoreKey(rule.id, "")),
    );
  const state = createStore<SiteCheckState>()(() => ({
    report: report(firstIgnored),
    ignored: firstIgnored,
    site: checked,
  }));
  // What the site opens with: as main loaded it, then as each save that stands sent it (#2077).
  let remembered: ReadonlySet<string> = firstIgnored;
  const show = (ignored = state.getState().ignored) =>
    state.setState({ report: report(ignored), ignored, site: checked });

  // The rechecks' passes (#2499): one that a change or `dispose` has overtaken stops, so its
  // findings never reach `found` or the store. Only a setter's `live()` is used: a pass ends by
  // setting `found` and `checked` as well as the store, through `show`, so it never sets through
  // the setter itself.
  const passes = createGenerations(state);
  /** Every rule on `site`, given one input between them, a piece at a time. */
  function* everyRule(site: SiteDoc): Generator<void, ReadonlyMap<CheckRule, readonly Finding[]>> {
    const input = inputOf(site);
    const next = new Map<CheckRule, readonly Finding[]>();
    for (const rule of SITE_CHECK_RULES) {
      next.set(rule, yield* ruleSteps(rule, input));
      yield;
    }
    return next;
  }
  const recheck = () => {
    passes.end();
    const { live } = passes.setter();
    const site = document.getState();
    const pieces = everyRule(site);
    /** Runs at least one piece, then more while this turn has room, and goes on in another. */
    const step = (deadline?: IdleDeadline) => {
      if (!live()) return;
      // No idle period in IDLE_TIMEOUT_MS, or none to be had: a busy window still gets there.
      const idle = deadline?.didTimeout === false ? deadline : undefined;
      const end = performance.now() + (idle ? IDLE_TURN_MS : BUSY_TURN_MS);
      do {
        const piece = pieces.next();
        if (piece.done === true) {
          found = piece.value;
          checked = site;
          show();
          return;
        }
      } while (performance.now() < end || (idle && idle.timeRemaining() > IDLE_MARGIN_MS));
      if (idle) whenIdle(step);
      else setTimeout(step, 0);
    };
    whenIdle(step);
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => {
    passes.end();
    clearTimeout(timer);
    timer = setTimeout(recheck, RECHECK_DELAY_MS);
  };
  const stopDocument = document.subscribe(later);
  // Confirming the allowed addresses changes what they allow (#649).
  const stopConfirmed = allowListConfirmed?.subscribe(later);
  // A publish brings the year the site shows up to date (F-CM-8).
  const stopPublished = publishedYear?.subscribe(later);
  // A Netlify destination added or removed (4.2).
  const stopNetlify = onNetlify?.subscribe(later);
  // Whether one of the site's own components can be in the website is known once it's drawn (C5).
  const stopDrawings = drawings?.subscribe(later);
  const stop = () => {
    stopDocument();
    stopConfirmed?.();
    stopPublished?.();
    stopNetlify?.();
    stopDrawings?.();
  };
  // One save at a time (#2077), so no answer can overtake another: a change made while one is out
  // waits, the newest only, as it holds every change before it.
  let saving = false;
  let waiting: ReadonlySet<string> | null = null;
  let disposed = false;
  const save = (ignored: ReadonlySet<string>) => {
    saving = true;
    // The latest ignored, as many as a site remembers; one-time tips marked *Done* first, so they
    // never come back.
    const done = [...ignored].filter(isDone);
    const others = [...ignored].filter((key) => !isDone(key));
    const sent = [...done, ...others.slice(-(SITE_CHECK_IGNORED_MAX - done.length))];
    const answered = (stands: boolean) => {
      saving = false;
      if (disposed) return;
      if (stands) remembered = new Set(sent);
      const next = waiting;
      waiting = null;
      if (next !== null) {
        // Saved with the change that waited, which holds this one: its answer settles it.
        save(next);
      } else if (!stands) {
        // Not remembered: the list last remembered comes back, as the site will open with it.
        show(remembered);
        onPutBack?.();
      }
    };
    void saveIgnored(sent).then(answered, () => answered(false));
  };
  const changeIgnored = (ignored: ReadonlySet<string>) => {
    show(ignored);
    if (saving) waiting = ignored;
    else save(ignored);
  };

  return {
    state,
    ignore(rule, key) {
      const ignored = state.getState().ignored;
      const added = ignoreKey(rule, key);
      if (!ignored.has(added)) changeIgnored(new Set([...ignored, added]));
    },
    restoreIgnored() {
      const { ignored } = state.getState();
      const kept = [...ignored].filter(isDone);
      if (kept.length < ignored.size) changeIgnored(new Set(kept));
    },
    dispose() {
      disposed = true;
      passes.end();
      clearTimeout(timer);
      stop();
    },
  };
}
