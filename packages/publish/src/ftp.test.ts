import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import type { Client } from "basic-ftp";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { OLD_RULES_COPY, RULES_COPY } from "./codes.js";
import { type FtpDestination, ftpPublisher, tellTransfers } from "./ftp.js";
import { startFtpServer, TEST_TLS } from "./ftp-server.test-helper.js";
import { describeRulesContract } from "./host-rules-contract.test-helper.js";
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

const destination = (protocol = secure): FtpDestination => ({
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

async function publish(files: Record<string, string>, dest = destination()) {
  const events: PublishEvent[] = [];
  for await (const event of ftpPublisher(trusted).publish(
    build(files),
    dest,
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

const under = () => ({
  publisher: (password: string, limits?: { quietMs?: number; maxReadBytes?: number }) =>
    ftpPublisher({ ...trusted, password, ...limits }),
  destination: () => destination(secure),
  siteFolder: () => server.site,
  server: () => server,
  password: "test-only-password",
});
describePublisherContract<FtpDestination>("ftpPublisher, over FTPS where it can", under);
describeRulesContract<FtpDestination>("ftpPublisher, over FTPS where it can", under);

// Each test talks to a real FTP server over the network stack, several publishes in some: more
// than a unit test's time, on a loaded CI runner especially.
describe("ftpPublisher (0.3)", () => {
  it("publishes over plain FTP too", async () => {
    const events = await publish({ "index.html": "<p>Plain</p>" }, destination("ftp"));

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
    asked.refuse();
    await publish(OLD, dest);
    meanwhile();
    const questions: string[] = [];
    asked.refuse((command, path) => {
      if (/^(SIZE|LIST|MLSD)$/.test(command)) questions.push(`${command} ${path}`);
      return refuse?.(command, path) || command === "DELE";
    });
    onTestFinished(() => asked.refuse());
    const ended = await publish(HOME, dest).then(
      (events) => events.at(-1),
      (error: unknown) => error,
    );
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

describe("asking an FTP host about a file it won't give (#3249)", () => {
  const signIn = { user: "baker", password: "test-only-password" };
  let hides: Awaited<ReturnType<typeof startFtpServer>>;
  let lists: typeof hides;
  beforeAll(async () => {
    [hides, lists] = await Promise.all([
      startFtpServer(signIn),
      startFtpServer({ ...signIn, listsHidden: true }),
    ]);
  });
  afterAll(async () => {
    await Promise.all([hides?.stop(), lists?.stop()]);
  });
  const FILES = { "index.html": "<p>Home</p>" };
  const RULES = "RewriteEngine On";
  const OWN = "AuthType Basic\n";
  const HTACCESS = "/site/.htaccess";

  /**
   * Publishes to `host`, its `.htaccess` holding `htaccess` or missing, with rules to write in it,
   * the host refusing what `refuse` says: what it ended with, and the file and its copy then.
   */
  const publishRules = async (
    host: typeof hides,
    htaccess: string | undefined,
    refuse: Parameters<typeof host.refuse>[0],
  ) => {
    const at = (path: string) => join(host.site, path);
    const held = (path: string) =>
      existsSync(at(path)) ? readFileSync(at(path), "utf8") : undefined;
    for (const path of [".htaccess", RULES_COPY, MANIFEST_FILE]) rmSync(at(path), { force: true });
    if (htaccess !== undefined) writeFileSync(at(".htaccess"), htaccess);
    host.refuse(refuse);
    onTestFinished(() => host.refuse());
    const publishing = ftpPublisher(trusted).publish(
      { ...build(FILES), htaccess: RULES },
      { ...destination("ftp"), port: host.port, redirectRules: true },
      AbortSignal.timeout(30_000),
    );
    let ended: unknown;
    try {
      for await (const event of publishing) ended = event;
    } catch (error) {
      ended = error;
    }
    return { ended, htaccess: held(".htaccess"), copy: held(RULES_COPY) };
  };
  const noSize = (command: string) => command === "SIZE" && "502 Not here";
  const unread = (command: string, path: string) => command === "RETR" && path === HTACCESS;

  it.each([
    { by: "its size", hidden: false, without: () => false },
    { by: "a listing", hidden: true, without: noSize },
    { by: "a rename it could start", hidden: false, without: noSize },
  ])("knows by $by that .htaccess is there, and leaves it", async ({ hidden, without }) => {
    const { ended, htaccess, copy } = await publishRules(
      hidden ? lists : hides,
      OWN,
      (command, path) =>
        unread(command, path) ||
        without(command) ||
        (hidden && command === "RNFR" && path === HTACCESS),
    );

    expect(ended).toMatchObject({ code: "rules-refused" });
    expect(htaccess).toBe(OWN);
    expect(copy).toBeUndefined();
  });

  it.each([
    { host: "one that answers SIZE", refuse: () => false },
    { host: "one without SIZE, that lists no hidden names", refuse: noSize },
  ])("writes one where there's none, on $host", async ({ refuse }) => {
    const { ended, htaccess } = await publishRules(hides, undefined, refuse);

    expect(ended).toMatchObject({ type: "published", uploaded: 1 });
    expect(htaccess).toContain(RULES);
  });

  it.each([
    { what: "starts a rename of any name", reply: "350 Ready" },
    { what: "has no answer to that", reply: "502 Not here" },
  ])("doesn't write one unsure, on a host that $what", async ({ reply }) => {
    const { ended, htaccess } = await publishRules(
      hides,
      undefined,
      // Only a question is refused: a rename of a file just sent works.
      (command, path) =>
        noSize(command) ||
        (command === "RNFR" && /\.htaccess(\.webforge-none)?$/.test(path) && reply),
    );

    expect(ended).toMatchObject({ code: "rules-refused" });
    expect(htaccess).toBeUndefined();
    // Its list, no surer, was taken for none: the page was sent.
    expect(existsSync(join(hides.site, "index.html"))).toBe(true);
  });

  it("stops when the host is closing as it's asked", async () => {
    const { ended } = await publishRules(
      hides,
      undefined,
      (command, path) =>
        noSize(command) || (command === "RNFR" && path === HTACCESS && "421 Closing"),
    );

    expect(ended).toMatchObject({ code: "network" });
  });

  it.each([
    { reply: "451 Local error", code: "rules-unfinished", kept: true },
    { reply: "553 Not allowed", code: "rules-refused", kept: false },
  ])("takes '$reply' to writing in place for $code, when it can't read it again", async (each) => {
    let sent = false;
    const { ended, htaccess, copy } = await publishRules(hides, OWN, (command, path) => {
      if (command === "RNTO" && path === HTACCESS) return true;
      if (path !== HTACCESS) return false;
      if (command === "STOR") {
        sent = true;
        return each.reply;
      }
      return command === "RETR" && sent;
    });

    expect(ended).toMatchObject({ code: each.code, partWay: true });
    expect(htaccess).toBe(OWN);
    expect(copy !== undefined).toBe(each.kept);
  });

  it("keeps the copy when the host fails for good after its go-ahead, and can't read it again", async () => {
    let sent = false;
    hides.cut((path) => {
      if (path !== HTACCESS) return undefined;
      sent = true;
      return { after: 10 };
    });
    onTestFinished(() => hides.cut());
    const { ended, htaccess, copy } = await publishRules(
      hides,
      OWN,
      (command, path) => path === HTACCESS && (command === "RNTO" || (command === "RETR" && sent)),
    );

    // It ends in 552, as a refusal might that had touched nothing.
    expect(ended).toMatchObject({ code: "rules-unfinished", partWay: true });
    expect(htaccess).toBe("# BEGIN We");
    expect(copy).toContain(OWN);
  });

  const withRules = [true, false];
  /** Publishes over what `left` has beside the site, its list saying a publish stopped. */
  const publishOverLeft = async (
    left: Readonly<Record<string, string>>,
    redirectRules: boolean,
    refuse: Parameters<typeof hides.refuse>[0],
  ) => {
    const at = (path: string) => join(hides.site, path);
    const paths = [".htaccess", RULES_COPY, OLD_RULES_COPY];
    const clear = () => {
      hides.refuse();
      for (const path of [...paths, MANIFEST_FILE]) rmSync(at(path), { force: true });
    };
    clear();
    onTestFinished(clear);
    for (const [path, text] of Object.entries(left)) writeFileSync(at(path), text);
    hides.refuse(refuse);
    let ended: unknown;
    try {
      const dest = { ...destination("ftp"), port: hides.port, redirectRules };
      const output = { ...build(FILES), htaccess: RULES };
      const signal = AbortSignal.timeout(30_000);
      for await (const event of ftpPublisher(trusted).publish(output, dest, signal)) ended = event;
    } catch (error) {
      ended = error;
    }
    const held = Object.fromEntries(
      paths
        .filter((path) => existsSync(at(path)))
        .map((path) => [path, readFileSync(at(path), "utf8")]),
    );
    return { ended, held };
  };
  const WHOLE = `# BEGIN Webforge redirects\n${RULES}\n# END Webforge redirects\n\n${OWN}`;
  const CUT = { ".htaccess": WHOLE.slice(0, 10), [RULES_COPY]: WHOLE };

  it.each(
    withRules.flatMap((on) => [
      { on, reply: "451 Local error", code: "network" },
      { on, reply: "426 Transfer aborted", code: "network" },
      { on, reply: "553 Not allowed", code: "rules-unfinished" },
    ]),
  )(
    "never calls a cut .htaccess live when its copy answers '$reply' (redirects: $on)",
    async (each) => {
      const { ended, held } = await publishOverLeft(
        CUT,
        each.on,
        (command, path) => command === "RETR" && path === `/site/${RULES_COPY}` && each.reply,
      );

      expect(ended).toMatchObject({ name: "PublishError", code: each.code });
      expect(held).toEqual(CUT);
    },
  );

  it.each(
    ["451 Local error", "426 Transfer aborted"].flatMap((reply) =>
      withRules.map((on) => ({ on, reply })),
    ),
  )(
    "passes over '$reply' to reading .htaccess only when its list says nothing was left, and redirects are off (on: $on)",
    async ({ on, reply }) => {
      const own = { ".htaccess": OWN };
      await publishOverLeft(own, false, undefined);
      const list = readFileSync(join(hides.site, MANIFEST_FILE), "utf8");
      expect(JSON.parse(list).rulesSettled).toBe(true);
      const fails = (command: string, path: string) =>
        command === "RETR" && path === HTACCESS && reply;

      const settled = await publishOverLeft({ ...own, [MANIFEST_FILE]: list }, on, fails);
      expect(settled.ended).toMatchObject(on ? { code: "network" } : { type: "published" });
      expect(settled.held).toEqual(own);
      // Without that, there may be something to put right.
      const unsettled = await publishOverLeft(own, on, fails);
      expect(unsettled.ended).toMatchObject({ code: "network" });
    },
  );

  it.each(withRules.flatMap((on) => [RULES_COPY, OLD_RULES_COPY].map((path) => ({ on, path }))))(
    "says so of $path when the host won't say if .htaccess is there (redirects: $on)",
    async (each) => {
      const left = { [each.path]: WHOLE };
      const { ended, held } = await publishOverLeft(
        left,
        each.on,
        (command, path) =>
          noSize(command) ||
          (command === "RNFR" && /\.htaccess(\.webforge-none)?$/.test(path) && "502 Not here"),
      );

      const oldCopy = each.path === OLD_RULES_COPY;
      expect(ended).toMatchObject({ code: "rules-unfinished", oldCopy });
      expect(held).toEqual(left);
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
