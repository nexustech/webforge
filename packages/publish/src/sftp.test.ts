import { generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readableKeyPair, startSftpServer } from "@webforge/test-utils/sftp";
import { sourcesMatching } from "@webforge/test-utils/sources";
import ssh2 from "ssh2";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { RULES_COPY } from "./codes.js";
import { describeRulesContract } from "./host-rules-contract.test-helper.js";
import type { BuildOutput, PublishEvent } from "./publisher.js";
import { describePublisherContract } from "./publisher-contract.test-helper.js";
import { MANIFEST_FILE } from "./remote-folder.js";
import {
  describePrivateKey,
  hostKeyFingerprint,
  readPrivateKey,
  readSftpHostKey,
  type SftpDestination,
  sftpPublisher,
} from "./sftp.js";

const bytes = (text: string) => new TextEncoder().encode(text);
const build = (files: Record<string, string>): BuildOutput => ({
  files: new Map(Object.entries(files).map(([path, content]) => [path, bytes(content)])),
});

let server: Awaited<ReturnType<typeof startSftpServer>>;
/** One whose rename replaces a file, as OpenSSH's does, which most hosts run. */
let openSsh: typeof server;
beforeAll(async () => {
  const signIn = { user: "baker", password: "test-only-password" };
  [server, openSsh] = await Promise.all([
    startSftpServer(signIn),
    startSftpServer({ ...signIn, posixRename: true }),
  ]);
});
afterAll(async () => {
  await Promise.all([server?.stop(), openSsh?.stop()]);
});

const destination = (at = server): SftpDestination => ({
  host: "127.0.0.1",
  port: at.port,
  user: "baker",
  folder: "/site",
  hostKey: hostKeyFingerprint(at.hostPublicKey),
  url: "https://bakery.example/",
  site: { projectId: "rosas-bakery", destinationId: "live" },
});
const options = { password: "test-only-password", timeoutMs: 10_000 };

async function publish(files: Record<string, string>, dest = destination()) {
  const events: PublishEvent[] = [];
  for await (const event of sftpPublisher(options).publish(
    build(files),
    dest,
    AbortSignal.timeout(30_000),
  )) {
    events.push(event);
  }
  return events;
}

/** Runs a publish to its end, giving the error it stopped with. */
async function failure(publishing: AsyncIterable<PublishEvent>) {
  try {
    for await (const _event of publishing) {
      // To the end.
    }
  } catch (error) {
    return error;
  }
  return undefined;
}

const _onHost = (path: string) => readFileSync(join(server.site, path), "utf8");

const site = {
  "index.html": "<p>Home</p>",
  "about.html": "<p>About</p>",
  "assets/css/site.css": "body {}",
};

for (const [host, serverOf] of [
  ["a plain SFTP server", () => server],
  ["OpenSSH's rename", () => openSsh],
] as const) {
  const under = () => ({
    publisher: (password: string, limits?: { quietMs?: number; maxReadBytes?: number }) =>
      sftpPublisher({ ...options, password, ...limits }),
    destination: () => destination(serverOf()),
    siteFolder: () => serverOf().site,
    server: serverOf,
    password: "test-only-password",
  });
  describePublisherContract<SftpDestination>(`sftpPublisher, with ${host}`, under);
  describeRulesContract<SftpDestination>(`sftpPublisher, with ${host}`, under);
}

// Each test talks to a real SSH server over the network stack, several publishes in some: more
// than a unit test's time, on a loaded CI runner especially.
describe("sftpPublisher (0.3)", () => {
  it("shows the host key to trust, without signing in", async () => {
    await expect(readSftpHostKey("127.0.0.1", server.port)).resolves.toBe(
      hostKeyFingerprint(server.hostPublicKey),
    );
  });

  it("tells that it's moving as one large file goes, which arrives whole (#2850)", async () => {
    // Not a whole number of pieces, and an empty file beside it.
    const large = randomBytes(1_000_000);
    const movedOn = vi.fn();
    /** The calls there had been as each file started. */
    const startedAt: Record<string, number> = {};
    for await (const event of sftpPublisher(options).publish(
      {
        files: new Map<string, Uint8Array>([
          ["large.pdf", large],
          ["last.txt", bytes("last")],
          ["empty.txt", new Uint8Array()],
        ]),
      },
      destination(),
      AbortSignal.timeout(30_000),
      movedOn,
    )) {
      if (event.type === "uploading") startedAt[event.path] = movedOn.mock.calls.length;
    }

    /** The calls while `path` went, until the next file started. */
    const during = (path: string) => {
      const from = startedAt[path] ?? Number.NaN;
      return Math.min(...Object.values(startedAt).filter((at) => at > from)) - from;
    };
    // All that an empty file takes, and its four pieces.
    expect(during("large.pdf") - during("empty.txt")).toBe(4);
    expect(readFileSync(join(server.site, "large.pdf")).equals(large)).toBe(true);
    expect(readFileSync(join(server.site, "empty.txt"))).toHaveLength(0);
  });

  it("ends when the host closes the session in a rename, its connection still open (#3177)", async () => {
    openSsh.hold((request) => {
      if (request !== "EXTENDED") return undefined;
      openSsh.endSessions();
      return new Promise(() => undefined);
    });
    try {
      const publishing = sftpPublisher(options).publish(
        build({ "index.html": `<p>${randomBytes(8).toString("hex")}</p>` }),
        destination(openSsh),
        AbortSignal.timeout(30_000),
      );
      expect(await failure(publishing)).toMatchObject({ code: "network" });
    } finally {
      openSsh.hold();
    }
  });

  it.each(["OPEN", "READ", "CLOSE"])(
    "ends when the connection drops in the %s of a file it reads (#3177)",
    async (reading) => {
      const htaccess = join(server.site, ".htaccess");
      writeFileSync(htaccess, "Options -Indexes\n");
      const publishing = (signal: AbortSignal, text: string) =>
        failure(
          sftpPublisher(options).publish(build({ "index.html": text }), destination(), signal),
        );
      const never = new Promise<never>(() => undefined);
      expect(await publishing(AbortSignal.timeout(30_000), "first")).toBeUndefined();
      try {
        // The list, the first file it reads, with a cancel in time.
        const controller = new AbortController();
        server.hold((request) => {
          if (request !== reading) return undefined;
          controller.abort();
          server.drop();
          return never;
        });
        const cancelled = await publishing(controller.signal, "second");
        expect(cancelled).toMatchObject({ code: "cancelled", partWay: false });

        // .htaccess, the one it reads once the list and the page are renamed into place. It doesn't
        // ask for the rules, so what fails here is passed over.
        let renamed = 0;
        server.hold((request) => {
          if (request === "RENAME") renamed += 1;
          if (renamed !== 2 || request !== reading) return undefined;
          server.drop();
          return never;
        });
        const dropped = await publishing(AbortSignal.timeout(30_000), "third");
        expect(renamed).toBe(2);
        expect(dropped).toMatchObject({ code: "network", partWay: true });
      } finally {
        server.hold();
        rmSync(htaccess);
      }
    },
  );

  it("says the host refused when it won't let a file be replaced (#3197)", async () => {
    await publish({ "index.html": "home", "about.html": "about" });
    // A host without OpenSSH's rename: the old file goes first, which it won't allow.
    server.refuse((request, path) => request === "REMOVE" && path === "/site/about.html");
    onTestFinished(() => server.refuse());

    await expect(publish({ "index.html": "home", "about.html": "new" })).rejects.toMatchObject({
      code: "rejected",
    });
  });

  it("passes over an .htaccess it may not read with no rules for it, the setting on or off", async () => {
    const files = { "index.html": "home" };
    await publish(files);
    const htaccess = join(server.site, ".htaccess");
    writeFileSync(htaccess, "AuthType Basic");
    server.refuse((request, path) => request === "OPEN" && path === "/site/.htaccess");
    onTestFinished(() => {
      server.refuse();
      rmSync(htaccess, { force: true });
    });

    // With nothing to write in it, it's left alone (#3249).
    const asked = await publish(files, { ...destination(), redirectRules: true });
    expect(asked.at(-1)).toMatchObject({ type: "published" });
    expect((await publish(files)).at(-1)).toMatchObject({ type: "published" });
    expect(readFileSync(htaccess, "utf8")).toBe("AuthType Basic");
  });

  /**
   * Publishes with rules to write over an owner's `.htaccess`, once the site is there, the host
   * refusing what `refuse` says: how it failed, and what the file holds then.
   */
  const publishRules = async (refuse: Parameters<typeof server.refuse>[0], at = server) => {
    const files = { "index.html": "home" };
    await publish(files, destination(at));
    const htaccess = join(at.site, ".htaccess");
    writeFileSync(htaccess, "AuthType Basic\n");
    at.refuse(refuse);
    onTestFinished(() => {
      at.refuse();
      at.cut();
      for (const path of [htaccess, join(at.site, RULES_COPY)]) rmSync(path, { force: true });
    });
    const rules = { ...build(files), htaccess: "RewriteEngine On" };
    const dest = { ...destination(at), redirectRules: true };
    const error = await failure(
      sftpPublisher(options).publish(rules, dest, AbortSignal.timeout(30_000)),
    );
    return { error, held: readFileSync(htaccess, "utf8") };
  };

  it.each([
    { host: "a plain SFTP server", serverOf: () => server },
    { host: "OpenSSH's rename", serverOf: () => openSsh },
  ])("leaves an .htaccess the host won't say anything of, with $host (#3249)", async (each) => {
    const { error, held } = await publishRules(
      (request, path) => /^(OPEN|STAT)$/.test(request) && path === "/site/.htaccess",
      each.serverOf(),
    );

    expect(error).toMatchObject({ code: "rules-refused" });
    expect(held).toBe("AuthType Basic\n");
  });

  it.each([
    { what: "once it had opened it", from: 3, code: "rules-unfinished", held: "# B" },
    { what: "as it opened it", from: 2, code: "rules-refused", held: "AuthType Basic\n" },
  ])(
    "says what a write in place that failed $what left, when it can't read it again (#3249)",
    async ({ from, code, held }) => {
      let opened = 0;
      server.cut((path) => (path === "/site/.htaccess" ? { after: 3 } : undefined));

      // It's opened to be read, to be written, then to be read again.
      const ended = await publishRules((request, path) => {
        if (request === "OPEN" && path === "/site/.htaccess") opened += 1;
        return path === "/site/.htaccess" && request === "OPEN" && opened >= from;
      });

      expect(ended.error).toMatchObject({ code });
      expect(ended.held).toBe(held);
    },
  );

  it.each([
    { found: "no .htaccess", own: undefined },
    { found: "the owner's own", own: "AuthType Basic\n" },
  ])("publishes to a host that refuses every .ht* name, with $found (#3249)", async ({ own }) => {
    const htaccess = join(server.site, ".htaccess");
    const clear = () => {
      server.refuse();
      for (const path of [htaccess, join(server.site, MANIFEST_FILE)])
        rmSync(path, { force: true });
    };
    clear();
    onTestFinished(clear);
    if (own !== undefined) writeFileSync(htaccess, own);
    // It says the same of one that isn't there.
    server.refuse((_request, path) => /\/\.ht[^/]*$/.test(path));

    // The second removes an old page.
    for (const files of [{ "index.html": "home", "old.html": "old" }, { "index.html": "home" }]) {
      const events = await publish(files);
      expect(events.at(-1)).toMatchObject({ type: "published" });
    }
    expect(existsSync(join(server.site, "old.html"))).toBe(false);
    // With rules to write, it says the host refused, not that the file was being changed.
    const rules = { ...build({ "index.html": "home" }), htaccess: "RewriteEngine On" };
    const dest = { ...destination(server), redirectRules: true };
    const asked = sftpPublisher(options).publish(rules, dest, AbortSignal.timeout(30_000));
    expect(await failure(asked)).toMatchObject({ code: "rules-refused" });
    expect(existsSync(htaccess) ? readFileSync(htaccess, "utf8") : undefined).toBe(own);
  });

  it("sends each request at once, none held back until the last is acknowledged (#3249)", async () => {
    const atOnce = vi.spyOn(ssh2.Client.prototype, "setNoDelay");
    onTestFinished(() => atOnce.mockRestore());
    await publish({ "index.html": "home" });
    expect(atOnce).toHaveBeenCalledWith(true);
  });

  it("doesn't tell of each piece of a file it reads, which would hold a slow host's for ever", async () => {
    const files = { "index.html": "home" };
    await publish(files);
    const manifest = join(server.site, MANIFEST_FILE);
    /** How often it told that it moved, in a publish that reads a manifest `bytes` longer. */
    const toldOver = async (bytes: number) => {
      const movedOn = vi.fn();
      writeFileSync(manifest, readFileSync(manifest, "utf8").trim() + " ".repeat(bytes));
      const signal = AbortSignal.timeout(30_000);
      for await (const _ of sftpPublisher(options).publish(
        build(files),
        destination(),
        signal,
        movedOn,
      )) {
        // Each event, until it's published.
      }
      return movedOn.mock.calls.length;
    };

    expect(await toldOver(2_000_000)).toBe(await toldOver(0));
  });

  // Hosts answer a removal they can't make with either status, whatever the reason.
  it.each([
    { status: "failure", code: 4 },
    { status: "permission denied", code: 3 },
  ])(
    "tells a file it may not remove from one that's gone, on $status (#3197)",
    async ({ code }) => {
      const files = { "index.html": "home", "a.html": "a", "b.html": "b", "c.html": "c" };
      await publish(files);
      rmSync(join(server.site, "a.html"));
      server.refuse((request, path) => {
        // It won't say of one whether it's there.
        if (request === "REMOVE") return /\/[abc]\.html$/.test(path) && code;
        return request === "STAT" && path === "/site/c.html" && code;
      });
      try {
        const last = (await publish({ "index.html": "home" })).at(-1);
        expect(last).toMatchObject({ removed: 1, refused: ["c.html", "b.html"] });
        expect(last).toHaveProperty("nothingChanged", true);
      } finally {
        server.refuse();
      }
      expect((await publish({ "index.html": "home" })).at(-1)).toMatchObject({ removed: 2 });
    },
  );

  it("refuses a host whose key isn't the trusted one, before the password is sent", async () => {
    const impostor = {
      ...destination(),
      hostKey: "SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    };

    expect(await sftpPublisher(options).test(impostor)).toEqual({
      ok: false,
      code: "untrusted-host",
    });
    expect(
      await failure(
        sftpPublisher(options).publish(build(site), impostor, AbortSignal.timeout(30_000)),
      ),
    ).toMatchObject({
      code: "untrusted-host",
    });
  });
});

describe("signing in to SFTP with a private key (4.3)", () => {
  // A key the tests make, with a passphrase, as a host's control panel would have the person make.
  const key = readableKeyPair({ passphrase: "test-only-passphrase" });
  const other = readableKeyPair();
  let keyed: Awaited<ReturnType<typeof startSftpServer>>;
  beforeAll(async () => {
    keyed = await startSftpServer({
      user: "baker",
      password: "test-only-password",
      publicKey: key.public,
    });
  });
  afterAll(async () => {
    await keyed?.stop();
  });
  const dest = (): SftpDestination => ({
    ...destination(),
    port: keyed.port,
    hostKey: hostKeyFingerprint(keyed.hostPublicKey),
  });
  const signIn = { privateKey: key.private, passphrase: "test-only-passphrase", timeoutMs: 10_000 };

  it("tests and publishes with the key and its passphrase", async () => {
    expect(await sftpPublisher(signIn).test(dest())).toEqual({ ok: true });
    const events: PublishEvent[] = [];
    for await (const event of sftpPublisher(signIn).publish(
      build({ "index.html": "<p>Keyed</p>" }),
      dest(),
      AbortSignal.timeout(30_000),
    )) {
      events.push(event);
    }
    expect(events.at(-1)).toMatchObject({ type: "published" });
    expect(readFileSync(join(keyed.site, "index.html"), "utf8")).toBe("<p>Keyed</p>");
  });

  it("tells a key it can't open from one the host refuses", async () => {
    // Without its passphrase, or with a wrong one, or not a key: nothing is sent to the host.
    for (const passphrase of [undefined, "wrong"]) {
      expect(
        await sftpPublisher({
          privateKey: key.private,
          ...(passphrase === undefined ? {} : { passphrase }),
          timeoutMs: 10_000,
        }).test(dest()),
      ).toEqual({ ok: false, code: "bad-key" });
    }
    expect(readPrivateKey("not a key")).toEqual({ ok: false, code: "bad-key" });
    expect(readPrivateKey(key.public)).toEqual({ ok: false, code: "bad-key" });
    expect(readPrivateKey(key.private, "test-only-passphrase")).toEqual({ ok: true });
    expect(describePrivateKey(key.public)).toBe("not-a-key");
    expect(describePrivateKey("not a key")).toBe("not-a-key");
    // A key the host doesn't have for this user.
    expect(
      await sftpPublisher({ privateKey: other.private, timeoutMs: 10_000 }).test(dest()),
    ).toEqual({
      ok: false,
      code: "unauthorized",
    });
  });

  it("never puts the key or its passphrase in an error", async () => {
    const caught = await failure(
      sftpPublisher({
        privateKey: key.private,
        passphrase: "wrong-passphrase",
        timeoutMs: 10_000,
      }).publish(build(site), dest(), AbortSignal.timeout(30_000)),
    );

    expect(caught).toMatchObject({ code: "bad-key" });
    expect(String((caught as Error).message)).not.toContain("wrong-passphrase");
    expect(String((caught as Error).message)).not.toContain("PRIVATE KEY");
  });
});

describe("what a key file holds, by its format's own marker (4.3, review)", () => {
  /** An RSA or EC key in PEM, as OpenSSL writes it, encrypted when given a passphrase. */
  const locking = (passphrase?: string) =>
    passphrase === undefined ? {} : { cipher: "aes-256-cbc", passphrase };
  const pem = (type: "rsa" | "ec", format: "pkcs1" | "sec1" | "pkcs8", passphrase?: string) =>
    type === "rsa"
      ? generateKeyPairSync("rsa", {
          modulusLength: 2048,
          publicKeyEncoding: { type: "spki", format: "pem" },
          privateKeyEncoding: {
            type: format === "pkcs8" ? "pkcs8" : "pkcs1",
            format: "pem",
            ...locking(passphrase),
          },
        }).privateKey
      : generateKeyPairSync("ec", {
          namedCurve: "prime256v1",
          publicKeyEncoding: { type: "spki", format: "pem" },
          privateKeyEncoding: { type: "sec1", format: "pem", ...locking(passphrase) },
        }).privateKey;

  it("reads an OpenSSH key's cipher, encrypted or not", () => {
    const locked = readableKeyPair({ passphrase: "test-only-passphrase" });
    expect(describePrivateKey(locked.private)).toBe("encrypted");
    expect(describePrivateKey(readableKeyPair().private)).toBe("key");
  });

  it("reads a PEM key's Proc-Type header, encrypted or not", () => {
    expect(describePrivateKey(pem("rsa", "pkcs1", "test-only-passphrase"))).toBe("encrypted");
    expect(describePrivateKey(pem("rsa", "pkcs1"))).toBe("key");
    expect(describePrivateKey(pem("ec", "sec1", "test-only-passphrase"))).toBe("encrypted");
    expect(describePrivateKey(pem("ec", "sec1"))).toBe("key");
  });

  it("reads a PuTTY key's Encryption line", () => {
    const putty = "PuTTY-User-Key-File-3: ssh-ed25519\nEncryption: aes256-cbc\nComment: rosa\n";
    expect(describePrivateKey(putty)).toBe("encrypted");
  });

  it("says a PKCS#8 key, which SFTP sign-in can't read, is in a format it can't use", () => {
    expect(describePrivateKey(pem("rsa", "pkcs8"))).toBe("unsupported");
    expect(describePrivateKey(pem("rsa", "pkcs8", "test-only-passphrase"))).toBe("unsupported");
  });
});

describe("the tests' key pairs (#588, #901)", () => {
  const passphrase = "test-only-passphrase";
  const good = readableKeyPair({ passphrase });

  /** The pair `readableKeyPair` gives when the first one made is `first`, and how many it made. */
  const made = (first: { private: string; public: string }) => {
    let calls = 0;
    const keys = readableKeyPair({
      passphrase,
      generate: () => {
        calls += 1;
        return calls === 1 ? first : good;
      },
    });
    return { keys, calls };
  };

  it("makes another when ssh2 can't read the public half it made", () => {
    const { keys, calls } = made({ ...good, public: "ssh-ed25519 AAAA" });
    expect(keys.private).toBe(good.private);
    expect(calls).toBe(2);
  });

  it("makes another when ssh2 can't read the private half with its passphrase", () => {
    const { keys, calls } = made({
      ...good,
      private: readableKeyPair({ passphrase: "other" }).private,
    });
    expect(keys.private).toBe(good.private);
    expect(calls).toBe(2);
  });

  it("makes a pair ssh2 reads, locked with the passphrase or not locked", () => {
    expect(readPrivateKey(good.private, passphrase)).toEqual({ ok: true });
    expect(readPrivateKey(good.private)).toEqual({ ok: false, code: "bad-key" });
    expect(readPrivateKey(readableKeyPair().private)).toEqual({ ok: true });
  });

  it("gives up after a few tries, with ssh2's reason", () => {
    const unlocked = readableKeyPair();
    const unreadable = () => ({ ...unlocked, public: "ssh-ed25519 AAAA" });
    expect(() => readableKeyPair({ generate: unreadable })).toThrow(/Malformed OpenSSH public key/);
  });

  it("is where every test's ed25519 key comes from (#1100)", () => {
    // ssh2 makes a malformed one about 1 in 250 times; only `readableKeyPair` makes another.
    const root = fileURLToPath(new URL("../../../", import.meta.url));
    // Where tests use ssh2: this package, the E2E suite and test-utils' SFTP server (#1977),
    // found with one `git grep` (#1566): reading the E2E folder file by file ran past the limit.
    const made = sourcesMatching(root, `generateKeyPairSync\\([[:space:]]*["']ed25519`, [
      "packages/publish/src",
      "e2e",
      "packages/test-utils/src",
    ])
      .map((file) => file.path)
      .filter((path) => path.endsWith(".ts"));

    expect(made).toEqual(["packages/test-utils/src/sftp-server.ts"]);
  });
});
