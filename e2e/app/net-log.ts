import { expect } from "@playwright/test";

// Chromium's net logs, read for what the app asked the network for: `netLog.startLogging`'s, or a
// whole run's (`--log-net-log`).

type NetLogEvent = {
  readonly type: number;
  readonly phase: number;
  readonly source: { readonly id: number; readonly type: number };
  readonly params?: {
    readonly address?: string;
    readonly url?: string;
    readonly source_dependency?: { id: number };
  };
};

/** `log`'s events, with the names its own constants give their types and sources. */
function read(log: string) {
  const { constants, events } = JSON.parse(log) as {
    constants: { logEventTypes: Record<string, number>; logSourceType: Record<string, number> };
    events: NetLogEvent[];
  };
  expect(events.length).toBeGreaterThan(0);
  const byId = (ids: Record<string, number>) =>
    new Map(Object.entries(ids).map(([name, id]) => [id, name]));
  return {
    constants,
    events,
    names: byId(constants.logEventTypes),
    sources: byId(constants.logSourceType),
  };
}

/**
 * What a net log says was looked up, connected to or sent: each event's type and what it was for,
 * with what its source did first, and what that was opened by, so a failure names who it was.
 */
export function networkUse(log: string): string[] {
  const { constants, events, names, sources } = read(log);
  // The log is of the whole app's network. Chromium looks for the computer's proxy (WPAD) when it
  // likes, and tries first whether there's IPv6: a UDP socket connected to this address, which
  // sends nothing. One opened since the log began that sent anything, or a component's own names,
  // would still be listed.
  const tried = new Set(
    events
      .filter(({ params }) => params?.address === "[2001:4860:4860::8888]:443")
      .map(({ source }) => source.id),
  );
  // And Chromium may still be using a socket of its own from before the log began. Every socket's first event is that it's alive (phase 1), so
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

/**
 * A log whose end may never have been written: Chromium writes it as it shuts down, and the launcher
 * ends a process that takes too long (`closingWithin`). It writes an event to a line, so one cut off
 * is closed after its last whole event.
 */
function closedOff(log: string): string {
  try {
    JSON.parse(log);
    return log;
  } catch {
    return `${log.slice(0, log.lastIndexOf("},\n") + 1)}]}`;
  }
}

/** The addresses a whole run's net log (`--log-net-log`) says were requested, cut off or not. */
export function requested(log: string): string[] {
  const { constants, events, names } = read(closedOff(log));
  // Were the event renamed, no request would ever be listed.
  expect(constants.logEventTypes).toHaveProperty("URL_REQUEST_START_JOB");
  const asked = events
    .filter(({ type }) => names.get(type) === "URL_REQUEST_START_JOB")
    .flatMap(({ params }) => (params?.url === undefined ? [] : [params.url]));
  return [...new Set(asked)];
}

/**
 * Whether `address` is beyond this computer. Not `wpad`, where Chromium looks on the local network
 * for the computer's proxy settings.
 */
export function isAway(address: string): boolean {
  const { protocol, hostname } = new URL(address);
  return (
    /^(https?|wss?):$/.test(protocol) && !["127.0.0.1", "localhost", "wpad"].includes(hostname)
  );
}
