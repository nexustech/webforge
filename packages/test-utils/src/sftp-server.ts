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
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, normalize, sep } from "node:path";
import ssh2, { type Attributes, type Connection, type SFTPWrapper } from "ssh2";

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

/**
 * Serves SFTP requests on `sftp` from the folder `root`, just what Test Connection and a publish
 * use (4.3, 4.5): like a plain SFTP v3 server, a rename won't replace a file, and no extensions
 * are offered. Nothing above `root` is reached, and a request it can't answer fails, never throws.
 */
function serve(sftp: SFTPWrapper, root: string): void {
  const local = (path: string) => {
    const relative = normalize(path).replace(/^[/\\]+/, "");
    if (relative.split(sep).includes("..")) throw new Error("Outside the server's folder");
    return join(root, relative);
  };
  const files = new Map<number, number>();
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
    .on("EXTENDED", (reqId) => sftp.status(reqId, STATUS_CODE.OP_UNSUPPORTED));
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
}) {
  const allowed = options.publicKey === undefined ? undefined : utils.parseKey(options.publicKey);
  const trusted = allowed === undefined || allowed instanceof Error ? undefined : allowed;
  const root = mkdtempSync(join(tmpdir(), "webforge-sftp-"));
  mkdirSync(join(root, "site"));
  const keys = readableKeyPair();
  const clients = new Set<Connection>();
  const sessions = new Set<SFTPWrapper>();
  const server = new Server({ hostKeys: [keys.private] }, (client) => {
    clients.add(client);
    client
      .on("close", () => clients.delete(client))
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
            sessions.add(sftp);
            sftp.on("close", () => sessions.delete(sftp));
            serve(sftp, root);
          });
        });
      })
      .on("error", () => undefined);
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
      for (const client of clients) client.end();
    },
    /** Answers nothing more on the connections there are, which stay open. */
    silence() {
      for (const sftp of sessions) {
        // Its requests are the events in capitals; one nobody listens for is refused, not left.
        for (const request of sftp.eventNames()) {
          if (typeof request !== "string" || !/^[A-Z]+$/.test(request)) continue;
          sftp.removeAllListeners(request);
          sftp.on(request, () => undefined);
        }
      }
    },
    async stop() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}
