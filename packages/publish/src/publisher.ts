import { WebforgeError } from "@webforge/errors";
import type { PublishErrorCode } from "./codes.js";

export { PUBLISH_ERROR_CODES, type PublishErrorCode } from "./codes.js";

/** The files to publish: a build's output, by relative path (`index.html`, `assets/css/…`). */
export type BuildOutput = {
  readonly files: ReadonlyMap<string, Uint8Array>;
  /**
   * The rules an Apache host needs for a real 301 at each old address (5.15, CC-7), which a
   * file-transfer destination that asks writes into the host's `.htaccess`. None without any.
   */
  readonly htaccess?: string | undefined;
};

/** A publish that did not complete. Messages never contain credentials or site content. */
export class PublishError extends WebforgeError<PublishErrorCode> {
  override readonly name = "PublishError";
  /**
   * The host couldn't say what became of it, so what was being published may be live all the same:
   * cancelled, and not known whether in time (#3144), or failed once the host may have had all of
   * it (Netlify, #3178).
   */
  readonly unsure: boolean;
  /**
   * It stopped, cancelled or not, once the host's own files had begun to change (FTP, SFTP): the
   * live site may have some of the changes (#3177).
   */
  readonly partWay: boolean;
  /** With `rules-unfinished`: the whole copy has the name versions up to 0.7.0 gave it (#3249). */
  readonly oldCopy: boolean;

  constructor(
    code: PublishErrorCode,
    message: string,
    {
      unsure = false,
      partWay = false,
      oldCopy = false,
      ...options
    }: ErrorOptions & {
      readonly unsure?: boolean;
      readonly partWay?: boolean;
      readonly oldCopy?: boolean;
    } = {},
  ) {
    super(code, message, options);
    this.unsure = unsure;
    this.partWay = partWay;
    this.oldCopy = oldCopy;
  }
}

/** Throws a `cancelled` {@link PublishError} if `signal` has been aborted. */
export function throwIfCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) {
    throw new PublishError("cancelled", "Publishing was cancelled");
  }
}

/** The result of "Test connection". */
export type TestResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: PublishErrorCode };

/** Progress of a publish, for the progress bar and the publish history. */
export type PublishEvent =
  /** Comparing the build with what is already published. */
  | { readonly type: "preparing" }
  /** Uploading file `done + 1` of `total`. */
  | {
      readonly type: "uploading";
      readonly path: string;
      readonly done: number;
      readonly total: number;
    }
  /**
   * The site's own files on the host are about to change, for the first time in this publish (FTP,
   * SFTP, #3233): a file sent, one removed or its `.htaccess` written. It comes before the change.
   */
  | { readonly type: "changing" }
  /**
   * From here the host may make `version`, its own name for what's published, live by itself,
   * whatever becomes of this publish (Netlify, #3178). It comes before the host could.
   */
  | { readonly type: "mayGoLive"; readonly version: string }
  /** Everything is sent, and the host is making it live (Netlify): a cancel may be too late. */
  | { readonly type: "finishing" }
  /** The new version of the site is live at `url`. */
  | {
      readonly type: "published";
      readonly url: string;
      /** Files sent; the others were already at the destination. */
      readonly uploaded: number;
      readonly unchanged: number;
      /** Files the site no longer has that are off the host: removed now, or gone already. */
      readonly removed: number;
      /**
       * Files the site no longer has that the host refused to remove (FTP, SFTP, #3197), by path:
       * visitors may still reach them. None without any. The next publish tries again.
       */
      readonly refused?: readonly string[];
      /**
       * The host's `.htaccess` was put back from the copy a stopped publish had left beside it (FTP,
       * SFTP, #3249), by this publish or by one since that nobody heard the end of.
       */
      readonly rulesPutBack?: true;
      /**
       * Nothing on the website changed (FTP, SFTP): no file sent, none removed. Left out when
       * something did, or the host can't say (Netlify).
       */
      readonly nothingChanged?: true;
      /** The destination's own name for this version, where it has one: a Netlify deploy's id. */
      readonly version?: string;
      /** An earlier version made live again by the host itself, nothing sent (Netlify, #70). */
      readonly restored?: true;
    };

/** The event a publish ends with. */
export type PublishedEvent = Extract<PublishEvent, { readonly type: "published" }>;

/** What checking the live site found once a publish is done (08, step 5). */
export type Verification =
  /** The address serves the site just published. */
  | { readonly status: "live" }
  /**
   * The address answers, but with another site or an earlier version of this one: a cache still
   * holding it, another deploy published since, or an address that isn't this destination's.
   */
  | { readonly status: "different" }
  /**
   * The address or the host's API didn't answer in time, or answered with an error
   * (`httpStatus`, when it answered).
   */
  | { readonly status: "unreachable"; readonly httpStatus?: number }
  /** Not checked: no `https:` address, no home page in the build, or cancelled. */
  | { readonly status: "unchecked" };

/**
 * Publishes builds to one kind of destination (architecture §6). `D` holds the destination's
 * settings (stored in the `.wforge` file); credentials are given to the publisher when it is
 * created, never through `D`.
 */
export interface Publisher<D> {
  /**
   * Checks that the destination can be reached with the current credentials. Nothing is
   * published, so the site publishing isn't needed (4.3).
   */
  test(dest: Omit<D, "site" | "replaceOtherSite">, signal?: AbortSignal): Promise<TestResult>;
  /**
   * Uploads what changed, assets first and `index.html` last (08), then removes files the site
   * no longer has; `published` names those a host refuses to remove (#3197). Throws {@link PublishError}; cancelling leaves the previous site usable.
   * On Netlify, a cancel that comes too late still ends in `published`, and one Netlify can't
   * answer for is `cancelled` and `unsure` (#3144), as is a failure once Netlify may have every file
   * (#3178). On FTP and SFTP it stops at once until the last
   * file has landed, `partWay` once the first has started, as the files already sent stay; after
   * that it's too late, and the publish finishes (#3177).
   * `movedOn` is called as a file's bytes go, as each old file is removed and, on FTP and SFTP, at
   * each answer of the host, however often that is: one large file sent slowly hasn't stopped
   * (#2850).
   */
  publish(
    build: BuildOutput,
    dest: D,
    signal: AbortSignal,
    movedOn?: () => void,
  ): AsyncIterable<PublishEvent>;
  /**
   * Checks that `published` is the version the destination serves, where the host can say so
   * itself (Netlify, through its API). Without it, the live address is asked for the home page
   * (`verifyPublished`). Never throws.
   */
  verify?(published: PublishedEvent, dest: D, signal: AbortSignal): Promise<Verification>;
  /**
   * Makes `version`, the destination's own name for an earlier publish (a Netlify deploy's id),
   * live again without sending anything, where the host keeps its versions (Netlify, #70): what
   * went live, `restored`, or `undefined` when the host no longer has it, to be built and
   * published again instead. Throws {@link PublishError}, `unsure` when the host may have done it all
   * the same. `mayGoLive` is called just before it's asked to (#3178).
   */
  restore?(
    version: string,
    dest: D,
    signal: AbortSignal,
    mayGoLive?: () => void,
  ): Promise<PublishedEvent | undefined>;
}
