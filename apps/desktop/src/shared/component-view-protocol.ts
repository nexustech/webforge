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

/** One draw, as the view's page gets it: nothing of the site, the page or the element it's for. */
export type ViewJob = {
  /** A random id, for this draw only. */
  readonly id: string;
  /** The SHA-256 of the component's source, which its code is loaded by. */
  readonly module: string;
  /** Its fields' values, each checked. */
  readonly values: Readonly<Record<string, unknown>>;
};

/**
 * Why a component wasn't drawn, as its view can tell: it threw while drawing, its code couldn't be
 * loaded or run, it isn't one (`defineCustomComponent` didn't make it), or what it drew is over
 * {@link VIEW_ANSWER_MAX}.
 */
export const VIEW_FAILURES = ["threw", "load", "not-a-component", "too-large"] as const;

/** One of {@link VIEW_FAILURES}. */
type ViewFailure = (typeof VIEW_FAILURES)[number];

/** What the page posts for a job: the HTML and what the component says of itself, or why there's none. */
export type ViewAnswer =
  | { readonly status: "drawn"; readonly html: string; readonly descriptor: unknown }
  | { readonly status: "failed"; readonly reason: ViewFailure };
