import { fileTransferError } from "./file-transfer-errors.js";
import { keepRedirectRules } from "./host-rules.js";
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
import type { RemoteFiles } from "./remote-files.js";
import { startTimeLimit, type TimeLimit } from "./time-limit.js";

/**
 * The hidden file on the host that lists what Webforge published there, with each file's digest
 * (08): later publishes, from this computer or another, upload only what changed and remove only
 * files Webforge put there.
 */
export const MANIFEST_FILE = ".webforge-publish.json";

/**
 * The site's folder on a host, as a file-transfer publisher (FTP, FTPS, SFTP) reaches it over one
 * connection.
 */
export interface RemoteFolder extends RemoteFiles {
  /**
   * Writes `data` to `path`, making the folders it needs. The bytes go to a hidden file beside it
   * first, which then replaces it, so a visitor never gets a half-written page. Where the host won't
   * have a file replaced so, the old one is removed first. So never `.htaccess`, which has rules of
   * the host's owner: `host-rules.ts` writes that.
   */
  write(path: string, data: Uint8Array): Promise<void>;
}

/** The hidden file a {@link RemoteFolder} writes `path`'s bytes to before they replace it. */
export function uploadPathFor(path: string): string {
  const slash = path.lastIndexOf("/");
  return `${path.slice(0, slash + 1)}.${path.slice(slash + 1)}.webforge-upload`;
}

/** What the manifest at `path` says; `undefined` when the host gives none, `null` for a damaged one. */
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
 * may also be left from an older stop, so only its site and which files it lists are believed, and
 * that an `.htaccess` put back is still to be told of.
 *
 * Throws `list-unreadable` for one that's there and can't be read (#3249): taken for none, the pages
 * it lists would be forgotten, and another site's folder replaced without a question. Where the host
 * won't say, it's a first publish, or no first publish would ever get through there.
 */
async function previousManifest(folder: RemoteFolder): Promise<PublishedFiles | null> {
  const manifest = await manifestAt(folder, MANIFEST_FILE);
  if (manifest !== undefined) return manifest;
  if ((await folder.isThere(MANIFEST_FILE)) === "yes") {
    throw new PublishError("list-unreadable", "The host's list of published files can't be read");
  }
  const left = await manifestAt(folder, uploadPathFor(MANIFEST_FILE));
  if (left === undefined || left === null) return null;
  const { rulesSettled: _settled, ...believed } = left;
  return { ...believed, files: unconfirmed(Object.keys(left.files)) };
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
 * The last list says when nothing is left beside the host's `.htaccess`, so only a publish after one
 * that stopped looks for it (#3249). An `.htaccess` put back is on the lists until a publish ends and
 * says so, whichever that is.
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
  let rulesPutBack = previous?.rulesPutBack === true;
  /** Writes the host's list: `files`, and what's known of its `.htaccess`. */
  const writeList = (files: Record<string, string>, last?: { readonly rulesSettled: boolean }) => {
    const rules =
      last === undefined
        ? rulesPutBack && { rulesPutBack: true as const }
        : last.rulesSettled && { rulesSettled: true as const };
    return folder.write(MANIFEST_FILE, encodeManifest({ ...next, files, ...rules }));
  };
  /** The list while the old files may still be there: a publish that stops then removes them next. */
  const writeListWithOld = () => writeList({ ...next.files, ...unconfirmed(diff.remove) });

  if (diff.upload.length > 0) {
    await writeList({ ...previous?.files, ...unconfirmed(diff.upload) });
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
  let putBack = false;
  /** The host's list says nothing is left beside its `.htaccess`. */
  let listSettled = previous?.rulesSettled === true && !sent;
  let rulesSettled = false;
  let mended = false;
  try {
    rulesSettled = yield* keepRedirectRules(folder, {
      rules: wanted ? build.htaccess : undefined,
      settled: previous?.rulesSettled === true,
      async *beforeChange() {
        pastCancel();
        if (listSettled) await writeListWithOld();
        listSettled = false;
        yield* aboutToChange();
        changed = true;
      },
      async putBack() {
        putBack = true;
        rulesPutBack = true;
        await writeListWithOld();
      },
      mended() {
        mended = true;
      },
    });
  } catch (error) {
    const code = error instanceof PublishError ? error.code : undefined;
    if (code === "rules-refused") changed = sent || putBack;
    // Never passed over: nothing else would end a host that doesn't stop sending (#2949), and a
    // part-written .htaccess may keep the website from opening, whatever was asked (#3249).
    if (code === "too-large" || code === "rules-unfinished") throw error;
    // Only a destination that asks for the rules fails for its host's .htaccess: one that doesn't
    // only tidies away an old block, if the host lets it. But whatever kept it from putting right what
    // an earlier stop left is said, or the site would be called live with that file cut short.
    if (wanted || !mended) throw error;
  }

  const refused: string[] = [];
  if (diff.remove.length > 0) {
    pastCancel();
    await writeListWithOld();
    for (const path of diff.remove) {
      yield* aboutToChange();
      const removal = await folder.remove(path);
      if (removal === "refused") refused.push(path);
      else if (removal === "removed") changed = true;
      movedOn?.();
    }
  }
  // The last list no longer says it was put back: from here the person is told, cancelled or not.
  if (rulesPutBack) pastCancel();
  await writeList({ ...next.files, ...unconfirmed(refused) }, { rulesSettled });
  // Nothing changed on the website: a cancel is still in time.
  if (!howFar.landed) throwIfCancelled(signal);

  yield {
    type: "published",
    url,
    uploaded: diff.upload.length,
    unchanged: diff.unchanged.length,
    removed: diff.remove.length - refused.length,
    ...(refused.length === 0 ? {} : { refused }),
    ...(rulesPutBack ? { rulesPutBack: true } : {}),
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
    const { code, message, oldCopy } = fileTransferError(
      error,
      howFar.landed ? undefined : signal,
      gaveUp ? () => "timeout" : connection.errorCode,
    );
    throw new PublishError(code, message, {
      cause: error,
      partWay: howFar.changing,
      oldCopy,
    });
  } finally {
    quiet?.stop();
    signal.removeEventListener("abort", cancel);
    connection.close();
  }
}
