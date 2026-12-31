// What main and the hidden view that draws a site's own components (6.23, ADR 0028) say to each
// other, over a scheme of the view's own. The view's page asks main for each job and posts its
// answer: main never runs anything in it. Types and figures only, so the page loads no more.

/** The scheme the view's page, its script and each component's code come from: only its session has it. */
export const COMPONENT_VIEW_SCHEME = "webforge-component";

/** The path of each thing the view asks for. */
export const VIEW_PATHS = {
  page: "/",
  script: "/view.js",
  /** The next job: held until there is one. */
  next: "/next",
  /** A component's code: this, then its {@link ViewJob.module} and `.js`. */
  module: "/c/",
  /** Where a job's answer is posted: this, then its id. */
  result: "/result/",
} as const;

/** The function a component's code is given to, on the page's `window`. */
export const VIEW_LOADER = "__webforgeComponent";

/** The longest answer a view can give, in bytes: the page doesn't send, nor main read, a longer one. */
export const VIEW_ANSWER_MAX = 2_000_000;

/** The longest text of an error a view gives, in characters. */
export const VIEW_ERROR_MAX = 500;

/** The most lines that ask for the date or the time one try gives. */
export const VIEW_CLOCK_MAX = 1_000;

/** What a job is to do; see {@link ViewJob}. */
type ViewTask =
  /** Only what the component says of itself is read, for its check (C8, #2166). */
  | { readonly kind: "read" }
  /**
   * It's drawn: `draw` for the site, `try` for its check, which has only values Webforge made up, so
   * the page may say what went wrong, and watches for names that aren't there.
   */
  | {
      readonly kind: "draw" | "try";
      /** Its fields' values, each checked. */
      readonly values: Readonly<Record<string, unknown>>;
    };

/** One job, as the view's page gets it: nothing of the site, the page or the element it's for. */
export type ViewJob = ViewTask & {
  /** A random id, for this draw only. */
  readonly id: string;
  /** The SHA-256 of the component's source, which its code is loaded by. */
  readonly module: string;
};

/**
 * Why a component wasn't drawn, as its view can tell: it threw while drawing, its code couldn't be
 * loaded or run, it isn't one (`defineCustomComponent` didn't make it), or what it drew is over
 * {@link VIEW_ANSWER_MAX}.
 */
export const VIEW_FAILURES = ["threw", "load", "not-a-component", "too-large"] as const;

/** One of {@link VIEW_FAILURES}. */
type ViewFailure = (typeof VIEW_FAILURES)[number];

/** What the page posts for a draw: the HTML and what the component says of itself, or why there's none. */
export type DrawAnswer =
  | { readonly status: "drawn"; readonly html: string; readonly descriptor: unknown }
  | { readonly status: "failed"; readonly reason: ViewFailure };

/**
 * Why there's nothing of what a component says of itself: as {@link VIEW_FAILURES} has it, but
 * `threw` as its code ran; or what it says has no JSON.
 */
export const READ_FAILURES = [...VIEW_FAILURES, "not-json"] as const;

/**
 * What the page posts for a read of what a component says of itself. An error it threw is given, with
 * its line where that's known: no draw's is, as it may hold the site's content, and a read has none.
 */
export type ReadAnswer =
  | { readonly status: "read"; readonly descriptor: unknown }
  | {
      readonly status: "unread";
      readonly reason: (typeof READ_FAILURES)[number];
      readonly details?: string | undefined;
      readonly line?: number | undefined;
    };

/** The most names that aren't there one try gives. */
export const VIEW_MISSING_MAX = 20;

/** The longest each part of one is, in characters. */
export const VIEW_NAME_MAX = 200;

/**
 * The lines that asked for the present date or time, as the component's file loaded or in any draw so
 * far (#3137): none when no line is known, and left out when nothing asked.
 */
type AskedForNow = readonly number[] | undefined;

/**
 * What the page posts for a try: the HTML and each name the code uses that isn't there, or why
 * there's none, with the error it threw as {@link ReadAnswer} has one.
 */
export type TryAnswer =
  | {
      readonly status: "tried";
      readonly html: string;
      readonly missing: readonly {
        readonly what: "field" | "option" | "needed";
        readonly name: string;
        /** The list whose item's field it is, or the helper. */
        readonly of?: string | undefined;
      }[];
      readonly clock?: AskedForNow;
    }
  | {
      readonly status: "untried";
      readonly reason: ViewFailure;
      readonly details?: string | undefined;
      readonly line?: number | undefined;
      readonly clock?: AskedForNow;
    };

/** What the page posts for a job. */
export type ViewAnswer = DrawAnswer | ReadAnswer | TryAnswer;
