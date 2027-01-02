import { fileTransferError } from "./file-transfer-errors.js";
import { HTACCESS_FILE, withRedirectRules } from "./htaccess.js";
import {
  diffManifest,
  type Manifest,
  manifestOf,
  type PublishedFiles,
  type PublishedSite,
  readManifest,
} from "./manifest.js";
import {
  type BuildOutput,
  PublishError,
  type PublishErrorCode,
  type PublishEvent,
  throwIfCancelled,
} from "./publisher.js";
import { startTimeLimit, type TimeLimit } from "./time-limit.js";

/**
 * The hidden file on the host that lists what Webforge published there, with each file's digest
 * (08): later publishes, from this computer or another, upload only what changed and remove only
 * files Webforge put there.
 */
export const MANIFEST_FILE = ".webforge-publish.json";

/**
 * The site's folder on a host, as a file-transfer publisher (FTP, FTPS, SFTP) reaches it over one
 * connection. Paths are relative to the folder and `/`-separated.
 */
export interface RemoteFolder {
  /** The file at `path`, or `undefined` if there is none. */
  read(path: string): Promise<Uint8Array | undefined>;
  /**
   * Writes `data` to `path`, making the folders it needs. The bytes go to a hidden file beside it
   * first, which then replaces it, so a visitor never gets a half-written page. Where the host won't
   * have a file replaced so, the old one is removed first, but never `.htaccess`, which has rules of
   * the host's owner ({@link replaceRules}).
   */
  write(path: string, data: Uint8Array): Promise<void>;
  /** Removes the file at `path`, and says what became of it; throws when the connection is lost. */
  remove(path: string): Promise<Removal>;
  /** Whether `error`, from `read` or `write`, is the host's own refusal, its connection still there. */
  isRefusal(error: unknown): boolean;
}

/**
 * What became of a file to remove (#3197): the host removed it, it was gone already, or the host
 * refused and it's still there, or may be.
 */
type Removal = "removed" | "gone" | "refused";

/** The hidden file a {@link RemoteFolder} writes `path`'s bytes to before they replace it. */
export function uploadPathFor(path: string): string {
  const slash = path.lastIndexOf("/");
  return `${path.slice(0, slash + 1)}.${path.slice(slash + 1)}.webforge-upload`;
}

/** What {@link replaceRules} asks of a protocol. */
type RulesSteps = {
  /** Sends the new file to `path`, in place of what's there. */
  readonly send: (path: string) => Promise<void>;
  /** Has the file sent to `upload` replace `.htaccess`; `false` when the host refuses. */
  readonly rename: (upload: string) => Promise<boolean>;
  /** Removes the file at `path`. */
  readonly remove: (path: string) => Promise<unknown>;
};

/**
 * Replaces the host's `.htaccess`, never removing it to make room (#3197): a host may allow that and
 * then refuse the new one, and the owner's own rules, such as a password, would be gone. Where the
 * host won't rename over it, it's written in place, so a refusal leaves it whole. A connection lost
 * in the middle of that leaves part of it: nothing can be both.
 *
 * What was sent beside it goes, as far as the host allows: it holds the owner's rules too, and
 * Apache's usual rule that hides `.ht*` files doesn't cover a name that starts with two dots.
 */
export async function replaceRules({ send, rename, remove }: RulesSteps): Promise<void> {
  const upload = uploadPathFor(HTACCESS_FILE);
  let renamed = false;
  try {
    await send(upload);
    renamed = await rename(upload);
    if (!renamed) await send(HTACCESS_FILE);
  } finally {
    // A lost connection fails this too, and is told by the failure before it or the next request.
    if (!renamed) await remove(upload).catch(() => undefined);
  }
}

/** What the manifest at `path` says; `undefined` with no file there, `null` for a damaged one. */
async function manifestAt(
  folder: RemoteFolder,
  path: string,
): Promise<PublishedFiles | null | undefined> {
  const data = await folder.read(path);
  if (data === undefined) return undefined;
  try {
    return readManifest(JSON.parse(new TextDecoder().decode(data)));
  } catch {
    return null;
  }
}

/** `files` as a manifest lists them when they may or may not be on the host as they were sent. */
const unconfirmed = (paths: Iterable<string>): Record<string, string> =>
  Object.fromEntries(Array.from(paths, (path) => [path, UNCONFIRMED]));

/**
 * What the host's manifest says was published; a missing or damaged one counts as nothing. A host
 * whose rename won't replace a file has none for a moment, between the old one's removal and the
 * new one's rename: a publish stopped just then left the new one under its upload name (#3177). That
 * may also be left from an older stop, so only its site and which files it lists are believed.
 */
async function previousManifest(folder: RemoteFolder): Promise<PublishedFiles | null> {
  const manifest = await manifestAt(folder, MANIFEST_FILE);
  if (manifest !== undefined) return manifest;
  const left = await manifestAt(folder, uploadPathFor(MANIFEST_FILE));
  if (left === undefined || left === null) return null;
  return { ...left, files: unconfirmed(Object.keys(left.files)) };
}

/**
 * Who is publishing to a folder, and how (4.3): the site, as its manifest records it, the address
 * the site is visited at, for the published event, and whether the person agreed to replace
 * another site published there (A8, asked by 4.5's flow).
 */
export type FolderPublish = {
  readonly site: PublishedSite;
  readonly url: string;
  readonly replaceOtherSite?: boolean;
  /**
   * The destination's *Redirects for Apache hosts* (5.15, CC-7): the build's rules for old
   * addresses go into the host's `.htaccess`, in Webforge's block; without it, a block an earlier
   * publish wrote is taken out.
   */
  readonly redirectRules?: boolean;
  /** The publish's time, for the manifest; now when left out. */
  readonly now?: () => Date;
};

/**
 * The digest a pending manifest gives a file that may or may not be on the host as it was sent: it
 * matches no file's content, so the next publish sends the file again, or removes it if the site
 * dropped it.
 */
const UNCONFIRMED = "0".repeat(40);

const encodeManifest = (manifest: Manifest) =>
  new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`);

/**
 * How far a publish has got, which says what stopping it means (#3177). Both only ever go from
 * `false` to `true`.
 */
type HowFar = {
  /** The site's own files on the host have begun to change. */
  changing: boolean;
  /** Every file has landed, or with none to send, the first change is due: too late to cancel. */
  landed: boolean;
};

/**
 * Writes `rules` into the host's `.htaccess` in Webforge's block, or takes the block out without
 * them, changing nothing else ({@link withRedirectRules}) and writing only when that changes it,
 * `beforeChange`'s events first. A file that isn't text is left as it is. Throws `rules-refused` when
 * the host won't remove it: then it's known to be as it was, which no other failure says.
 */
async function* keepRedirectRules(
  folder: RemoteFolder,
  rules: string | undefined,
  beforeChange: () => Iterable<PublishEvent>,
): AsyncGenerator<PublishEvent> {
  const data = await folder.read(HTACCESS_FILE);
  let existing: string | undefined;
  try {
    existing =
      data === undefined ? undefined : new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return;
  }
  const next = withRedirectRules(existing, rules);
  if (next === existing) return;
  yield* beforeChange();
  if (next === null || next === undefined) {
    if ((await folder.remove(HTACCESS_FILE)) === "refused") throw rulesRefused();
    return;
  }
  await folder.write(HTACCESS_FILE, new TextEncoder().encode(next));
}

const rulesRefused = (cause?: unknown) =>
  new PublishError("rules-refused", "The host refused the change to its .htaccess", { cause });

/**
 * Publishes `build` to `folder` (08): only new and changed files are uploaded, assets first and
 * `index.html` last, then the files the site no longer has are removed, pages before assets.
 * The host's `.htaccess` gets the build's rules for old addresses once the pages they go to are
 * there, when the destination asks (`redirectRules`, 5.15), or loses a block it no longer wants.
 *
 * It may stop anywhere, so before it sends or removes a file, the manifest says that file isn't
 * known to be there as listed. Whatever is published next, an earlier version included, then puts
 * right what one stop left (#3177). Two in a row can still lose the list, on a host whose rename
 * won't replace a file: everything is then sent again, but old files are no longer known.
 *
 * Cancelling stops it before the next file. Once the last has landed the new site is live, so the
 * rest is finished: `signal` isn't looked at again. With nothing to change, it's never too late.
 * `howFar` is told both, and a `changing` event comes just before the first change, whichever it is.
 *
 * A folder whose manifest names another project stops with `other-site` before anything is
 * written, unless the person agreed to replace it (A8). A version 1 manifest names no site, so
 * it could be any site's: it gets the same question (review). Only the 0.3 spike wrote them.
 *
 * A file the host refuses to remove stays in the manifest, not known to be there as listed, so the
 * next publish tries again, and `published` names it (#3197): the new site is live by then.
 *
 * `movedOn` is called after each file removed; `folder` tells of the bytes it writes itself (#2850).
 */
export async function* publishToFolder(
  folder: RemoteFolder,
  build: BuildOutput,
  signal: AbortSignal,
  publishing: FolderPublish,
  movedOn?: () => void,
  howFar: HowFar = { changing: false, landed: false },
): AsyncGenerator<PublishEvent> {
  const { site, url } = publishing;
  yield { type: "preparing" };
  const previous = await previousManifest(folder);
  if (
    previous !== null &&
    previous.site?.projectId !== site.projectId &&
    publishing.replaceOtherSite !== true
  ) {
    throw new PublishError("other-site", "The folder has another site published there");
  }
  const publishedAt = (publishing.now?.() ?? new Date()).toISOString();
  const next = manifestOf(build.files, site, publishedAt);
  const diff = diffManifest(previous, next);

  if (diff.upload.length > 0) {
    const files = { ...previous?.files, ...unconfirmed(diff.upload) };
    await folder.write(MANIFEST_FILE, encodeManifest({ ...next, files }));
  }
  /** Says the first change to the site's own files is about to be made; nothing after that. */
  const aboutToChange = function* (): Generator<PublishEvent> {
    if (howFar.changing) return;
    yield { type: "changing" };
    howFar.changing = true;
  };
  for (const [done, path] of diff.upload.entries()) {
    yield { type: "uploading", path, done, total: diff.upload.length };
    // Looked for here too, so one that comes before the first file starts has changed nothing.
    throwIfCancelled(signal);
    yield* aboutToChange();
    const data = build.files.get(path);
    if (data !== undefined) await folder.write(path, data);
  }

  /** The last moment to cancel: with files sent, once the last is there; else, the first change. */
  const pastCancel = () => {
    if (howFar.landed) return;
    throwIfCancelled(signal);
    howFar.landed = true;
  };
  if (diff.upload.length > 0) pastCancel();
  const wanted = publishing.redirectRules === true;
  const sent = diff.upload.length > 0;
  let changed = sent;
  try {
    yield* keepRedirectRules(folder, wanted ? build.htaccess : undefined, function* () {
      pastCancel();
      yield* aboutToChange();
      changed = true;
    });
  } catch (error) {
    if (error instanceof PublishError && error.code === "rules-refused") changed = sent;
    // Never passed over: nothing else would end a host that doesn't stop sending (#2949).
    if (error instanceof PublishError && error.code === "too-large") throw error;
    // Only a destination that asks for the rules fails for its host's .htaccess: one that doesn't
    // only tidies away an old block, if the host lets it (SFTP refuses a file it may not read).
    if (wanted) throw folder.isRefusal(error) ? rulesRefused(error) : error;
  }

  const refused: string[] = [];
  if (diff.remove.length > 0) {
    pastCancel();
    // The new files are all there; until the old ones are gone the manifest lists them too, so a
    // publish that stops from here still removes them next time, or sends them again.
    const files = { ...next.files, ...unconfirmed(diff.remove) };
    await folder.write(MANIFEST_FILE, encodeManifest({ ...next, files }));
    for (const path of diff.remove) {
      yield* aboutToChange();
      const removal = await folder.remove(path);
      if (removal === "refused") refused.push(path);
      else if (removal === "removed") changed = true;
      movedOn?.();
    }
  }
  const files = { ...next.files, ...unconfirmed(refused) };
  await folder.write(MANIFEST_FILE, encodeManifest({ ...next, files }));
  // Nothing changed on the website: a cancel is still in time.
  if (!howFar.landed) throwIfCancelled(signal);

  yield {
    type: "published",
    url,
    uploaded: diff.upload.length,
    unchanged: diff.unchanged.length,
    removed: diff.remove.length - refused.length,
    ...(refused.length === 0 ? {} : { refused }),
    ...(changed ? {} : { nothingChanged: true }),
  };
}

/** How long a host may answer nothing once a cancel came too late, before it's given up on (#3177). */
const QUIET_AFTER_CANCEL_MS = 10_000;

/** One connection to a host, as a file-transfer publisher makes it for a publish. */
export type FolderConnection = {
  /**
   * Connects, signs in and gives the site's folder, which calls `movedOn` as its bytes go and each
   * time the host answers.
   */
  readonly open: (movedOn: () => void) => Promise<RemoteFolder>;
  /**
   * Closes the connection however far it got, at once. Every request on it then fails, those under
   * way and any made later: one that never settled would hold the publish for ever.
   */
  readonly close: () => void;
  /** The kind of a failure by the protocol's own codes; `undefined` for a socket's. */
  readonly errorCode: (error: unknown) => PublishErrorCode | undefined;
};

/** The destination's settings a publish to its folder goes by, whatever the protocol. */
type FolderDestination = Omit<FolderPublish, "url" | "now"> & { readonly url?: string };

/**
 * Publishes `build` over `connection`, for every file-transfer publisher ({@link publishToFolder}),
 * closing it at the end. Cancelling closes it at once until the last file has landed: a file being
 * sent goes to its hidden upload file, so the live one stays whole. After that it's too late, and
 * the publish finishes (#3177), unless the host answers nothing for `quietMs`: then it's a `timeout`.
 *
 * Throws a {@link PublishError}: `cancelled` only for a cancel in time, and `partWay` for any stop
 * once the site's own files had begun to change.
 */
export async function* publishOver(
  connection: FolderConnection,
  build: BuildOutput,
  dest: FolderDestination,
  signal: AbortSignal,
  movedOn?: () => void,
  quietMs = QUIET_AFTER_CANCEL_MS,
): AsyncGenerator<PublishEvent> {
  const howFar: HowFar = { changing: false, landed: false };
  /** Aborted only by a cancel in time: a late one never reaches the publish. */
  const inTime = new AbortController();
  let quiet: TimeLimit | undefined;
  let gaveUp = false;
  const moved = () => {
    movedOn?.();
    quiet?.restart();
  };
  const cancel = () => {
    if (!howFar.landed) {
      inTime.abort();
      connection.close();
      return;
    }
    quiet = startTimeLimit(quietMs, () => {
      gaveUp = true;
      connection.close();
    });
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    throwIfCancelled(signal);
    const folder = await connection.open(moved);
    const publishing: FolderPublish = { ...dest, url: dest.url ?? "" };
    yield* publishToFolder(folder, build, inTime.signal, publishing, moved, howFar);
  } catch (error) {
    const { code, message } = fileTransferError(
      error,
      howFar.landed ? undefined : signal,
      gaveUp ? () => "timeout" : connection.errorCode,
    );
    throw new PublishError(code, message, { cause: error, partWay: howFar.changing });
  } finally {
    quiet?.stop();
    signal.removeEventListener("abort", cancel);
    connection.close();
  }
}
