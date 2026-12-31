import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Client } from "basic-ftp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type FtpDestination, ftpPublisher, tellTransfers } from "./ftp.js";
import { startFtpServer, TEST_TLS } from "./ftp-server.test-helper.js";
import type { BuildOutput, PublishEvent } from "./publisher.js";
import { describePublisherContract } from "./publisher-contract.test-helper.js";
import { MANIFEST_FILE } from "./remote-folder.js";

const bytes = (text: string) => new TextEncoder().encode(text);
const build = (files: Record<string, string>): BuildOutput => ({
  files: new Map(Object.entries(files).map(([path, content]) => [path, bytes(content)])),
});

let server: Awaited<ReturnType<typeof startFtpServer>>;
beforeAll(async () => {
  server = await startFtpServer({ user: "baker", password: "test-only-password" });
});
afterAll(async () => {
  await server?.stop();
});

/** FTPS where openssl could make the test certificate, plain FTP where it couldn't. */
const secure: FtpDestination["protocol"] = TEST_TLS === undefined ? "ftp" : "ftps";

const destination = (protocol: FtpDestination["protocol"]): FtpDestination => ({
  protocol,
  host: "127.0.0.1",
  port: server.port,
  user: "baker",
  folder: "/site",
  url: "https://bakery.example/",
  site: { projectId: "rosas-bakery", destinationId: "live" },
});
/** FTPS trusting the test certificate, as a host's real certificate is trusted. */
const trusted = {
  password: "test-only-password",
  tls: { ca: TEST_TLS?.cert ?? "" },
  timeoutMs: 10_000,
};

async function publish(files: Record<string, string>, protocol = secure) {
  const events: PublishEvent[] = [];
  for await (const event of ftpPublisher(trusted).publish(
    build(files),
    destination(protocol),
    AbortSignal.timeout(30_000),
  )) {
    events.push(event);
  }
  return events;
}

const onHost = (path: string) => readFileSync(join(server.site, path), "utf8");

const _site = {
  "index.html": "<p>Home</p>",
  "about.html": "<p>About</p>",
  "assets/css/site.css": "body {}",
};

describePublisherContract<FtpDestination>("ftpPublisher, over FTPS where it can", () => ({
  publisher: (password, quietMs) =>
    ftpPublisher({ ...trusted, password, ...(quietMs === undefined ? {} : { quietMs }) }),
  destination: () => destination(secure),
  siteFolder: () => server.site,
  server: () => server,
  password: "test-only-password",
}));

// Each test talks to a real FTP server over the network stack, several publishes in some: more
// than a unit test's time, on a loaded CI runner especially.
describe("ftpPublisher (0.3)", () => {
  it("publishes over plain FTP too", async () => {
    const events = await publish({ "index.html": "<p>Plain</p>" }, "ftp");

    expect(events.at(-1)).toMatchObject({ type: "published", uploaded: 1 });
    expect(onHost("index.html")).toBe("<p>Plain</p>");
  });

  it("fails when the host's manifest is too large to be one, sending nothing (#2850)", async () => {
    writeFileSync(join(server.site, MANIFEST_FILE), Buffer.alloc(33 * 1024 * 1024));
    try {
      await expect(publish({ "too-late.html": "<p>Late</p>" })).rejects.toMatchObject({
        code: "failed",
        message: "The host's file is too large to read",
      });
      expect(existsSync(join(server.site, "too-late.html"))).toBe(false);
    } finally {
      rmSync(join(server.site, MANIFEST_FILE));
    }
  });

  it.skipIf(TEST_TLS === undefined)(
    "refuses an FTPS certificate the computer doesn't trust, before signing in",
    async () => {
      const untrusted = ftpPublisher({ password: "test-only-password", timeoutMs: 10_000 });

      expect(await untrusted.test(destination(secure))).toEqual({
        ok: false,
        code: "untrusted-host",
      });
    },
  );
});

describe("an FTPS destination on a host without FTPS (4.3)", () => {
  let plain: Awaited<ReturnType<typeof startFtpServer>>;
  beforeAll(async () => {
    plain = await startFtpServer({ user: "baker", password: "test-only-password", tls: false });
  });
  afterAll(async () => {
    await plain?.stop();
  });

  it("says the host doesn't offer encryption, before the password is sent, so plain FTP can be offered", async () => {
    const dest = { ...destination("ftps"), port: plain.port };

    expect(await ftpPublisher(trusted).test(dest)).toEqual({ ok: false, code: "no-encryption" });
    // A wrong password gives the same answer: the host never saw it.
    expect(await ftpPublisher({ ...trusted, password: "wrong" }).test(dest)).toEqual({
      ok: false,
      code: "no-encryption",
    });
    expect(await ftpPublisher(trusted).test({ ...dest, protocol: "ftp" })).toEqual({ ok: true });
  });
});

describe("one large file sent over FTP (#2850)", () => {
  let holding: Awaited<ReturnType<typeof startFtpServer>>;
  /** What the server waits for once it has taken so many bytes of a file. */
  let onTaken: (bytes: number) => Promise<void> = async () => undefined;
  beforeAll(async () => {
    holding = await startFtpServer({
      user: "baker",
      password: "test-only-password",
      onTaken: (bytes) => onTaken(bytes),
    });
  });
  afterAll(async () => {
    await holding?.stop();
  });

  // Quarantined on Windows (#2968): it ran out of the 20 seconds it had then, once, in a full
  // local run.
  it.skipIf(process.platform === "win32")(
    "tells that it's moving as its bytes go, and arrives whole",
    async () => {
      const MB = 1_000_000;
      // More between the two holds than the connection's own buffers can take in (about 10 MB).
      const large = randomBytes(32 * MB);
      let told = 0;
      let wake = () => {};
      const movedOn = () => {
        told += 1;
        wake();
      };
      /** Settles once it has told of more than `count`; never, if it doesn't. */
      const toldMoreThan = async (count: number) => {
        while (told <= count) {
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
        }
      };
      // The server takes 1 MB, then no more until that has been told of, and the same at 24 MB. Given
      // whole, every byte would count as sent at the first, and the second would never be told of.
      let count = 0;
      const holds = [1 * MB, 24 * MB];
      onTaken = async (bytes) => {
        const next = holds[0];
        if (next === undefined || bytes < next) return;
        holds.shift();
        await toldMoreThan(count);
        count = told;
      };

      for await (const event of ftpPublisher(trusted).publish(
        { files: new Map([["large.pdf", large]]) },
        { ...destination(secure), port: holding.port },
        AbortSignal.timeout(30_000),
        movedOn,
      )) {
        if (event.type === "uploading") count = told;
      }

      expect(holds).toEqual([]);
      expect(readFileSync(join(holding.site, "large.pdf")).equals(large)).toBe(true);
    },
  );

  it("tells nothing while no more bytes go", () => {
    let report: Parameters<Client["trackProgress"]>[0];
    const movedOn = vi.fn();
    tellTransfers({ trackProgress: (handler) => (report = handler) }, movedOn);
    for (const bytesOverall of [0, 100, 100, 100, 250, 250]) {
      report?.({ name: "large.pdf", type: "upload", bytes: 0, bytesOverall });
    }
    expect(movedOn).toHaveBeenCalledTimes(2);

    // Nor for what the host sends, however much: it could go on for ever.
    report?.({ name: MANIFEST_FILE, type: "download", bytes: 0, bytesOverall: 900 });
    report?.({ name: "large.pdf", type: "upload", bytes: 0, bytesOverall: 900 });
    expect(movedOn).toHaveBeenCalledTimes(2);
  });
});

describe("an FTPS host too busy to answer (4.3)", () => {
  let busy: Awaited<ReturnType<typeof startFtpServer>>;
  beforeAll(async () => {
    busy = await startFtpServer({
      user: "baker",
      password: "test-only-password",
      busy: "421 Too many connections",
    });
  });
  afterAll(async () => {
    await busy?.stop();
  });

  it("says it couldn't be reached, not that it has no FTPS", async () => {
    const dest = { ...destination("ftps"), port: busy.port };

    expect(await ftpPublisher(trusted).test(dest)).toEqual({ ok: false, code: "network" });
  });
});
