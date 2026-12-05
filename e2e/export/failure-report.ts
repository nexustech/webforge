import { execFile } from "node:child_process";
import { basename, isAbsolute, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { BrowserContext } from "@playwright/test";
import { EXPORTED_SITE_DIR } from "./exported-site.js";

// What an exported-site test's failure says beyond its error (#1892): the site's own requests that
// failed, and on Windows how the machine's TCP connections stood. A Cookies banner never showed on
// a Windows runner because the site's script failed with net::ERR_NO_BUFFER_SPACE (WSAENOBUFS),
// which only the trace showed; the next one shows in the log, with whether the ports had run out.

/**
 * A file's path in the exported sites' folder (`themed/index.html`), or its name alone outside it:
 * never the folders above, which name the person or runner the test ran as.
 */
function sitePath(file: string): string {
  const inSites = relative(EXPORTED_SITE_DIR, file);
  return inSites.startsWith("..") || isAbsolute(inSites)
    ? basename(file)
    : inSites.split(sep).join("/");
}

/**
 * `url`'s failure, as `<path> <error>`, when it's the site's own: a page from disk, by its path in
 * the exported sites' folder, or from the test's server on this computer. Addresses elsewhere are
 * left out: the tests block those on purpose.
 */
export function siteRequestFailure(url: string, error: string | undefined): string | undefined {
  const parsed = new URL(url);
  const served = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  if (parsed.protocol !== "file:" && !served) return undefined;
  return `${served ? parsed.pathname : fileOf(parsed)} ${error ?? "failed"}`;
}

/** {@link sitePath} of a `file:` URL; "a file" for one that isn't a path on this system. */
function fileOf(url: URL): string {
  try {
    return sitePath(fileURLToPath(url));
  } catch {
    return "a file";
  }
}

/** Collects the site's own requests that fail in `context`, as {@link siteRequestFailure} says. */
export function watchFailedRequests(context: BrowserContext): readonly string[] {
  const failed: string[] = [];
  context.on("requestfailed", (request) => {
    const failure = siteRequestFailure(request.url(), request.failure()?.errorText);
    if (failure !== undefined) failed.push(failure);
  });
  return failed;
}

/**
 * How long each of `netstat` and `netsh` may take. A fresh Windows runner's first call has taken
 * over 10 s, the limit before (#1953); later ones take about 100 ms. The two run side by side, so a
 * reading takes at most this.
 */
export const TCP_READ_LIMIT_MS = 30_000;

/** How the machine's TCP connections stood: a count by state, and how many ports it can give. */
export type TcpSummary = {
  /** `undefined` when `netstat` couldn't be read. */
  readonly states: Readonly<Record<string, number>> | undefined;
  /** `undefined` when `netsh` couldn't be read, or didn't say. */
  readonly dynamicPorts: number | undefined;
  /** What couldn't be read, and why: "netsh took over 30 s". */
  readonly unread: readonly string[];
};

/** Runs a command and gives what it printed: `machineTcp`'s, given in its tests. */
export type RunCommand = (command: string, args: readonly string[]) => Promise<string>;

const execFileAsync = promisify(execFile);

/** Runs `command` within {@link TCP_READ_LIMIT_MS}, without a window. */
const runCommand: RunCommand = async (command, args) =>
  (
    await execFileAsync(command, [...args], {
      encoding: "utf8",
      timeout: TCP_READ_LIMIT_MS,
      windowsHide: true,
    })
  ).stdout;

/** Why `command` gave nothing: killed at the limit, or failed. */
function whyUnread(command: string, error: unknown): string {
  const killed = typeof error === "object" && error !== null && "killed" in error && error.killed;
  return killed ? `${command} took over ${TCP_READ_LIMIT_MS / 1000} s` : `${command} failed`;
}

/** `netstat -an -p tcp`'s connections, counted by state (ESTABLISHED, TIME_WAIT…): no address. */
export function tcpStates(netstat: string): Record<string, number> {
  const states: Record<string, number> = {};
  for (const line of netstat.split(/\r?\n/)) {
    const [proto, , , state] = line.trim().split(/\s+/);
    if (proto !== "TCP" || state === undefined) continue;
    states[state] = (states[state] ?? 0) + 1;
  }
  return states;
}

/** The number of dynamic ports `netsh int ipv4 show dynamicport tcp` says the machine has. */
export function dynamicPortCount(netsh: string): number | undefined {
  const count = /Number of Ports\s*:\s*(\d+)/.exec(netsh)?.[1];
  return count === undefined ? undefined : Number(count);
}

/**
 * The machine's TCP summary on Windows, `netstat` and `netsh` read side by side, each on its own,
 * so one that can't be read loses only its own count and says why (#1953); `undefined` elsewhere.
 */
export async function machineTcp(
  run: RunCommand = runCommand,
  platform: NodeJS.Platform = process.platform,
): Promise<TcpSummary | undefined> {
  if (platform !== "win32") return undefined;
  const [netstat, netsh] = await Promise.allSettled([
    run("netstat", ["-an", "-p", "tcp"]),
    run("netsh", ["int", "ipv4", "show", "dynamicport", "tcp"]),
  ]);
  return {
    states: netstat.status === "fulfilled" ? tcpStates(netstat.value) : undefined,
    dynamicPorts: netsh.status === "fulfilled" ? dynamicPortCount(netsh.value) : undefined,
    unread: [
      ...(netstat.status === "rejected" ? [whyUnread("netstat", netstat.reason)] : []),
      ...(netsh.status === "rejected" ? [whyUnread("netsh", netsh.reason)] : []),
    ],
  };
}

/** The report a failed test attaches and prints: its failed requests, then the connections. */
export function failureReport(failed: readonly string[], tcp: TcpSummary | undefined): string {
  const requests =
    failed.length === 0
      ? ["No request to the site failed."]
      : ["The site's requests that failed:", ...failed.map((each) => `  ${each}`)];
  if (tcp === undefined) return requests.join("\n");
  const ports = `of ${tcp.dynamicPorts ?? "an unknown number of"} dynamic ports`;
  let connections = `TCP connections on the machine: unknown, ${ports}.`;
  if (tcp.states !== undefined) {
    const counts = Object.entries(tcp.states)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([state, count]) => `${state} ${count}`);
    const total = Object.values(tcp.states).reduce((sum, count) => sum + count, 0);
    connections = `TCP connections on the machine: ${total} (${counts.join(", ") || "none"}), ${ports}.`;
  }
  return [
    ...requests,
    connections,
    ...(tcp.unread.length === 0 ? [] : [`Not read: ${tcp.unread.join(", ")}.`]),
  ].join("\n");
}
