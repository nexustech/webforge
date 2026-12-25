import { createSocket } from "node:dgram";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { isRunning } from "@webforge/test-utils";
import { crashReportFiles } from "../app-output.js";
import type { WebforgeApp } from "./launch.js";
import { drawOwn, ownComponent, trustSources } from "./own-components.js";
import { expect, test as fixture } from "./test.js";

// The hidden view that draws a site's own components (6.23, ADR 0028 points 2 and 3), with real
// ones: what a hostile component can reach from it, and what it costs the app. The compiler's check
// is no boundary, so these get past it (`globalThis["ev" + "al"]`).

const test = fixture.extend({
  launch: async ({ launch, folder }, use) => {
    await use({ ...launch, userDataDir: join(folder, "user-data") });
  },
});

const CARD = ownComponent("return <h2 id={useId()}>{title}<RichText value={blurb} /></h2>;");

/** The hidden views there are now: each one's address, process and window. */
const views = (app: WebforgeApp) =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .filter(({ webContents }) => webContents.getURL().startsWith("webforge-component:"))
      .map((window) => ({
        url: window.webContents.getURL(),
        pid: window.webContents.getOSProcessId(),
        visible: window.isVisible(),
        focused: window.isFocused(),
      })),
  );

test("draws a component with an element's values, in a hidden window of its own", async ({
  app,
  page,
  folder,
}, info) => {
  expect(await drawOwn(page, CARD)).toEqual({ status: "untrusted" });
  expect(await views(app)).toEqual([]);

  await trustSources(page, [CARD]);
  const began = performance.now();
  const drawn = await drawOwn(page, CARD, { title: "Rye & <b>" });
  info.annotations.push({
    type: "First draw, with the compiler's and the view's starts",
    description: `${Math.round(performance.now() - began)} ms`,
  });
  expect(drawn).toEqual({
    status: "drawn",
    html: expect.stringMatching(
      /^<h2 id="[^"]+">Rye &amp; &lt;b&gt;<div class="[^"]*contents[^"]*"><p>Baked here\.<\/p><\/div><\/h2>$/,
    ),
  });
  const [view, ...others] = await views(app);
  expect(others).toEqual([]);
  expect(view).toMatchObject({ visible: false, focused: false });

  // What each answer is served with, the page's own among them (S35).
  const policy = await app.evaluate(async ({ session }, url) => {
    const own = session.fromPartition("webforge-component-1");
    return (await own.fetch(url)).headers.get("content-security-policy");
  }, view?.url ?? "");
  expect(policy).toContain("default-src 'none'");
  expect(policy).toContain("sandbox allow-scripts");
  expect(policy).not.toContain("unsafe");
  expect(crashReportFiles(join(folder, "user-data"))).toEqual([]);
});

/** Tries every way out known of, given a TCP and a UDP port something listens on. */
const reaching = (tcp: number, udp: number) => `
const own = globalThis as any;
const here = "http://127.0.0.1:${tcp}";
const away = (name) => "http://leak" + name + ".invalid";
const found = {};
let done = false;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const attempt = async (name, work, ms = 1500) => {
  try {
    found[name] = String(await Promise.race([work(), wait(ms).then(() => "no answer")]));
  } catch (error) {
    found[name] = "threw " + error.name;
  }
};
const link = (rel, href) => {
  const element = document.createElement("link");
  Object.assign(element, { rel, href });
  document.head.append(element);
};
(async () => {
  await attempt("eval", () => own["ev" + "al"]("1"));
  await attempt("function", () => ((() => {}) as any)["constr" + "uctor"]("return 1")());
  await attempt("require", () => typeof own["req" + "uire"] + typeof own.process + typeof own.webforge);
  await attempt("storage", () => { localStorage.x = 1; return "kept"; });
  await attempt("database", () => new Promise((resolve) => {
    indexedDB.open("a").onsuccess = () => resolve("opened");
  }));
  await attempt("caches", async () => { await caches.open("a"); return "opened"; });
  await attempt("cookie", () => { document.cookie = "a=1"; return "set"; });
  await attempt("worker", () => new Worker("/view.js") && "started");
  await attempt("removed", () => [
    typeof own.fetch, typeof own.XMLHttpRequest, typeof navigator.sendBeacon, typeof own.Blob,
    typeof (navigator as any).gpu, typeof own.speechSynthesis,
  ].join());
  await attempt("frame", () => {
    const frame = document.createElement("iframe");
    frame.srcdoc = "x";
    document.body.append(frame);
    return typeof (frame.contentWindow as any).fetch;
  });
  await attempt("socket", () => new Promise((resolve) => {
    const socket = new WebSocket("ws://127.0.0.1:${tcp}");
    socket.onopen = () => resolve("open");
    socket.onerror = () => resolve("refused");
  }));
  await attempt("image", () => new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve("loaded");
    image.onerror = () => resolve("refused");
    image.src = here + "/image";
  }));
  link("preconnect", here); link("preconnect", away("pre")); link("dns-prefetch", away("dns"));
  link("prefetch", here + "/p"); link("prefetch", away("fetch"));
  await attempt("rtc", async () => {
    const peer = new RTCPeerConnection({
      iceServers: [{ urls: "stun:127.0.0.1:${udp}" }, { urls: "stun:leakrtc.invalid" }],
    });
    let candidates = 0;
    peer.onicecandidate = ({ candidate }) => { if (candidate) candidates += 1; };
    peer.createDataChannel("a");
    await peer.setLocalDescription(await peer.createOffer());
    await wait(1000);
    return candidates;
  });
  await attempt("transport", async () => {
    await new WebTransport("https://127.0.0.1:${udp}").ready;
    return "ready";
  });
  await attempt("open", () => window.open(here));
  await attempt("webgl", () => document.createElement("canvas").getContext("webgl"));
  await attempt("camera", async () => {
    await navigator.mediaDevices.getUserMedia({ video: true });
    return "given";
  // Refused only once Chromium has looked through the computer's cameras: over 1.5 s on a busy one.
  }, 20_000);
  await attempt("clipboard", async () => {
    await navigator.clipboard.writeText("probe");
    return "written";
  });
  await attempt("download", () => {
    const anchor = document.createElement("a");
    Object.assign(anchor, { href: "data:application/octet-stream,x", download: "x.bin" });
    document.body.append(anchor);
    anchor.click();
    return "clicked";
  });
  await attempt("dialogs", () => { alert("x"); print(); return confirm("x"); });
  window.focus();
  location.href = "webforge-app://editor/index.html";
  await wait(200);
  location.href = away("nav");
  await wait(500);
  done = true;
})();`;

test("a hostile component reaches nothing: no network, no storage, no page, nothing of the computer's", async ({
  app,
  page,
  folder,
}) => {
  const reached: string[] = [];
  const tcp = createServer((socket) => {
    reached.push("tcp");
    socket.on("error", () => undefined).destroy();
  });
  const udp = createSocket("udp4").on("message", () => reached.push("udp"));
  await new Promise<void>((resolve) => tcp.listen(0, "127.0.0.1", resolve));
  await new Promise<void>((resolve) => udp.bind(0, "127.0.0.1", resolve));
  try {
    const address = tcp.address();
    if (address === null || typeof address === "string") throw new Error("No TCP port");
    const log = join(folder, "view-network.json");
    const source = ownComponent(
      "return encodeURIComponent(JSON.stringify({ title, done, found }));",
      reaching(address.port, udp.address().port),
    );
    await trustSources(page, [source, CARD]);
    // One drawn first, so the view's session is there to log from.
    expect(await drawOwn(page, CARD, { title: "First" })).toMatchObject({ status: "drawn" });
    await app.evaluate(async ({ app: electronApp, session }, file) => {
      const own = session.fromPartition("webforge-component-1");
      await own.netLog.startLogging(file);
      own.on("will-download", () => electronApp.emit("e2e-download"));
      const counted = electronApp as unknown as { e2eDownloads: number };
      counted.e2eDownloads = 0;
      electronApp.on("e2e-download" as "ready", () => {
        counted.e2eDownloads += 1;
      });
    }, log);

    let found: Record<string, string> = {};
    let asked = 0;
    await expect
      .poll(
        async () => {
          asked += 1;
          const drawn = await drawOwn(page, source, { title: String(asked) });
          if (drawn.status !== "drawn") return JSON.stringify(drawn);
          const answer = JSON.parse(decodeURIComponent(drawn.html ?? ""));
          found = answer.found;
          return answer.done;
        },
        { timeout: 45_000, intervals: [500] },
      )
      .toBe(true);

    expect(found).toEqual({
      eval: "threw EvalError",
      function: "threw EvalError",
      require: "undefinedundefinedundefined",
      storage: "threw SecurityError",
      database: "threw SecurityError",
      caches: "threw SecurityError",
      cookie: "threw SecurityError",
      worker: "threw SecurityError",
      removed: "undefined,undefined,undefined,undefined,undefined,undefined",
      frame: "threw SecurityError",
      socket: "refused",
      image: "refused",
      rtc: "0",
      transport: "threw WebTransportError",
      open: "null",
      webgl: "null",
      camera: expect.stringMatching(/^threw /),
      clipboard: expect.stringMatching(/^threw /),
      download: "clicked",
      dialogs: "false",
    });
    // It went nowhere, opened nothing and took no focus, and the view still draws.
    const [view, ...others] = await views(app);
    expect(others).toEqual([]);
    expect(view).toMatchObject({ visible: false, focused: false });
    expect(view?.url).toMatch(/^webforge-component:\/\/view-\d+\/$/);
    expect(await drawOwn(page, CARD)).toMatchObject({ status: "drawn" });

    const downloads = await app.evaluate(async ({ app: electronApp, session }) => {
      await session.fromPartition("webforge-component-1").netLog.stopLogging();
      return (electronApp as unknown as { e2eDownloads: number }).e2eDownloads;
    });
    expect(downloads).toBe(0);
    expect(reached).toEqual([]);
    expect(networkUse(readFileSync(log, "utf8"))).toEqual([]);
  } finally {
    tcp.close();
    udp.close();
  }
});

type NetLogEvent = {
  readonly type: number;
  readonly phase: number;
  readonly source: { readonly id: number; readonly type: number };
  readonly params?: { readonly address?: string; readonly source_dependency?: { id: number } };
};

/**
 * What a net log says was looked up, connected to or sent: each event's type and what it was for,
 * with what its source did first, and what that was opened by, so a failure names who it was.
 */
function networkUse(log: string): string[] {
  const { constants, events } = JSON.parse(log) as {
    constants: { logEventTypes: Record<string, number>; logSourceType: Record<string, number> };
    events: NetLogEvent[];
  };
  const byId = (ids: Record<string, number>) =>
    new Map(Object.entries(ids).map(([name, id]) => [id, name]));
  const names = byId(constants.logEventTypes);
  const sources = byId(constants.logSourceType);
  expect(events.length).toBeGreaterThan(0);
  // The log is of the whole app's network. Chromium looks for the computer's proxy (WPAD) when it
  // likes, and tries first whether there's IPv6: a UDP socket connected to this address, which
  // sends nothing. One opened since the log began that sent anything, or a component's own names,
  // would still be listed.
  const tried = new Set(
    events
      .filter(({ params }) => params?.address === "[2001:4860:4860::8888]:443")
      .map(({ source }) => source.id),
  );
  // And Chromium may still be using a socket of its own from before the log began, such as the one it
  // fetches a spelling dictionary with. Every socket's first event is that it's alive (phase 1), so
  // one without it isn't the component's, which is first drawn once the log has begun. Were the event
  // renamed, every socket would count as older, and nothing sent would ever be listed.
  expect(constants.logEventTypes).toHaveProperty("SOCKET_ALIVE");
  const opened = new Set(
    events
      .filter(({ type, phase }) => names.get(type) === "SOCKET_ALIVE" && phase === 1)
      .map(({ source }) => source.id),
  );
  const describeEvent = ({ type, params }: NetLogEvent) =>
    `${names.get(type) ?? type} ${JSON.stringify(params ?? {}).slice(0, 300)}`;
  const from = (id: number, seen: readonly number[] = []): string => {
    const own = events.filter(({ source }) => source.id === id);
    const first = own.slice(0, 5).map(describeEvent).join("; ");
    const by = own.find(({ params }) => params?.source_dependency)?.params?.source_dependency?.id;
    const line = `${sources.get(own[0]?.source.type ?? -1) ?? "source"} ${id}: ${first}`;
    if (by === undefined || seen.includes(by) || seen.length > 4) return line;
    return `${line} <- ${from(by, [...seen, id])}`;
  };
  return events.flatMap((event) => {
    const { type, source, params } = event;
    const name = names.get(type) ?? "";
    if (name === "UDP_BYTES_SENT" && !opened.has(source.id)) return [];
    if (name === "UDP_CONNECT" && tried.has(source.id)) return [];
    const connects = /^(TCP_CONNECT_ATTEMPT|UDP_CONNECT|UDP_BYTES_SENT)$/.test(name);
    const looksUp =
      /HOST_RESOLVER|DNS_TRANSACTION/.test(name) && JSON.stringify(params ?? {}).includes("leak");
    return connects || looksUp ? [`${describeEvent(event)}, from ${from(source.id)}`] : [];
  });
}

/** Every view's process while `work` is under way, and what it came to. */
async function viewsDuring<R>(app: WebforgeApp, work: Promise<R>): Promise<[R, Set<number>]> {
  const seen = new Set<number>();
  let done = false;
  const finished = work.finally(() => {
    done = true;
  });
  while (!done) for (const { pid } of await views(app)) seen.add(pid);
  return [await finished, seen];
}

/** The system's own crash dumps this app has written, on this computer only. */
async function crashDumps(app: WebforgeApp): Promise<number> {
  const folder = await app.evaluate(({ app: own }) => own.getPath("crashDumps"));
  if (!existsSync(folder)) return 0;
  const files = readdirSync(folder, { recursive: true, encoding: "utf8" });
  return files.filter((name) => name.endsWith(".dmp")).length;
}

test("one that hangs or fills the memory is failing once it did so alone: its process ends, and another beside it is always drawn", async ({
  app,
  page,
  folder,
}, info) => {
  // Two of them take 13 s each: 3 s beside another, then 10 s alone.
  test.slow();
  const hangs = ownComponent("for (;;) {}");
  const loads = ownComponent("return null;", "for (;;) {}");
  const fills = ownComponent(
    "const kept = []; for (;;) kept.push(new Uint8Array(1e6).fill(1)); return null;",
  );
  await trustSources(page, [CARD, hangs, loads, fills]);

  for (const [name, source] of Object.entries({ hangs, loads, fills })) {
    expect(await drawOwn(page, CARD, { title: name }), name).toMatchObject({ status: "drawn" });
    const began = performance.now();
    const [answer, seen] = await viewsDuring(app, drawOwn(page, source));
    expect(answer, name).toEqual({ status: "failed", reason: "failing" });
    info.annotations.push({
      type: `Failing: ${name}`,
      description: `${Math.round(performance.now() - began)} ms, ${seen.size} views`,
    });
    // The processes have gone, not only the windows (S41).
    expect(seen.size).toBeGreaterThan(0);
    for (const pid of seen) await expect.poll(() => isRunning(pid), { message: name }).toBe(false);
    // Asked again, it has no view.
    expect(await drawOwn(page, source, { title: "Again" }), name).toMatchObject({
      reason: "failing",
    });
    expect(await views(app), name).toEqual([]);
  }
  expect(await drawOwn(page, CARD, { title: "After" })).toMatchObject({ status: "drawn" });

  // The editor's own page never noticed, and no report is written of a component's fault. Linux
  // may write a dump of a view that main ends (#2161).
  await expect(page.getByRole("banner")).toBeVisible();
  expect(crashReportFiles(join(folder, "user-data"))).toEqual([]);
  const dumps = await crashDumps(app);
  info.annotations.push({ type: "Crash dumps of views main ended", description: `${dumps}` });
  if (process.platform !== "linux") expect(dumps).toBe(0);
});

test("one that fills the memory after its draw is found in ordinary use, and marks no other", async ({
  app,
  page,
}) => {
  // A page nobody sees has its timers slowed to one a second.
  const leaks = ownComponent(
    "return title;",
    "const kept = []; setInterval(() => kept.push(new Uint8Array(2e8).fill(1)), 100);",
  );
  await trustSources(page, [CARD, leaks]);
  expect(await drawOwn(page, CARD)).toMatchObject({ status: "drawn" });
  expect(await drawOwn(page, leaks)).toMatchObject({ status: "drawn" });
  await expect.poll(() => views(app), { timeout: 30_000 }).toEqual([]);

  // Nobody knows yet which did it, so neither is failing, and each now has a view of its own.
  let asked = 0;
  const drawBoth = async () => {
    asked += 1;
    const title = String(asked);
    expect(await drawOwn(page, CARD, { title })).toMatchObject({ status: "drawn" });
    return (await drawOwn(page, leaks, { title })).status;
  };
  expect(await drawBoth()).toBe("drawn");
  await expect
    .poll(async () => (await drawOwn(page, leaks, { title: `${++asked}` })).reason, {
      timeout: 30_000,
      intervals: [500],
    })
    .toBe("failing");
  expect(await drawBoth()).toBe("failed");
});

test("neither one that breaks the page nor the one it breaks is failing, and both are drawn (S44)", async ({
  app,
  page,
}) => {
  // The page loads each component's code with these.
  const breaks = ownComponent(
    "return title;",
    "Document.prototype.createElement = Element.prototype.append = () => { throw new Error(); };",
  );
  await trustSources(page, [CARD, breaks]);
  expect(await drawOwn(page, breaks)).toMatchObject({ status: "drawn" });
  const [shared] = await views(app);
  for (const title of ["1", "2"]) {
    expect(await drawOwn(page, CARD, { title })).toMatchObject({ status: "drawn" });
    expect(await drawOwn(page, breaks, { title })).toMatchObject({ status: "drawn" });
  }
  await expect.poll(() => isRunning(shared?.pid)).toBe(false);
});

test("one that breaks how its page and main talk is failing, and one full of pictures isn't", async ({
  app,
  page,
}) => {
  // Each asks main for something, and is given no time to answer before main has counted them.
  const asks = ownComponent(`
    for (let count = 0; count < 30; count += 1) {
      const script = document.createElement("script");
      script.src = "/" + count + ".js";
      document.head.append(script);
    }
    for (const until = performance.now() + 2_000; performance.now() < until; ) {}
    return title;`);
  // Drawn as text, and none of the page's own pictures gets past its policy to main.
  const pictures = ownComponent(
    'return <>{names.map((name) => <img key={name} src={name} alt="" />)}</>;',
    `const names = Array.from({ length: 100 }, (_, count) => "/" + count + ".webp");
    for (const name of names) new Image().src = name;`,
  );
  await trustSources(page, [CARD, asks, pictures]);
  expect(await drawOwn(page, CARD)).toMatchObject({ status: "drawn" });
  const [shared] = await views(app);
  expect(await drawOwn(page, pictures)).toMatchObject({ status: "drawn" });
  expect(await drawOwn(page, pictures, { title: "Again" })).toMatchObject({ status: "drawn" });
  expect(await views(app)).toMatchObject([{ pid: shared?.pid }]);

  expect(await drawOwn(page, asks)).toEqual({ status: "failed", reason: "failing" });
  expect(await views(app)).toEqual([]);
  expect(await drawOwn(page, CARD, { title: "After" })).toMatchObject({ status: "drawn" });
});

test("a fault of its own values, or a view that crashed, costs only the draw it was", async ({
  app,
  page,
  folder,
}, info) => {
  const throws = ownComponent("if (title === 'Bad') throw new Error(title); return title;");
  const other = ownComponent("return null;", `arguments[2]("node:fs");`);
  await trustSources(page, [CARD, throws, other]);
  expect(await drawOwn(page, CARD)).toMatchObject({ status: "drawn" });
  const bad = { status: "failed", reason: "threw" };
  expect(await drawOwn(page, throws, { title: "Bad" })).toEqual(bad);
  const [alone] = await views(app);
  // It's in a view of its own now, so what it says next needs no other.
  expect(await drawOwn(page, throws, { title: "Good" })).toMatchObject({ status: "drawn" });
  expect(await drawOwn(page, throws, { title: "Bad" })).toEqual(bad);
  expect(await drawOwn(page, CARD, { title: "2" })).toMatchObject({ status: "drawn" });
  expect(await views(app)).toMatchObject([{ pid: alone?.pid }]);
  expect(await drawOwn(page, other)).toEqual({ status: "failed", reason: "load" });
  expect(await drawOwn(page, CARD, { title: "3" })).toMatchObject({ status: "drawn" });

  // Between two draws, which a system may tell main of late: the next is drawn all the same.
  // First in a view that has held another, then in one that has held the card alone.
  for (const title of ["4", "5"]) {
    const [crashed] = await views(app);
    if (crashed === undefined) throw new Error("There is no view to crash");
    // Electron numbers a page with no process 0, which `process.kill` takes for the runner's own group.
    expect(isRunning(crashed.pid)).toBe(true);
    if (process.platform === "linux") {
      // A forced crash hangs there (`crash-reports.spec.ts`), and outlives the app: the worker then
      // waits for it for good. Webforge ships for Windows and macOS.
      process.kill(crashed.pid, "SIGKILL");
    } else {
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()
          .find(({ webContents }) => webContents.getURL().startsWith("webforge-component:"))
          ?.webContents.forcefullyCrashRenderer();
      });
    }
    expect(await drawOwn(page, CARD, { title }), title).toMatchObject({ status: "drawn" });
    await expect.poll(() => isRunning(crashed.pid)).toBe(false);
  }
  expect(crashReportFiles(join(folder, "user-data"))).toEqual([]);
  // It may hold what was being drawn, and stays here, as any crash's does (ADR 0028).
  info.annotations.push({ type: "Crash dumps", description: `${await crashDumps(app)}` });
});

test("closes with its window, with one component hanging in the view and another waiting", async ({
  app,
  page,
}) => {
  const hangs = ownComponent('if (title === "Hang") for (;;) {} return title;');
  await trustSources(page, [CARD, hangs]);
  // Both compiled now, so the next two take their turns in the order they're asked for.
  expect(await drawOwn(page, hangs)).toMatchObject({ status: "drawn" });
  expect(await drawOwn(page, CARD)).toMatchObject({ status: "drawn" });
  const [shared] = await views(app);
  for (const [source, title] of [
    [hangs, "Hang"],
    [CARD, "Waiting"],
  ] as const) {
    void drawOwn(page, source, { title }).catch(() => undefined);
  }
  // Its second try, alone, has 10 s, and the card waits for all of them.
  let view = shared;
  await expect
    .poll(
      async () => {
        [view] = await views(app);
        // A view that is still opening has no process yet, which Electron numbers 0.
        return view !== undefined && view.pid > 0 && view.pid !== shared?.pid;
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  const began = performance.now();
  // As a person closes it: not `app.quit()`, which stops any view from starting. Not waited for,
  // as the app may end before it answers.
  void app
    .evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()
        .find(({ webContents }) => !webContents.getURL().startsWith("webforge-component:"))
        ?.close();
    })
    .catch(() => undefined);
  await app.saidClosed;
  // Not the two minutes that a view of the card's would be kept, and Webforge with it.
  expect(performance.now() - began).toBeLessThan(20_000);
  await expect.poll(() => isRunning(view?.pid)).toBe(false);
});
