import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { EXPORTED_SITE_DIR, THEMED_SITE_DIR } from "./exported-site.js";
import {
  dynamicPortCount,
  failureReport,
  machineTcp,
  siteRequestFailure,
  tcpStates,
  watchFailedRequests,
} from "./failure-report.js";
import { serveSite } from "./served-site.js";
import { expect, test } from "./test.js";

// What an exported-site test's failure says beyond its error (#1892): the site's own requests that
// failed, and on Windows the machine's TCP connections. Made-up `netstat` and `netsh` output, as
// Windows prints it, and a served site with one request failed on purpose.

const NETSTAT = [
  "",
  "Active Connections",
  "",
  "  Proto  Local Address          Foreign Address        State",
  "  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING",
  "  TCP    127.0.0.1:50001        127.0.0.1:50002        ESTABLISHED",
  "  TCP    127.0.0.1:50002        127.0.0.1:50001        ESTABLISHED",
  "  TCP    127.0.0.1:50003        127.0.0.1:62171        TIME_WAIT",
  "  TCP    [::]:135               [::]:0                 LISTENING",
  "",
].join("\r\n");

const NETSH = [
  "",
  "Protocol tcp Dynamic Port Range",
  "---------------------------------",
  "Start Port      : 49152",
  "Number of Ports : 16384",
  "",
].join("\r\n");

test("counts the machine's TCP connections by state, and its dynamic ports, with no address", () => {
  expect(tcpStates(NETSTAT)).toEqual({ ESTABLISHED: 2, LISTENING: 2, TIME_WAIT: 1 });
  expect(dynamicPortCount(NETSH)).toBe(16384);
  expect(dynamicPortCount("")).toBeUndefined();

  const report = failureReport(["/assets/js/webforge.a906193ae3.js net::ERR_NO_BUFFER_SPACE"], {
    states: tcpStates(NETSTAT),
    dynamicPorts: 16384,
  });
  expect(report).toBe(
    [
      "The site's requests that failed:",
      "  /assets/js/webforge.a906193ae3.js net::ERR_NO_BUFFER_SPACE",
      "TCP connections on the machine: 5 (ESTABLISHED 2, LISTENING 2, TIME_WAIT 1), of 16384 dynamic ports.",
    ].join("\n"),
  );
  expect(report).not.toMatch(/\d+\.\d+\.\d+\.\d+|\[::\]/);
  expect(failureReport([], undefined)).toBe("No request to the site failed.");
});

test("names only the site's own failed requests: the tests block every other address", () => {
  expect(siteRequestFailure("http://127.0.0.1:62171/about.html", "net::ERR_FAILED")).toBe(
    "/about.html net::ERR_FAILED",
  );
  // From disk: its path in the exported sites' folder, or its name, never the folders above.
  const exported = pathToFileURL(join(EXPORTED_SITE_DIR, "themed", "assets", "a.js")).href;
  expect(siteRequestFailure(exported, "net::ERR_FAILED")).toBe(
    "themed/assets/a.js net::ERR_FAILED",
  );
  const elsewhere = pathToFileURL(join(tmpdir(), "someone", "site", "index.html")).href;
  expect(siteRequestFailure(elsewhere, undefined)).toBe("index.html failed");
  expect(siteRequestFailure("https://www.googletagmanager.com/gtag/js", "net::ERR_FAILED")).toBe(
    undefined,
  );
});

test("reads the machine's connections on Windows only", () => {
  // `netstat` or `netsh` ran past its 10 s limit while a Windows runner stalled (#1953).
  test.fixme(process.platform === "win32", "flaky on Windows CI: #1953");
  const tcp = machineTcp();
  if (process.platform !== "win32") {
    expect(tcp).toBeUndefined();
    return;
  }
  expect(tcp?.dynamicPorts).toBeGreaterThan(0);
  expect(Object.values(tcp?.states ?? {}).reduce((sum, count) => sum + count, 0)).toBeGreaterThan(
    0,
  );
});

test("collects a request to the served site that fails", async ({ context, page }) => {
  const site = await serveSite(THEMED_SITE_DIR);
  try {
    const failed = watchFailedRequests(context);
    // The site's script, failed on purpose, as the runner failed it in #1892.
    await context.route("**/assets/js/webforge.*.js", (route) => route.abort());
    await page.goto(`${site.origin}/index.html`);

    await expect.poll(() => failed.length).toBe(1);
    expect(failed[0]).toMatch(/^\/assets\/js\/webforge\.[0-9a-f]+\.js \S+/);
  } finally {
    await site.close();
  }
});
