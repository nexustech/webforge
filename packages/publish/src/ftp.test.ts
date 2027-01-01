import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import type { Client } from "basic-ftp";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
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
  publisher: (password, limits) => ftpPublisher({ ...trusted, password, ...limits }),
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
        code: "too-large",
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

describe.each([
  { how: "LIST", mlsd: false },
  { how: "MLSD", mlsd: true },
])("asking a host that lists by $how about a file it won't remove (#3197)", ({ how, mlsd }) => {
  let asked: Awaited<ReturnType<typeof startFtpServer>>;
  beforeAll(async () => {
    asked = await startFtpServer({ user: "baker", password: "test-only-password", mlsd });
  });
  afterAll(async () => {
    await asked?.stop();
  });
  const at = (path: string) => join(asked.site, path);
  const remove = (path: string) => rmSync(at(path), { recursive: true, force: true });
  const HOME = { "index.html": "<p>Home</p>" };
  const OLD = { ...HOME, "about.html": "about", "old.html": "old", "assets/old.css": "old" };

  /**
   * Publishes {@link OLD}, has `meanwhile` change the folder by hand, then publishes the home page
   * alone to a host that refuses every removal, and what `refuse` says: how that ended, and each
   * question the host was asked.
   */
  const publishOver = async (
    refuse: Parameters<typeof asked.refuse>[0],
    meanwhile: () => void = () => undefined,
    redirectRules = false,
  ) => {
    const dest = { ...destination("ftp"), port: asked.port, redirectRules };
    const publishAll = async (files: Record<string, string>) => {
      let last: PublishEvent | undefined;
      const signal = AbortSignal.timeout(30_000);
      for await (const event of ftpPublisher(trusted).publish(build(files), dest, signal)) {
        last = event;
      }
      return last;
    };
    await publishAll(OLD);
    meanwhile();
    const questions: string[] = [];
    asked.refuse((command, path) => {
      if (/^(SIZE|LIST|MLSD)$/.test(command)) questions.push(`${command} ${path}`);
      return refuse?.(command, path) || command === "DELE";
    });
    onTestFinished(() => asked.refuse());
    const ended = await publishAll(HOME).catch((error: unknown) => error);
    // In no order that's promised: a file refused before comes after the rest.
    const { refused = [] } = ended as { readonly refused?: readonly string[] };
    return { ended, refused: [...refused].sort(), questions };
  };

  it("believes the file's SIZE, listing nothing", async () => {
    const { ended, refused, questions } = await publishOver(undefined);

    expect(ended).toMatchObject({ removed: 0 });
    expect(refused).toEqual(["about.html", "assets/old.css", "old.html"]);
    expect(questions.sort()).toEqual([
      "SIZE /site/about.html",
      "SIZE /site/assets/old.css",
      "SIZE /site/old.html",
    ]);
  });

  const noSize = (command: string) => command === "SIZE" && "502 Not here";

  it("lists each folder once where there's no SIZE", async () => {
    const { ended, refused, questions } = await publishOver(noSize, () => remove("old.html"));

    expect(ended).toMatchObject({ removed: 1 });
    expect(refused).toEqual(["about.html", "assets/old.css"]);
    expect(questions.filter((question) => !question.startsWith("SIZE"))).toEqual([
      `${how} /site`,
      `${how} /site/assets`,
    ]);
  });

  it("takes a folder by the file's name for no file", async () => {
    const { ended, refused } = await publishOver(noSize, () => {
      remove("about.html");
      mkdirSync(at("about.html"));
      onTestFinished(() => remove("about.html"));
    });

    expect(ended).toMatchObject({ removed: 1 });
    expect(refused).toEqual(["assets/old.css", "old.html"]);
  });

  it("looks for the folder above when the host won't list the file's", async () => {
    const locked = (command: string, path: string) =>
      noSize(command) || (/^(LIST|MLSD)$/.test(command) && path === "/site/assets");
    const there = await publishOver(locked, () => {
      remove("about.html");
      remove("old.html");
    });
    expect(there.ended).toMatchObject({ removed: 2 });
    expect(there.refused).toEqual(["assets/old.css"]);

    const gone = await publishOver(locked, () => remove("assets"));
    expect(gone.ended).toMatchObject({ removed: 1 });
    expect(gone.refused).toEqual(["about.html", "old.html"]);
  });

  it("keeps a file it can't be told about, gone or not", async () => {
    const { ended, refused } = await publishOver(
      (command) => /^(SIZE|LIST|MLSD)$/.test(command),
      () => remove("old.html"),
    );

    expect(ended).toMatchObject({ removed: 0 });
    expect(refused).toEqual(["about.html", "assets/old.css", "old.html"]);
  });

  /** A `.htaccess` with nothing but the app's own lines, so the next publish removes it. */
  const ownRules = () => {
    const block = "# BEGIN Webforge redirects\nRewriteEngine On\n# END Webforge redirects\n";
    writeFileSync(at(".htaccess"), block);
    onTestFinished(() => remove(".htaccess"));
  };

  it("doesn't take a hidden file for gone when it isn't in a list", async () => {
    const { ended } = await publishOver(noSize, ownRules, true);

    expect(ended).toMatchObject({ code: "rules-refused" });
  });

  it.each(["DELE", "SIZE", how])("stops when the host is closing, at %s", async (command) => {
    const closing = (each: string) =>
      each === command ? "421 Closing" : command === how && noSize(each);
    // The library doesn't always say that it was the network.
    const code = expect.stringMatching(/^(network|failed)$/);

    const { ended } = await publishOver(closing);
    expect(ended).toMatchObject({ name: "PublishError", code, partWay: true });
    // Never that it refused its .htaccess, asked about first.
    const { ended: rules } = await publishOver(closing, ownRules, true);
    expect(rules).toMatchObject({ name: "PublishError", code });
  });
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

  // Only the test's own limit ends it, and that's a long one: the bytes never stop, but a busy
  // computer moves them slowly, 30 seconds and more for these (#2968).
  it("tells that it's moving as its bytes go, and arrives whole", {
    timeout: scaledTestTimeout(180_000),
  }, async () => {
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
      new AbortController().signal,
      movedOn,
    )) {
      if (event.type === "uploading") count = told;
    }

    expect(holds).toEqual([]);
    expect(readFileSync(join(holding.site, "large.pdf")).equals(large)).toBe(true);
  });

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
