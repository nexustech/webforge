import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProgressInfo } from "basic-ftp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type FtpDestination, ftpPublisher, tellTransfers } from "./ftp.js";
import { startFtpServer, TEST_TLS } from "./ftp-server.test-helper.js";
import type { BuildOutput, PublishEvent } from "./publisher.js";
import { describePublisherContract } from "./publisher-contract.test-helper.js";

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
  publisher: (password) => ftpPublisher({ ...trusted, password }),
  destination: () => destination(secure),
  siteFolder: () => server.site,
  password: "test-only-password",
}));

// Each test talks to a real FTP server over the network stack, several publishes in some: more
// than a unit test's time, on a loaded CI runner especially.
describe("ftpPublisher (0.3)", { timeout: 30_000 }, () => {
  it("publishes over plain FTP too", async () => {
    const events = await publish({ "index.html": "<p>Plain</p>" }, "ftp");

    expect(events.at(-1)).toMatchObject({ type: "published", uploaded: 1 });
    expect(onHost("index.html")).toBe("<p>Plain</p>");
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

describe("an FTPS destination on a host without FTPS (4.3)", { timeout: 30_000 }, () => {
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

describe("one large file sent slowly over FTP (#2850)", { timeout: 30_000 }, () => {
  let slow: Awaited<ReturnType<typeof startFtpServer>>;
  beforeAll(async () => {
    // 6 MB in about 3 seconds.
    slow = await startFtpServer({
      user: "baker",
      password: "test-only-password",
      bytesPerMs: 2_000,
    });
  });
  afterAll(async () => {
    await slow?.stop();
  });

  it("tells that it's moving as its bytes go, and arrives whole", async () => {
    const large = randomBytes(6_000_000);
    const movedOn = vi.fn();
    let before = 0;
    let after = 0;
    for await (const event of ftpPublisher(trusted).publish(
      { files: new Map([["large.pdf", large]]) },
      { ...destination(secure), port: slow.port },
      AbortSignal.timeout(30_000),
      movedOn,
    )) {
      if (event.type === "uploading") before = movedOn.mock.calls.length;
      if (event.type === "published") after = movedOn.mock.calls.length;
    }

    // It looks twice a second: given whole, all its bytes would count as sent at once.
    expect(after - before).toBeGreaterThanOrEqual(4);
    expect(readFileSync(join(slow.site, "large.pdf")).equals(large)).toBe(true);
  });

  it("tells nothing while no more bytes go", () => {
    let report: ((info: ProgressInfo) => void) | undefined;
    const movedOn = vi.fn();
    tellTransfers({ trackProgress: (handler) => (report = handler) }, movedOn);
    for (const bytesOverall of [0, 100, 100, 100, 250, 250]) {
      report?.({ name: "large.pdf", type: "upload", bytes: 0, bytesOverall });
    }
    expect(movedOn).toHaveBeenCalledTimes(2);
  });
});

describe("an FTPS host too busy to answer (4.3)", { timeout: 30_000 }, () => {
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
