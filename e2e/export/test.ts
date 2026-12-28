import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { addNoMotionSheet, NO_MOTION_SITE_SHEET } from "../no-motion.js";
import {
  browserProcesses,
  checkFirstPage,
  closeWithin,
  firstPageTools,
  listProcesses,
  onWindowsCi,
  systemTools,
  watchForStop,
} from "../processes.js";
import {
  bufferSpaceFailure,
  NO_BUFFER_SPACE,
  noteRetryCause,
  RETRY_NOTICE_TITLE,
  retryCause,
  retryNotice,
} from "./buffer-space-retry.js";
import {
  failureReport,
  machineTcp,
  TCP_READ_LIMIT_MS,
  watchFailedRequests,
} from "./failure-report.js";
import { isServedOrigin } from "./served-site.js";
import type { SiteFolder } from "./sites/site.js";

/** The exported site's tests' options (#1493). */
type MotionOptions = {
  /**
   * Whether pages move as visitors see them. Off by default: with reduced motion (the projects'
   * `reducedMotion`, playwright.config.ts) and the no-motion sheet in every page and frame, so a
   * test never reads the page mid-change. A test about motion itself turns it on, with
   * `test.use({ motion: true, reducedMotion: "no-preference" })` (e2e/README.md).
   */
  readonly motion: boolean;
};

/**
 * How long a worker's browser may take to close before its processes are ended (#2043): past
 * Playwright's own kill of its process tree, at 30 s, so a close that kill ends says so (#2563).
 */
const BROWSER_CLOSE_LIMIT_MS = 35_000;

/** When Playwright kills a browser's process tree itself, from its close's start (#2563). */
const PLAYWRIGHT_KILL_MS = 30_000;

/**
 * How long Edge may take to open its first page, before any test (#2563): a first page takes well
 * under a second, and once, Edge's never came, after a launch slow from its very start.
 */
const FIRST_PAGE_LIMIT_MS = 20_000;

/** What this worker's {@link checkFirstPage} gave: its first page's address, once it has run. */
const firstPages: (string | undefined)[] = [];

/** What this worker's first-page check gave (#2563), for first-page.spec.ts to see it ran. */
export function firstPagesOfThisWorker(): readonly (string | undefined)[] {
  return firstPages;
}

/**
 * A request a test's page made to an address outside the computer, which was blocked (#1983): its
 * method is `WEBSOCKET` for a WebSocket the page opened (#2647).
 */
type OutsideRequest = { readonly url: string; readonly method: string };

/**
 * The requests a test's pages made to addresses outside the computer (#1983). Each is blocked, and
 * any the test hasn't taken fails it once it has ended: an exported site works with nothing from
 * elsewhere (X1, C8).
 */
export type OutsideRequests = {
  /** Those made so far that the test hasn't taken or allowed. */
  seen(): readonly OutsideRequest[];
  /**
   * Takes those `match` accepts, every one by default, and returns them: the test expected them (a
   * video's player, once its button is pressed; a form sent to its service), so they don't fail it.
   */
  take(match?: (request: OutsideRequest) => boolean): OutsideRequest[];
  /**
   * Allows those `match` accepts for the rest of the test, made or not, then or later: requests a
   * test permits but can't count on (Accept all loads every embed, but a browser asks for an embed
   * out of view only once it's scrolled to).
   */
  allow(match: (request: OutsideRequest) => boolean): void;
};

/**
 * Every address but a file, `data:`, `blob:` or `about:`, which no test blocks. A RegExp, so the
 * browser's driver matches it itself: a page from disk and its files, most of the traffic, never
 * come to the test's process.
 */
const NOT_A_FILE = /^(?!(?:file|data|blob|about):)/;

/** Whether a test is running: Playwright's `test.info()` answers only inside one (#2563). */
function inTest(): boolean {
  try {
    base.info();
    return true;
  } catch {
    return false;
  }
}

/**
 * Playwright's `test`, with motion off unless a test turns it on (#1493). The exported site's specs
 * import `test` from here, never from `@playwright/test` (biome.json says so).
 */
export const test = base.extend<
  MotionOptions & {
    readonly noMotion: undefined;
    readonly failureReport: undefined;
    readonly outsideRequests: OutsideRequests;
  },
  { readonly browserClosesInTime: undefined; readonly firstPageInTime: undefined }
>({
  // A worker's browser closes within BROWSER_CLOSE_LIMIT_MS, or its processes are killed (#2043).
  // Playwright closes the browser it launched with no time limit, and its worker keeps the run
  // waiting while it does: twice the Windows export job sat silent until its 26-minute limit, as
  // WebKit's worker closed to make way for Edge's. This closes it first, before Playwright's own
  // close, which then finds it closed. Its processes are recorded before it closes: once, WebKit's
  // first process (Playwright.exe) was gone by the limit while its close never ended, likely as
  // processes it had started (its GPU process, say), no longer under the worker, held its pipes
  // (#2329). Playwright's close waits for every copy of the browser's stdio pipes to close, with no
  // limit: once, WebKit's close outlived all of this, as an orphan no tree walk finds likely held
  // one (#2563). So on Windows CI its orphans are ended too, and a close that outlives that ends the
  // worker, once the runner has stopped it with no test running, with a warning on the job. Each
  // step that ends a close says so.
  browserClosesInTime: [
    async ({ browser }, use, workerInfo) => {
      const stopping = watchForStop();
      await use(undefined);
      const recorded = browserProcesses(await listProcesses(), process.pid);
      await closeWithin(browser.close({ reason: "Test ended." }), recorded, {
        name: workerInfo.project.name,
        limitMs: BROWSER_CLOSE_LIMIT_MS,
        afterMs: 15_000,
        playwrightKillMs: PLAYWRIGHT_KILL_MS,
        tools: systemTools(stopping, inTest),
      });
    },
    // Its own limit, since Playwright's for a worker's fixtures is the test's: listing, closing
    // (35 s), listing again and ending what's left, waiting (15 s), listing, ending the orphans and
    // waiting (15 s), listing once more and ending the worker. About 90 s on a usual runner. Each
    // listing or ending may take up to 30 s, so a very slow one can pass this limit: Playwright then
    // goes on to its own close, which waits, while this goes on and still ends the worker.
    { scope: "worker", auto: true, timeout: 240_000 },
  ],
  // Edge opens a first page within FIRST_PAGE_LIMIT_MS, before any test, or the job fails, with a
  // warning naming any WebKit process still running (#2563). Once, on Windows CI, Edge's first page
  // never came after a launch slow from its very start, and its first test timed out setting it up,
  // with nothing said of why. On Windows CI, each browser's launch also counts the browsers'
  // processes running, so a slow start can be laid at a WebKit still running, or cleared of it.
  firstPageInTime: [
    async ({ browser }, use, workerInfo) => {
      const { project } = workerInfo;
      firstPages.push(
        await checkFirstPage(browser, {
          name: project.name,
          edge: project.use.channel === "msedge",
          onCi: onWindowsCi(process.platform, process.env.CI),
          limitMs: FIRST_PAGE_LIMIT_MS,
          tools: firstPageTools(),
        }),
      );
      await use(undefined);
    },
    // Its own limit: Edge's first page (20 s), with the count's listing (up to 30 s) alongside, then
    // a listing on a page that didn't come (30 s), and closing the page's context.
    { scope: "worker", auto: true, timeout: 90_000 },
  ],
  motion: [false, { option: true }],
  noMotion: [
    async ({ context, motion }, use) => {
      if (!motion) await context.addInitScript(addNoMotionSheet, NO_MOTION_SITE_SHEET);
      await use(undefined);
    },
    { auto: true },
  ],
  // A test that fails says which of the site's requests failed, and on Windows how the machine's
  // TCP connections stood (#1892), attached and in its output: no one need open its trace. Its own
  // timeout, apart from the test's, covers the reading (at most TCP_READ_LIMIT_MS, #1953) after a
  // test that failed late or timed out. A test runs again only after the site's server refused a
  // request with net::ERR_NO_BUFFER_SPACE (#1892; product owner, 6 Dec 2026): any other retry
  // fails at once, saying why (buffer-space-retry.ts).
  failureReport: [
    async ({ context }, use, testInfo) => {
      if (testInfo.retry > 0) {
        const cause = retryCause(testInfo);
        if (cause === undefined) {
          throw new Error(
            `Not run again: only a request to the site refused with ${NO_BUFFER_SPACE} is retried (#1892), and the run before had none.`,
          );
        }
        testInfo.annotations.push({ type: RETRY_NOTICE_TITLE, description: cause });
        console.log(retryNotice(testInfo.titlePath.join(" › "), cause));
      }
      const failed = watchFailedRequests(context);
      await use(undefined);
      if (testInfo.status === testInfo.expectedStatus) return;
      const cause = bufferSpaceFailure(failed);
      if (cause !== undefined && testInfo.retry === 0) noteRetryCause(testInfo, cause);
      const report = failureReport(failed, await machineTcp());
      await testInfo.attach("failed requests and connections", {
        body: report,
        contentType: "text/plain",
      });
      console.log(`${testInfo.title}:\n${report}`);
    },
    { auto: true, timeout: TCP_READ_LIMIT_MS + 15_000 },
  ],
  // Every test blocks what would leave the computer, and fails if a page asked for any it didn't
  // take (#1983): before, four specs each blocked it in their own way and the rest didn't at all.
  // WebSockets too, by the same rule (#2647). Playwright routes a socket by replacing the page's
  // `WebSocket`, in each page and frame loaded after this fixture has run, which is every one a test
  // opens; a socket opened from a Web Worker isn't routed, and exported sites start none.
  // A spec that routes for itself (consent-served's stand-in for Google) answers first, as
  // Playwright tries the newest route first. After failureReport, so it ends first: a test this
  // fails still gets that report. A test that failed for another reason has them attached and in
  // its output, as that report leaves addresses outside the computer out.
  outsideRequests: [
    async ({ context }, use, testInfo) => {
      let left: OutsideRequest[] = [];
      const allowed: ((request: OutsideRequest) => boolean)[] = [];
      // The served sites this test's pages have asked for: still the site itself once the test has
      // closed its server, while a page may yet ask it for a late image or font.
      const own = new Set<string>();
      // A site the worker serves is the site itself. Any other address on this computer is blocked
      // too: a visitor's has no dev server at localhost:5173.
      const isOwn = (origin: string) => {
        if (isServedOrigin(origin)) own.add(origin);
        return own.has(origin);
      };
      const record = (request: OutsideRequest) => {
        if (!allowed.some((match) => match(request))) left.push(request);
      };
      // Requests and WebSockets are routed apart: `context.route` never sees a socket (#2647).
      await Promise.all([
        context.route(NOT_A_FILE, async (route) => {
          const url = route.request().url();
          if (isOwn(new URL(url).origin)) {
            await route.fallback();
            return;
          }
          record({ url, method: route.request().method() });
          // A request made as the test ends can reach here as its page closes, when aborting it
          // throws: the request is recorded, and there's nothing left to stop.
          await route.abort().catch(() => undefined);
        }),
        context.routeWebSocket(/^wss?:/, async (socket) => {
          const url = socket.url();
          // Its handshake's origin: `ws://127.0.0.1:<port>` is the site at `http://127.0.0.1:<port>`.
          if (isOwn(new URL(url.replace(/^ws/, "http")).origin)) {
            socket.connectToServer();
            return;
          }
          record({ url, method: "WEBSOCKET" });
          // Never connected to its server, it never leaves the computer. Closing one opened as its
          // page closes throws: it's recorded, and there's nothing left to stop.
          await socket.close().catch(() => undefined);
        }),
      ]);
      const take = (match: (request: OutsideRequest) => boolean = () => true) => {
        const taken = left.filter(match);
        left = left.filter((request) => !match(request));
        return taken;
      };
      await use({
        seen: () => [...left],
        take,
        allow: (match) => {
          allowed.push(match);
          take(match);
        },
      });
      // Its pages close first, so nothing they ask for later is blocked without being counted:
      // Playwright closes them only with the context, after every test fixture has ended.
      await Promise.all(context.pages().map((page) => page.close()));
      const unexpected = left.map(({ method, url }) => `${method} ${url}`);
      if (testInfo.status === "passed") {
        expect(unexpected, "requests that left the computer").toEqual([]);
      } else if (unexpected.length > 0) {
        // Failed already, for its own reason: these may be why.
        const body = unexpected.join("\n");
        await testInfo.attach("requests that left the computer", {
          body,
          contentType: "text/plain",
        });
        console.log(`${testInfo.title}: requests that left the computer, blocked:\n${body}`);
      }
    },
    { auto: true },
  ],
});

export { expect };

/** The `file://` address of `file` (`about.html`, `blog/index.html`) in `site`'s folder. */
export function siteUrl(site: SiteFolder, file: string): string {
  return pathToFileURL(join(site.dir, file)).href;
}

/**
 * Waits until the page stops moving: `read`, where something on it is, gives the same twice, 300 ms
 * apart. What's above it can still grow after the page loads (in CI, by 8 px in macOS WebKit and
 * 21 px in Linux WebKit, the fonts' load not settling it), so a size read earlier changes. `read`
 * makes synchronous reads only: an awaited promise never settles in Firefox with JavaScript off.
 */
export async function untilStill(read: () => Promise<number>): Promise<void> {
  let last = Number.NaN;
  await expect
    .poll(
      async () => {
        const now = await read();
        const still = now === last;
        last = now;
        return still;
      },
      { intervals: [300] },
    )
    .toBe(true);
}

/** The page's own section (not one inside another) holding the heading `name`. */
export const pageSection = (page: Page, name: string) =>
  page.locator("main > section", { has: page.getByRole("heading", { name }) });

/** The CSS colour `colour` as it comes out on `locator`'s element (`var(--color-primary)`). */
export const colourOf = (locator: Locator, colour: string) =>
  locator.evaluate((element, value) => {
    const probe = document.createElement("i");
    probe.style.color = value;
    element.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  }, colour);

/**
 * Opens `file` of `site` from disk, at `hash` (`#questions`) if one is given, as a visitor opens an
 * exported site, once it has loaded.
 */
export async function openSite(
  page: Page,
  site: SiteFolder,
  file: string,
  hash = "",
): Promise<void> {
  await page.goto(`${siteUrl(site, file)}${hash}`);
}
