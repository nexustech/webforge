import { execFileSync } from "node:child_process";
import type { BrowserContext } from "@playwright/test";

// What an exported-site test's failure says beyond its error (#1892): the site's own requests that
// failed, and on Windows how the machine's TCP connections stood. A Cookies banner never showed on
// a Windows runner because the site's script failed with net::ERR_NO_BUFFER_SPACE (WSAENOBUFS),
// which only the trace showed; the next one shows in the log, with whether the ports had run out.

/**
 * `url`'s failure, as `<path> <error>`, when it's the site's own: a page from disk, or from the
 * test's server on this computer. Addresses elsewhere are left out: the tests block those on
 * purpose.
 */
export function siteRequestFailure(url: string, error: string | undefined): string | undefined {
  const parsed = new URL(url);
  const own =
    parsed.protocol === "file:" ||
    parsed.hostname === "127.0.0.1" ||
    parsed.hostname === "localhost";
  return own ? `${parsed.pathname} ${error ?? "failed"}` : undefined;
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

/** How the machine's TCP connections stood: a count by state, and how many ports it can give. */
export type TcpSummary = {
  readonly states: Readonly<Record<string, number>>;
  readonly dynamicPorts: number | undefined;
};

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

/** The machine's TCP summary on Windows; `undefined` elsewhere, or when it can't be read. */
export function machineTcp(): TcpSummary | undefined {
  if (process.platform !== "win32") return undefined;
  const run = (command: string, args: readonly string[]) =>
    execFileSync(command, args, { encoding: "utf8", timeout: 10_000, windowsHide: true });
  try {
    return {
      states: tcpStates(run("netstat", ["-an", "-p", "tcp"])),
      dynamicPorts: dynamicPortCount(run("netsh", ["int", "ipv4", "show", "dynamicport", "tcp"])),
    };
  } catch {
    return undefined;
  }
}

/** The report a failed test attaches and prints: its failed requests, then the connections. */
export function failureReport(failed: readonly string[], tcp: TcpSummary | undefined): string {
  const requests =
    failed.length === 0
      ? ["No request to the site failed."]
      : ["The site's requests that failed:", ...failed.map((each) => `  ${each}`)];
  if (tcp === undefined) return requests.join("\n");
  const counts = Object.entries(tcp.states)
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([state, count]) => `${state} ${count}`);
  const total = Object.values(tcp.states).reduce((sum, count) => sum + count, 0);
  return [
    ...requests,
    `TCP connections on the machine: ${total} (${counts.join(", ") || "none"}), of ${
      tcp.dynamicPorts ?? "an unknown number of"
    } dynamic ports.`,
  ].join("\n");
}
