import { createHash } from "node:crypto";
import { posix } from "node:path";
// ssh2 is CommonJS: Node's ESM loader, which runs the app's main process (where ssh2 stays
// unbundled), gives its exports only through the default export.
import ssh2, { type Client, type SFTPWrapper } from "ssh2";
import { fileTransferError } from "./file-transfer-errors.js";
import { gatherHostFile } from "./host-file.js";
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
  uploadPathFor,
} from "./remote-folder.js";

/**
 * An SFTP destination, as the app puts it together from the site's settings (no password or key),
 * the host key trusted on this computer (never in the site's file, S2) and the site publishing.
 */
export type SftpDestination = {
  readonly host: string;
  /** 22 when not set. */
  readonly port?: number;
  readonly user: string;
  /** The site's folder on the host: `/home/rosie/public_html`, or relative to the login's home. */
  readonly folder: string;
  /**
   * The server's host key the person trusted, as OpenSSH shows it (`SHA256:…`), from
   * {@link readSftpHostKey} the first time. Any other key is refused before the password is sent.
   */
  readonly hostKey: string;
  /** The address the site is visited at, for the published event. */
  readonly url?: string;
  /** The site publishing, which the folder's manifest records (A8, 4.3). */
  readonly site: PublishedSite;
  /** The person agreed to replace another site published to the folder, for this publish (4.5). */
  readonly replaceOtherSite?: boolean;
  /** *Redirects for Apache hosts* (5.15, CC-7): the build's rules go into the host's `.htaccess`. */
  readonly redirectRules?: boolean;
};

/**
 * How an SFTP destination signs in (4.3): with a password, or with a private key (OpenSSH or PEM
 * text, as the key file holds it) and its passphrase, if it has one. Neither is ever stored with
 * the destination.
 */
type SftpSignIn =
  | { readonly password: string }
  | { readonly privateKey: string; readonly passphrase?: string };

export type SftpOptions = SftpSignIn & {
  /** How long connecting and signing in may take. */
  readonly timeoutMs?: number;
  /** How long the host may do nothing once a cancel came too late (#3177), when a test says. */
  readonly quietMs?: number;
  /** The most that's read of one of the host's files (#2949), when a test says. */
  readonly maxReadBytes?: number;
};

/**
 * Whether `privateKey` is a key `passphrase` opens: `bad-key` for anything else (not a key, a
 * passphrase missing or wrong), checked before connecting, so the host never sees a failed try.
 */
export function readPrivateKey(privateKey: string, passphrase?: string): TestResult {
  return openPrivateKey(privateKey, passphrase) === undefined
    ? { ok: false, code: "bad-key" }
    : { ok: true };
}

/** The private key `passphrase` opens, or `undefined` for anything else. */
function openPrivateKey(privateKey: string, passphrase?: string) {
  const parsed = ssh2.utils.parseKey(privateKey, passphrase);
  const key = Array.isArray(parsed) ? parsed[0] : parsed;
  return key === undefined || key instanceof Error || !key.isPrivateKey() ? undefined : key;
}

/** The OpenSSH key format's own name, before its cipher's (PROTOCOL.key). */
const OPENSSH_MAGIC = "openssh-key-v1\0";

/**
 * Whether a key file's text is encrypted, by its format's own marker rather than by what ssh2's
 * error says: an OpenSSH key's cipher name, a PEM key's `Proc-Type: 4,ENCRYPTED` header, a PuTTY
 * key's `Encryption` line. `undefined` for none of these formats.
 */
function encryptedByFormat(text: string): boolean | undefined {
  const openssh =
    /-----BEGIN OPENSSH PRIVATE KEY-----([\s\S]*?)-----END OPENSSH PRIVATE KEY-----/.exec(text);
  if (openssh?.[1] !== undefined) {
    const data = Buffer.from(openssh[1].replace(/\s/g, ""), "base64");
    const at = OPENSSH_MAGIC.length;
    if (data.subarray(0, at).toString("latin1") !== OPENSSH_MAGIC || data.length < at + 4) {
      return undefined;
    }
    const cipher = data.subarray(at + 4, at + 4 + data.readUInt32BE(at)).toString("latin1");
    return cipher !== "none";
  }
  if (/-----BEGIN (?:RSA|EC|DSA) PRIVATE KEY-----/.test(text)) {
    return /^Proc-Type:\s*4,\s*ENCRYPTED\s*$/m.test(text);
  }
  const putty = /^PuTTY-User-Key-File-\d+:[^\n]*\n\s*Encryption:\s*(\S+)/m.exec(text);
  if (putty?.[1] !== undefined) return putty[1] !== "none";
  return undefined;
}

/**
 * What a key file holds (4.3): a private key, one that needs its passphrase first, a key in a
 * format ssh2 can't read (PKCS#8: `BEGIN PRIVATE KEY` or `BEGIN ENCRYPTED PRIVATE KEY`), or no
 * private key at all (a public key, or any other file), for the destination form to say before
 * any test.
 */
export function describePrivateKey(
  text: string,
): "key" | "encrypted" | "unsupported" | "not-a-key" {
  if (/-----BEGIN (?:ENCRYPTED )?PRIVATE KEY-----/.test(text)) return "unsupported";
  const encrypted = encryptedByFormat(text);
  if (encrypted === true) return "encrypted";
  if (encrypted === undefined) return "not-a-key";
  return openPrivateKey(text) === undefined ? "not-a-key" : "key";
}

/** What `ssh2` signs in with: the password, or the private key. */
function credentials(options: SftpOptions) {
  if ("password" in options) return { password: options.password };
  if (openPrivateKey(options.privateKey, options.passphrase) === undefined) {
    throw new PublishError("bad-key", "The private key could not be read");
  }
  return {
    privateKey: options.privateKey,
    ...(options.passphrase === undefined ? {} : { passphrase: options.passphrase }),
  };
}

/** A host key's fingerprint as OpenSSH shows it: `SHA256:` and the unpadded base64 digest. */
export function hostKeyFingerprint(key: Buffer): string {
  return `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/, "")}`;
}

/** SFTP status codes (draft-ietf-secsh-filexfer-02) the publisher tells apart. */
const NO_SUCH_FILE = 2;
const PERMISSION_DENIED = 3;
/** ssh2's own, for a connection that isn't there: not the host's answer. */
const NO_CONNECTION = 6;
const CONNECTION_LOST = 7;

const statusOf = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error ? error.code : undefined;

/** Whether the host answered with `error`, its connection still there. */
const isRefusal = (error: unknown): boolean => {
  const status = statusOf(error);
  return typeof status === "number" && status !== NO_CONNECTION && status !== CONNECTION_LOST;
};

/** The kind of an SSH or SFTP failure; `undefined` for a socket one. */
export function sftpErrorCode(error: unknown): PublishErrorCode | undefined {
  const level =
    typeof error === "object" && error !== null && "level" in error ? error.level : undefined;
  if (level === "client-authentication") return "unauthorized";
  if (level === "client-timeout") return "timeout";
  const status = statusOf(error);
  if (status === NO_SUCH_FILE) return "not-found";
  if (status === PERMISSION_DENIED) return "rejected";
  return undefined;
}

/** A request of the SFTP session: it calls `done` once the host has answered, or it has failed. */
type Operation<T> = (done: (error: Error | null | undefined, value?: T) => void) => void;

/**
 * `operation` on the SFTP session, as a promise that always settles ({@link requestsOver}). `tells`
 * is whether its answer counts as one, as it does by default.
 */
type Call = <T = void>(operation: Operation<T>, tells?: boolean) => Promise<T>;

/**
 * Makes the requests of one connection, every one of which fails from `close` on: those under way
 * and any made later (#3177). ssh2 fails the request it's waiting for as it closes, but never
 * answers one made after that, and its `readFile` makes another (to close the file, say) before it
 * tells of the failure. `answered` is called each time the host answers, a refusal included,
 * unless the request doesn't tell.
 */
function requestsOver(answered: () => void): { readonly call: Call; close(): void } {
  const underWay = new Set<(error: Error) => void>();
  let closed: Error | undefined;
  const call: Call = (operation, tells = true) =>
    new Promise((resolve, reject) => {
      if (closed !== undefined) return reject(closed);
      operation((error, value) => {
        underWay.delete(reject);
        // A status is the host's own answer; ssh2's failures have none.
        if (tells && (!error || isRefusal(error))) answered();
        if (error) reject(error);
        else resolve(value as NonNullable<typeof value>);
      });
      // After it, as ssh2 throws at once for a request the host doesn't offer.
      underWay.add(reject);
    });
  const close = () => {
    closed = Object.assign(new Error("The connection closed"), { code: "ECONNRESET" });
    for (const fail of underWay) fail(closed);
    underWay.clear();
  };
  return { call, close };
}

/** A connection's SFTP session, and what makes requests on it; `end` closes both. */
type Session = { readonly sftp: SFTPWrapper; readonly call: Call; end(): void };

/**
 * Connects and signs in, refusing any host key but the trusted one before the password or the
 * key's signature goes.
 * `onClient` gets the connection at once, so a cancel can end it while it connects; `answered` is
 * called at each answer to the session's requests.
 */
function connect(
  dest: Omit<SftpDestination, "site">,
  options: SftpOptions,
  onClient: (client: Client) => void = () => undefined,
  answered: () => void = () => undefined,
): Promise<Session> {
  return new Promise((resolve, reject) => {
    // A key that can't be read fails here, before anything connects.
    const signIn = credentials(options);
    const client = new ssh2.Client();
    onClient(client);
    const requests = requestsOver(answered);
    let untrusted = false;
    client
      .on("ready", () => {
        client.sftp((error, sftp) => {
          if (error) {
            client.end();
            reject(error);
          } else {
            // The host may close the session alone.
            sftp.on("close", requests.close);
            resolve({ sftp, call: requests.call, end: () => client.end() });
          }
        });
      })
      .on("error", (error) => {
        reject(
          untrusted
            ? new PublishError("untrusted-host", "The host's key is not the trusted one")
            : error,
        );
      })
      .on("close", () => {
        requests.close();
        reject(new PublishError("network", "The connection closed"));
      })
      .connect({
        host: dest.host,
        port: dest.port ?? 22,
        username: dest.user,
        ...signIn,
        readyTimeout: options.timeoutMs ?? 30_000,
        hostVerifier: (key: Buffer) => {
          untrusted = hostKeyFingerprint(key) !== dest.hostKey;
          return !untrusted;
        },
      })
      // ssh2 writes a request in parts, and the system may hold one back until the host acknowledges
      // the part before (Nagle's algorithm): about 40 ms more a request, on Linux (#3249).
      .setNoDelay(true);
  });
}

/**
 * How much of a file is read or written at once, each piece answered by the host (#2850). ssh2 sends no more
 * than 254 KB in one write to OpenSSH, and 31,952 bytes to other servers, and waits for the answer
 * before the rest: this is one whole write to the first and eight to the second, with no small one
 * left over that would double the waits.
 */
const PIECE_BYTES = 8 * 31_952;

/** Opens a file with `open`, does `work` with its handle, and closes it, whether or not that failed. */
async function withHandle(
  { sftp, call }: Session,
  open: Operation<Buffer>,
  work: (handle: Buffer) => Promise<void>,
): Promise<void> {
  const handle = await call(open);
  try {
    await work(handle);
  } catch (error) {
    // What stopped the work is the failure to tell, whether or not the file then closes.
    sftp.close(handle, () => undefined);
    throw error;
  }
  await call((done) => sftp.close(handle, done));
}

/**
 * Writes `data` to a new file at `path`, as `sftp.writeFile` does, the host answering each piece.
 * `opened` is called once the host has opened it, which empties one that was there.
 */
async function writeInPieces(
  session: Session,
  path: string,
  data: Uint8Array,
  opened: () => void = () => undefined,
): Promise<void> {
  const { sftp, call } = session;
  // The mode `writeFile` asks for: the host's own rules (its umask) take from it.
  const open: Operation<Buffer> = (done) => sftp.open(path, "w", 0o666, done);
  await withHandle(session, open, async (handle) => {
    opened();
    let position = 0;
    for (const piece of inPieces(data, PIECE_BYTES)) {
      const bytes = Buffer.from(piece.buffer, piece.byteOffset, piece.byteLength);
      await call((done) => sftp.write(handle, bytes, 0, bytes.byteLength, position, done));
      position += bytes.byteLength;
    }
  });
}

/**
 * Reads the file at `path`, as `sftp.readFile` does, but counting what comes: the size the host gives
 * isn't relied on (#2949). The pieces aren't told of as answers, as over FTP: a host that trickles
 * its manifest would hold the publish for ever.
 */
async function readInPieces(
  session: Session,
  path: string,
  maxBytes?: number,
): Promise<Uint8Array> {
  const { sftp, call } = session;
  const file = gatherHostFile(maxBytes);
  const open: Operation<Buffer> = (done) => sftp.open(path, "r", done);
  await withHandle(session, open, async (handle) => {
    const piece = Buffer.alloc(PIECE_BYTES);
    for (let position = 0; ; ) {
      const read = await call<number>(
        (done) => sftp.read(handle, piece, 0, piece.byteLength, position, done),
        false,
      );
      // The end: a host may give less than it's asked for before that.
      if (read === 0) break;
      // A copy, as small as what came, or a host that gives little would fill the memory.
      file.add(Buffer.from(piece.subarray(0, read)));
      position += read;
    }
  });
  return file.whole();
}

/** The destination's folder over `session`. */
function remoteFolder(session: Session, root: string, maxReadBytes?: number): RemoteFolder {
  const { sftp, call } = session;
  const at = (path: string) => posix.join(root, path);
  const exists = (path: string) =>
    call<unknown>((done) => sftp.stat(path, done)).then(
      () => true,
      (error: unknown) => {
        if (statusOf(error) === NO_SUCH_FILE) return false;
        throw error;
      },
    );
  /** Folders known to be there, so each is looked up once a publish. */
  const made = new Set<string>([".", "/"]);
  /** Makes `folder` and the folders above it that are missing. */
  const makeFolders = async (folder: string): Promise<void> => {
    if (made.has(folder)) return;
    if (!(await exists(folder))) {
      await makeFolders(posix.dirname(folder));
      await call((done) => sftp.mkdir(folder, done));
    }
    made.add(folder);
  };
  /** Removes the file at `path`; throws the host's refusal when it's still there, or may be. */
  const unlink = async (path: string): Promise<"removed" | "gone"> => {
    try {
      await call((done) => sftp.unlink(path, done));
      return "removed";
    } catch (refusal) {
      if (statusOf(refusal) === NO_SUCH_FILE) return "gone";
      if (!isRefusal(refusal)) throw refusal;
      // Some hosts say so of a file that isn't there. One that won't tell may have it: that
      // refusal is thrown instead.
      if (await exists(path)) throw refusal;
      return "gone";
    }
  };
  return {
    async read(path) {
      try {
        return await readInPieces(session, at(path), maxReadBytes);
      } catch (error) {
        if (isRefusal(error)) return undefined;
        throw error;
      }
    },
    async isThere(path) {
      try {
        return (await exists(at(path))) ? "yes" : "no";
      } catch (error) {
        // SFTP has an answer of its own for a file that's missing, and the host gave another, twice.
        if (isRefusal(error)) return "yes";
        throw error;
      }
    },
    async send(path, data) {
      let opened = false;
      try {
        await writeInPieces(session, at(path), data, () => {
          opened = true;
        });
        return { sent: true };
      } catch (error) {
        if (!opened && isRefusal(error)) return { sent: false, refusal: error };
        throw error;
      }
    },
    async rename(from, to) {
      try {
        await call((done) => sftp.ext_openssh_rename(at(from), at(to), done))
          // A server without it: plain SFTP's rename does where there's no file yet.
          .catch(() => call((done) => sftp.rename(at(from), at(to), done)));
        return true;
      } catch (error) {
        if (isRefusal(error)) return false;
        throw error;
      }
    },
    async write(path, data) {
      const target = at(path);
      const upload = at(uploadPathFor(path));
      await makeFolders(posix.dirname(target));
      await writeInPieces(session, upload, data);
      try {
        // OpenSSH's posix-rename replaces the file in one step.
        await call((done) => sftp.ext_openssh_rename(upload, target, done));
      } catch {
        // A server without it: plain SFTP rename won't replace a file, so remove it first. After a
        // connection that closed, this fails at once. A refusal is the failure to tell (#3197).
        await unlink(target);
        await call((done) => sftp.rename(upload, target, done));
      }
    },
    async remove(path) {
      try {
        return await unlink(at(path));
      } catch (error) {
        if (isRefusal(error)) return "refused";
        throw error;
      }
    },
    isRefusal,
  };
}

/**
 * The host key `host` presents, as OpenSSH shows it (`SHA256:…`), for the person to compare and
 * trust before the first publish. It doesn't sign in: the connection ends at the key.
 */
export function readSftpHostKey(host: string, port = 22, timeoutMs = 30_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const client = new ssh2.Client();
    let fingerprint: string | undefined;
    client
      .on("error", (error) => {
        if (fingerprint !== undefined) resolve(fingerprint);
        else reject(fileTransferError(error, undefined, sftpErrorCode));
      })
      .connect({
        host,
        port,
        // ssh2 wants one, though the handshake ends at the key, before anyone signs in.
        username: "webforge",
        readyTimeout: timeoutMs,
        hostVerifier: (key: Buffer) => {
          fingerprint = hostKeyFingerprint(key);
          return false;
        },
      });
  });
}

/**
 * Publishes to a host over SFTP (08): only what changed, by the manifest it keeps there, assets
 * first and `index.html` last. The password or private key is given here, never through the
 * destination, and only to the host whose key was trusted. {@link publishOver} says what cancelling
 * does.
 */
export function sftpPublisher(options: SftpOptions): Publisher<SftpDestination> {
  return {
    async test(dest, signal): Promise<TestResult> {
      let session: Session | undefined;
      try {
        session = await connect(dest, options);
        const { sftp, call } = session;
        await call<unknown>((done) => sftp.stat(dest.folder, done));
        return { ok: true };
      } catch (error) {
        return { ok: false, code: fileTransferError(error, signal, sftpErrorCode).code };
      } finally {
        session?.end();
      }
    },

    publish(build: BuildOutput, dest, signal, movedOn) {
      let client: Client | undefined;
      const connection: FolderConnection = {
        open: async (moved) => {
          const session = await connect(
            dest,
            options,
            (connecting) => {
              client = connecting;
            },
            moved,
          );
          return remoteFolder(session, dest.folder, options.maxReadBytes);
        },
        // Not `end`, which waits for the host to close its side: one that has stopped never does.
        close: () => client?.destroy(),
        errorCode: sftpErrorCode,
      };
      return publishOver(connection, build, dest, signal, movedOn, options.quietMs);
    },
  };
}
