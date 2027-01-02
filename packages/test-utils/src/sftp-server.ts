import {
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readSync,
  renameSync,
  type Stats,
  statSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { rm } from "node:fs/promises";
import { type AddressInfo, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join, normalize, sep } from "node:path";
import ssh2, { type Attributes, type SFTPWrapper } from "ssh2";

// A local SFTP server for tests (4.3, 4.5, #1977), at @webforge/test-utils/sftp: publish's tests
// and the E2E suite share this one. ssh2 is CommonJS: its default export holds `Server` and `utils`
// under Node's ESM loader, which Playwright's E2E uses, and under Vitest's alike.
const { Server, utils } = ssh2;
const { OPEN_MODE, STATUS_CODE } = utils.sftp;

const attributesOf = (stats: Stats): Attributes => ({
  mode: stats.mode,
  uid: 0,
  gid: 0,
  size: stats.size,
  atime: Math.floor(stats.atimeMs / 1000),
  mtime: Math.floor(stats.mtimeMs / 1000),
});

/** What the request named `name` (`OPEN`, `RENAME`) waits for before it's served, if anything. */
type HoldRequest = (name: string) => Promise<unknown> | undefined;

/**
 * What the request named `name` (`REMOVE`, `OPEN`) is refused with for the file at `path`
 * (`/site/about.html`): a status, `true` for "permission denied", or nothing to serve it.
 */
type RefuseRequest = (name: string, path: string) => number | boolean | undefined;

/**
 * How sending a file to `path` (`/site/.htaccess`) goes wrong, if it does: once the server has kept
 * `after` bytes of it, it says the write failed, or drops the connection (`drop`).
 */
type CutWrite = (path: string) => { readonly after: number; readonly drop?: boolean } | undefined;

/** OpenSSH's rename that replaces a file in one step, and SFTP's message that offers it. */
const POSIX_RENAME = "posix-rename@openssh.com";
const VERSION = 2;

/** `bytes` as SFTP sends a string or a whole message: its length, then its bytes. */
const withLength = (bytes: Buffer) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.byteLength);
  return Buffer.concat([length, bytes]);
};

/** The strings in `data`, each after its length. */
function* sftpStrings(data: Buffer) {
  for (let at = 0; at < data.length; ) {
    const end = at + 4 + data.readUInt32BE(at);
    yield data.toString("utf8", at + 4, end);
    at = end;
  }
}

/**
 * Has `sftp` offer {@link POSIX_RENAME} as it greets its client. ssh2's server has no way to offer
 * an extension, so this adds it to the greeting as it's sent.
 */
function offerPosixRename(sftp: SFTPWrapper): void {
  type Protocol = { channelData(channel: number, data: Buffer): void };
  const protocol = (sftp as unknown as { _protocol: Protocol })._protocol;
  const send = protocol.channelData.bind(protocol);
  protocol.channelData = (channel, data) => {
    if (data[4] !== VERSION) return send(channel, data);
    protocol.channelData = send;
    const greeting = [
      data.subarray(4),
      withLength(Buffer.from(POSIX_RENAME)),
      withLength(Buffer.from("1")),
    ];
    send(channel, withLength(Buffer.concat(greeting)));
  };
}

/**
 * Serves SFTP requests on `sftp` from the folder `root`, just what Test Connection and a publish
 * use (4.3, 4.5): like a plain SFTP v3 server, a rename won't replace a file, and no extension
 * but {@link POSIX_RENAME} is served. Nothing above `root` is reached, and a request it can't answer fails, never throws.
 * Each waits for what `hold` gives for it, if anything, and is refused when `refuse` says. A file
 * sent is cut short as `cut` says, `drop` dropping the connections.
 */
function serve(
  sftp: SFTPWrapper,
  root: string,
  hold: HoldRequest,
  refuse: RefuseRequest,
  cut: CutWrite,
  drop: () => void,
): void {
  // ssh2 tells of each request as an event named after it.
  const emitted = sftp.emit.bind(sftp);
  const emit = (name: string, ...request: unknown[]) => {
    const [reqId, path] = request;
    const refusal =
      /^[A-Z]+$/.test(name) && typeof path === "string" ? refuse(name, path) : undefined;
    if (refusal === undefined || refusal === false) return emitted(name, ...request);
    sftp.status(Number(reqId), refusal === true ? STATUS_CODE.PERMISSION_DENIED : refusal);
    return true;
  };
  sftp.emit = (name: string, ...request: unknown[]) => {
    const held = /^[A-Z]+$/.test(name) ? hold(name) : undefined;
    if (held === undefined) return emit(name, ...request);
    void held.then(() => emit(name, ...request));
    return true;
  };
  const local = (path: string) => {
    const relative = normalize(path).replace(/^[/\\]+/, "");
    if (relative.split(sep).includes("..")) throw new Error("Outside the server's folder");
    return join(root, relative);
  };
  const files = new Map<number, number>();
  /** Where each file open to be written is, for `cut`. */
  const written = new Map<number, string>();
  let next = 0;
  const fdOf = (handle: Buffer) => files.get(handle.readUInt32BE(0));
  const run = (reqId: number, action: () => void) => {
    try {
      action();
      sftp.status(reqId, STATUS_CODE.OK);
    } catch (error) {
      const missing = (error as { code?: string }).code === "ENOENT";
      sftp.status(reqId, missing ? STATUS_CODE.NO_SUCH_FILE : STATUS_CODE.FAILURE);
    }
  };
  const stat = (reqId: number, path: string) => {
    try {
      const at = local(path);
      if (existsSync(at)) sftp.attrs(reqId, attributesOf(statSync(at)));
      else sftp.status(reqId, STATUS_CODE.NO_SUCH_FILE);
    } catch {
      sftp.status(reqId, STATUS_CODE.FAILURE);
    }
  };

  sftp
    .on("OPEN", (reqId, filename, flags) => {
      try {
        const path = local(filename);
        if (!(flags & OPEN_MODE.WRITE) && !existsSync(path)) {
          sftp.status(reqId, STATUS_CODE.NO_SUCH_FILE);
          return;
        }
        const handle = Buffer.alloc(4);
        handle.writeUInt32BE(next);
        if (flags & OPEN_MODE.WRITE) written.set(next, filename);
        files.set(next++, openSync(path, flags & OPEN_MODE.WRITE ? "w" : "r"));
        sftp.handle(reqId, handle);
      } catch {
        sftp.status(reqId, STATUS_CODE.FAILURE);
      }
    })
    .on("READ", (reqId, handle, offset, length) => {
      const fd = fdOf(handle);
      if (fd === undefined) return sftp.status(reqId, STATUS_CODE.FAILURE);
      const buffer = Buffer.alloc(length);
      const read = readSync(fd, buffer, 0, length, offset);
      if (read === 0) sftp.status(reqId, STATUS_CODE.EOF);
      else sftp.data(reqId, buffer.subarray(0, read));
    })
    .on("WRITE", (reqId, handle, offset, data) => {
      const fd = fdOf(handle);
      const cutting = cut(written.get(handle.readUInt32BE(0)) ?? "");
      if (fd !== undefined && cutting !== undefined && offset + data.length > cutting.after) {
        writeSync(fd, data, 0, Math.max(0, cutting.after - offset), offset);
        if (cutting.drop === true) drop();
        else sftp.status(reqId, STATUS_CODE.FAILURE);
        return;
      }
      run(reqId, () => {
        if (fd === undefined) throw new Error("No such handle");
        writeSync(fd, data, 0, data.length, offset);
      });
    })
    .on("FSTAT", (reqId, handle) => {
      const fd = fdOf(handle);
      if (fd === undefined) sftp.status(reqId, STATUS_CODE.FAILURE);
      else sftp.attrs(reqId, attributesOf(fstatSync(fd)));
    })
    .on("CLOSE", (reqId, handle) => {
      const id = handle.readUInt32BE(0);
      const fd = files.get(id);
      files.delete(id);
      run(reqId, () => {
        if (fd !== undefined) closeSync(fd);
      });
    })
    .on("STAT", stat)
    .on("LSTAT", stat)
    .on("MKDIR", (reqId, path) => run(reqId, () => mkdirSync(local(path))))
    .on("RENAME", (reqId, from, to) =>
      run(reqId, () => {
        if (existsSync(local(to))) throw new Error("A file is already there");
        renameSync(local(from), local(to));
      }),
    )
    .on("REMOVE", (reqId, path) => run(reqId, () => unlinkSync(local(path))))
    .on("REALPATH", (reqId) =>
      sftp.name(reqId, [{ filename: "/", longname: "/", attrs: {} as Attributes }]),
    )
    .on("EXTENDED", (reqId, name, data) => {
      const [from, to] = name === POSIX_RENAME ? sftpStrings(data) : [];
      if (from === undefined || to === undefined) {
        return void sftp.status(reqId, STATUS_CODE.OP_UNSUPPORTED);
      }
      run(reqId, () => renameSync(local(from), local(to)));
    });
}

/** An ed25519 key pair as ssh2 writes it: OpenSSH's private key, and the public one's line. */
type KeyPair = { readonly private: string; readonly public: string };

/**
 * A new ed25519 key pair, locked with `passphrase` when given, as a host's control panel would have
 * the person lock it, with one round of key derivation, which keeps reading it in the tests quick
 * (real keys use 16).
 */
const ed25519 = (passphrase?: string): KeyPair =>
  passphrase === undefined
    ? utils.generateKeyPairSync("ed25519")
    : utils.generateKeyPairSync("ed25519", { passphrase, cipher: "aes256-ctr", rounds: 1 });

/**
 * A key pair for the tests, locked with `passphrase` when given, that ssh2 can read back. Now and
 * then its generator makes an ed25519 key whose halves its own parser refuses ("Malformed OpenSSH
 * private key", "… public key"), locked or not: about 1 in 250 (#588, #901). So one is made again
 * until both halves read, a few times at most.
 */
export function readableKeyPair({
  passphrase,
  generate = () => ed25519(passphrase),
}: {
  readonly passphrase?: string;
  readonly generate?: () => KeyPair;
} = {}) {
  let failure: Error | undefined;
  for (let attempt = 0; attempt < 10; attempt++) {
    const keys = generate();
    const privateHalf = utils.parseKey(keys.private, passphrase);
    const parsed = utils.parseKey(keys.public);
    if (privateHalf instanceof Error) failure = privateHalf;
    else if (parsed instanceof Error) failure = parsed;
    else return { ...keys, parsed };
  }
  throw failure ?? new Error("No key pair");
}

/**
 * A local SFTP server whose root is a temporary folder with a `site` folder in it, which a publish
 * fills, for one user signing in with a password, or with the private key whose `publicKey` is
 * given (4.3), under a host key made for the run. Listens on `127.0.0.1` only (#748). Closed, and
 * its folder deleted, by `stop`. Publish's tests and the E2E suite share it (#1977).
 */
export async function startSftpServer(options: {
  user: string;
  password: string;
  publicKey?: string;
  /** Offers the rename OpenSSH has, which replaces a file in one step. */
  posixRename?: boolean;
}) {
  const allowed = options.publicKey === undefined ? undefined : utils.parseKey(options.publicKey);
  const trusted = allowed === undefined || allowed instanceof Error ? undefined : allowed;
  const root = mkdtempSync(join(tmpdir(), "webforge-sftp-"));
  mkdirSync(join(root, "site"));
  const keys = readableKeyPair();
  let hold: HoldRequest = () => undefined;
  let refuse: RefuseRequest = () => undefined;
  let cut: CutWrite = () => undefined;
  const sessions = new Set<SFTPWrapper>();
  const ssh = new Server({ hostKeys: [keys.private] }, (client) => {
    client
      .on("authentication", (context) => {
        if (context.username !== options.user) return context.reject(["password", "publickey"]);
        if (context.method === "password" && context.password === options.password) {
          return context.accept();
        }
        // The key offered first, then signed with: accepted only when it is the allowed one and,
        // once signed, the signature is that key's.
        if (
          context.method === "publickey" &&
          trusted !== undefined &&
          context.key.algo === trusted.type &&
          context.key.data.equals(trusted.getPublicSSH()) &&
          (context.signature === undefined ||
            trusted.verify(context.blob ?? Buffer.alloc(0), context.signature, context.hashAlgo))
        ) {
          return context.accept();
        }
        context.reject(["password", "publickey"]);
      })
      .on("ready", () => {
        client.on("session", (accept) => {
          accept().on("sftp", (acceptSftp) => {
            const sftp = acceptSftp();
            if (options.posixRename === true) offerPosixRename(sftp);
            sessions.add(sftp);
            sftp.on("close", () => sessions.delete(sftp));
            serve(
              sftp,
              root,
              (name) => hold(name),
              (name, path) => refuse(name, path),
              (path) => cut(path),
              () => {
                for (const socket of sockets) socket.destroy();
              },
            );
          });
        });
      })
      .on("error", () => undefined);
  });
  // Its own sockets, for `drop` and `silence`: ssh2 doesn't give a connection's.
  const sockets = new Set<Socket>();
  // Each answer goes at once: ssh2 writes one in parts, and Linux holds the second back for about
  // 40 ms (Nagle's algorithm), which made publish's SFTP tests outlast CI's limit (#3249).
  const server = createServer({ noDelay: true }, (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    ssh.injectSocket(socket);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as AddressInfo).port,
    /**
     * The host key the server presents, in SSH's wire form: `hostKeyFingerprint` in
     * `@webforge/publish` gives it as OpenSSH shows it, as test-utils can't import publish.
     */
    hostPublicKey: keys.parsed.getPublicSSH(),
    /** The site's folder on disk, as the SFTP user sees `/site`. */
    site: join(root, "site"),
    /** Drops every connection there is, as a lost network does. */
    drop() {
      for (const socket of sockets) socket.destroy();
    },
    /** Hears and answers nothing more on the connections there are, which stay open. */
    silence() {
      for (const socket of sockets) socket.pause();
    },
    /** Ends every SFTP session there is, its connection still open. */
    endSessions() {
      for (const sftp of sessions) sftp.end();
    },
    /** Has each request wait for what `next` gives for it; none does, without it. */
    hold(next: HoldRequest = () => undefined) {
      hold = next;
    },
    /** Refuses each request that `next` gives a refusal for; none, without it. */
    refuse(next: RefuseRequest = () => undefined) {
      refuse = next;
    },
    /** Cuts short each file sent that `next` gives a cut for; none, without it. */
    cut(next: CutWrite = () => undefined) {
      cut = next;
    },
    async stop() {
      this.drop();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}
