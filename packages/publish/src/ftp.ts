import { posix } from "node:path";
import { Readable, Writable } from "node:stream";
import type { ConnectionOptions } from "node:tls";
import { Client, type FileInfo, FTPError } from "basic-ftp";
import { fileTransferError } from "./file-transfer-errors.js";
import { gatherHostFile } from "./host-file.js";
import { HTACCESS_FILE } from "./htaccess.js";
import type { PublishedSite } from "./manifest.js";
import { inPieces } from "./pieces.js";
import {
  type BuildOutput,
  PublishError,
  type PublishErrorCode,
  type Publisher,
  type TestResult,
} from "./publisher.js";
import {
  type FolderConnection,
  publishOver,
  type RemoteFolder,
  replaceRules,
  uploadPathFor,
} from "./remote-folder.js";

/**
 * An FTP or FTPS destination, as the app puts it together from the site's settings (no password)
 * and the site publishing.
 */
export type FtpDestination = {
  /**
   * `ftps`: explicit TLS (`AUTH TLS`) on the usual port, tried first (B5). `ftp`: plain FTP, which
   * sends the password and the files unencrypted; the app warns before it is used.
   */
  readonly protocol: "ftps" | "ftp";
  readonly host: string;
  /** 21 when not set. */
  readonly port?: number;
  readonly user: string;
  /** The site's folder on the host, from the FTP root: `/public_html`, `/www/shop`. */
  readonly folder: string;
  /** The address the site is visited at, for the published event. */
  readonly url?: string;
  /** The site publishing, which the folder's manifest records (A8, 4.3). */
  readonly site: PublishedSite;
  /** The person agreed to replace another site published to the folder, for this publish (4.5). */
  readonly replaceOtherSite?: boolean;
  /** *Redirects for Apache hosts* (5.15, CC-7): the build's rules go into the host's `.htaccess`. */
  readonly redirectRules?: boolean;
};

export type FtpOptions = {
  readonly password: string;
  /** TLS options for FTPS, such as a test server's certificate authority (`ca`). */
  readonly tls?: ConnectionOptions;
  /** How long a request may take before the connection counts as lost. */
  readonly timeoutMs?: number;
  /** How long the host may do nothing once a cancel came too late (#3177), when a test says. */
  readonly quietMs?: number;
  /** The most that's read of one of the host's files (#2949), when a test says. */
  readonly maxReadBytes?: number;
};

/** FTP reply codes for a sign-in refused, and a folder or file that is missing. */
const NOT_LOGGED_IN = 530;
const UNAVAILABLE = 550;
/** The host has no room for the file (RFC 959). */
const NO_SPACE = 452;
/** The host is closing the connection: an answer to no request in particular. */
const CLOSING = 421;
/** What `SIZE` answers for a file that's there. */
const FILE_STATUS = 213;

/** The kind of an FTP failure, from its reply code; `undefined` for a socket or TLS one. */
export function ftpErrorCode(error: unknown): PublishErrorCode | undefined {
  if (error instanceof FTPError) {
    if (error.code === NOT_LOGGED_IN) return "unauthorized";
    if (error.code === UNAVAILABLE || error.code === NO_SPACE) return "rejected";
    // 421 and 4xx data-connection failures: the host closed or couldn't open the connection.
    return error.code >= 400 && error.code < 500 ? "network" : "rejected";
  }
  if (error instanceof Error && /^Timeout/.test(error.message)) return "timeout";
  return undefined;
}

/**
 * The replies servers give for a file that isn't there: 550 mostly, 450 or 551 on some. A read
 * takes them as "none", which for the manifest only means a full upload that removes nothing.
 */
const MISSING = new Set([450, UNAVAILABLE, 551]);
const isMissing = (error: unknown) => error instanceof FTPError && MISSING.has(error.code);

/**
 * Signs in to the destination, as `basic-ftp`'s `access` does, but telling a host that refuses
 * `AUTH TLS` apart: that is `no-encryption`, before the password is sent (B5, 4.3). The caller
 * closes the client, also when this throws.
 */
async function connect(
  dest: Omit<FtpDestination, "site">,
  options: FtpOptions,
  onClient: (client: Client) => void = () => undefined,
): Promise<Client> {
  const client = new Client(options.timeoutMs ?? 30_000);
  onClient(client);
  await client.connect(dest.host, dest.port ?? 21);
  if (dest.protocol === "ftps") {
    try {
      // The host for later data connections too (basic-ftp #166), as `access` sets it.
      // biome-ignore lint/correctness/useHookAtTopLevel: basic-ftp's method, not a React hook.
      await client.useTLS({ ...options.tls, host: options.tls?.host ?? dest.host });
    } catch (error) {
      // A refusal (500, 502, 504, 534…) means no FTPS; a 4xx reply (421) is the host being busy.
      if (error instanceof FTPError && error.code >= 500) {
        throw new PublishError("no-encryption", "The host doesn't offer encrypted FTP", {
          cause: error,
        });
      }
      throw error;
    }
  }
  // UTF-8 before signing in, for a user name or password that isn't ASCII; some hosts refuse it.
  await client.sendIgnoringError("OPTS UTF8 ON");
  await client.login(dest.user, options.password);
  // biome-ignore lint/correctness/useHookAtTopLevel: basic-ftp's method, not a React hook.
  await client.useDefaultSettings();
  return client;
}

/** How much of a file goes to the connection at once, so what it has taken can be told (#2850). */
const PIECE_BYTES = 64 * 1024;

/**
 * Calls `movedOn` as `client` sends bytes. It reports twice a second while a transfer lasts, also
 * when nothing moves: only more bytes than before count (#2850). What the host sends doesn't, or
 * one that trickles its manifest would hold the publish for ever.
 */
export function tellTransfers(client: Pick<Client, "trackProgress">, movedOn: () => void): void {
  let seen = 0;
  client.trackProgress(({ type, bytesOverall }) => {
    if (bytesOverall <= seen) return;
    seen = bytesOverall;
    if (type === "upload") movedOn();
  });
}

/**
 * Whether a file the host refused to remove is there, or may be (#3197). Hosts give a refusal and a
 * missing file the same reply, 550, in words of their own, so they're asked: the file's `SIZE`, then,
 * as hosts without it refuse that too, a listing of its folder, or of the first one above it that
 * the host lists. Each folder is listed once, and its answer kept. A host that answers none of them
 * leaves it unsure, which is `true`: taken for gone, the file would never be looked for again.
 */
function fileFinder(client: Client, at: (path: string) => string) {
  const listed = new Map<string, readonly FileInfo[] | undefined>();
  /** What's in `folder`; `undefined` when the host won't say. */
  const list = async (folder: string) => {
    if (!listed.has(folder)) {
      const entries = await client.list(at(folder)).catch((error: unknown) => {
        // A lost connection ends the publish, or a host that says it's closing, which is found out
        // here whichever question it said so to. A refusal, or a list nobody can read, is no answer.
        if (client.closed || (error instanceof FTPError && error.code === CLOSING)) throw error;
        return undefined;
      });
      listed.set(folder, entries);
    }
    return listed.get(folder);
  };
  return async (path: string): Promise<boolean> => {
    const size = await client.sendIgnoringError(`SIZE ${at(path)}`);
    if (size.code === FILE_STATUS) return true;
    for (let looked = path; looked !== "."; looked = posix.dirname(looked)) {
      const entries = await list(posix.dirname(looked));
      if (entries === undefined) continue;
      const name = posix.basename(looked);
      const entry = entries.find((each) => each.name === name);
      // Some hosts leave hidden names out of a list, so one that isn't there says nothing.
      if (entry === undefined) return name.startsWith(".");
      // A folder by the file's own name isn't the file. One above it may still hold it.
      return looked !== path || !entry.isDirectory;
    }
    return true;
  };
}

/** The destination's folder over `client`, by absolute paths: `ensureDir` moves the cwd. */
function remoteFolder(client: Client, root: string, maxReadBytes?: number): RemoteFolder {
  const at = (path: string) => posix.join(root, path);
  const mayBeThere = fileFinder(client, at);
  /** Folders known to be there: `ensureDir` walks the path a folder at a time, every call. */
  const made = new Set<string>();
  return {
    async read(path) {
      const file = gatherHostFile(maxReadBytes);
      const sink = new Writable({
        write(chunk: Buffer, _encoding, done) {
          try {
            file.add(chunk);
            done();
          } catch (error) {
            done(error as Error);
          }
        },
      });
      try {
        await client.downloadTo(sink, at(path));
      } catch (error) {
        if (isMissing(error)) return undefined;
        throw error;
      }
      return file.whole();
    },
    async write(path, data) {
      const send = (to: string) =>
        client.uploadFrom(Readable.from(inPieces(data, PIECE_BYTES)), to).then(() => undefined);
      if (path === HTACCESS_FILE) {
        return replaceRules({
          send: (to) => send(at(to)),
          rename: (from) =>
            client.rename(at(from), at(path)).then(
              () => true,
              (error: unknown) => {
                if (error instanceof FTPError) return false;
                throw error;
              },
            ),
          remove: (old) => client.remove(at(old)),
        });
      }
      const target = at(path);
      const upload = at(uploadPathFor(path));
      const folder = posix.dirname(target);
      if (!made.has(folder)) {
        await client.ensureDir(folder);
        made.add(folder);
      }
      await send(upload);
      try {
        await client.rename(upload, target);
      } catch (error) {
        // Some servers won't rename over a file: replace it in two steps.
        if (!(error instanceof FTPError)) throw error;
        await client.remove(target, true);
        await client.rename(upload, target);
      }
    },
    async remove(path) {
      try {
        await client.remove(at(path));
        return "removed";
      } catch (error) {
        if (!(error instanceof FTPError)) throw error;
      }
      return (await mayBeThere(path)) ? "refused" : "gone";
    },
    isRefusal: (error) => ftpErrorCode(error) === "rejected",
  };
}

/**
 * Publishes to a host over FTPS or FTP (08, B5): only what changed, by the manifest it keeps
 * there, assets first and `index.html` last. The password is given here, never through the
 * destination. {@link publishOver} says what cancelling does.
 */
export function ftpPublisher(options: FtpOptions): Publisher<FtpDestination> {
  return {
    async test(dest, signal): Promise<TestResult> {
      let client: Client | undefined;
      // Closed however far it got: connecting, encrypting or signing in.
      const close = () => client?.close();
      try {
        const signedIn = await connect(dest, options, (connecting) => {
          client = connecting;
        });
        await signedIn.cd(dest.folder);
        return { ok: true };
      } catch (error) {
        const failure = fileTransferError(error, signal, ftpErrorCode);
        return { ok: false, code: failure.code === "rejected" ? "not-found" : failure.code };
      } finally {
        close();
      }
    },

    publish(build: BuildOutput, dest, signal, movedOn) {
      let client: Client | undefined;
      const connection: FolderConnection = {
        open: async (moved) => {
          const signedIn = await connect(dest, options, (connecting) => {
            client = connecting;
          });
          tellTransfers(signedIn, moved);
          // The control connection carries only the host's replies: each is an answer (#3177).
          signedIn.ftp.socket.on("data", moved);
          return remoteFolder(signedIn, dest.folder, options.maxReadBytes);
        },
        close: () => client?.close(),
        errorCode: ftpErrorCode,
      };
      return publishOver(connection, build, dest, signal, movedOn, options.quietMs);
    },
  };
}
