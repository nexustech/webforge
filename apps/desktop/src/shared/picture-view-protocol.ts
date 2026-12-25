// What main and the hidden window that makes added pictures usable (#2861) say to each other, over
// a scheme of the window's own. Its page asks main for each picture and posts what it made: main
// never runs anything in it. Types and names only, so the page loads no more.

/** The scheme the window's page and each picture come from: only its session has it. */
export const PICTURE_VIEW_SCHEME = "webforge-picture";

/** The path of each thing the page asks for. */
export const PICTURE_PATHS = {
  page: "/",
  script: "/page.js",
  /** The next job: held until there is one. */
  next: "/next",
  /** The picture's bytes: this, then the job's id. */
  picture: "/picture/",
  /** Where the bytes made are posted: this, then the job's id. */
  made: "/made/",
  /** Where one of {@link PICTURE_FAILURES} is posted: this, then the job's id. */
  failed: "/failed/",
} as const;

/** One picture to make usable, as the page gets it: nothing of the site, nor its name. */
export type PictureJob = {
  /** A random id, for this picture only. */
  readonly id: string;
  readonly mimeType: "image/jpeg" | "image/png";
  /** The size to make it, the way up it's shown. */
  readonly width: number;
  readonly height: number;
  /** The EXIF orientation the page turns it by itself; 1 for none, or one Chromium turns. */
  readonly orientation: number;
  /** The most bytes main takes. */
  readonly maxBytes: number;
};

/**
 * Why the page made nothing: the picture can't be decoded, what it made is over
 * {@link PictureJob.maxBytes}, or it couldn't draw or save it.
 */
export const PICTURE_FAILURES = ["unreadable", "too-large", "not-converted"] as const;

/** One of {@link PICTURE_FAILURES}. */
export type PictureFailure = (typeof PICTURE_FAILURES)[number];
