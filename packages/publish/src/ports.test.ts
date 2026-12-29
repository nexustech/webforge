import { createServer } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { listenOnUsablePort, onUsablePort, REFUSED_PORTS, usablePort } from "./ports.js";

/** Why `fetch` refused to reach `port`, or nothing if it tried. */
async function refusal(port: number): Promise<string | undefined> {
  try {
    await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(30_000) });
    return undefined;
  } catch (error) {
    const cause = (error as { cause?: unknown }).cause;
    return cause instanceof Error && cause.message === "bad port" ? cause.message : undefined;
  }
}

describe("REFUSED_PORTS (#1492)", () => {
  it("is the Fetch standard's bad-port list, each one refused by Node's fetch", async () => {
    expect(REFUSED_PORTS.size).toBe(82);
    for (const port of REFUSED_PORTS) expect(await refusal(port), String(port)).toBe("bad port");
  });

  it("leaves the ports either side of a refused one alone", async () => {
    // Not a refused port: fetch tries it (nothing listens, so it fails otherwise).
    expect(await refusal(6664)).toBeUndefined();
    expect(await refusal(10081)).toBeUndefined();
  });
});

describe("onUsablePort (#1492)", () => {
  it("closes each refused port it's given and listens again, until one browsers reach", async () => {
    const closed: number[] = [];
    const ports = [6000, 6665, 50_123];
    const listen = vi.fn(async () => {
      const port = ports.shift() ?? 0;
      return { port, close: () => void closed.push(port) };
    });

    expect((await onUsablePort(listen)).port).toBe(50_123);
    expect(closed).toEqual([6000, 6665]);
    expect(listen).toHaveBeenCalledTimes(3);
  });

  it("gets past five refused ports in a row, from a system that gives them in order (#2931)", async () => {
    const closed: number[] = [];
    let next = 6665;
    const listen = async () => {
      const port = next++;
      return { port, close: () => void closed.push(port) };
    };

    expect((await onUsablePort(listen)).port).toBe(6670);
    expect(closed).toEqual([6665, 6666, 6667, 6668, 6669]);
  });

  it("reaches a usable port even when every refused one is given first (#2931)", async () => {
    const closed: number[] = [];
    const ports = [...REFUSED_PORTS, 50_123];
    const listen = async () => {
      const port = ports.shift() ?? 0;
      return { port, close: () => void closed.push(port) };
    };

    expect((await onUsablePort(listen)).port).toBe(50_123);
    expect(closed).toEqual([...REFUSED_PORTS]);
  });

  it("gives up on a system that only gives refused ports, closing each", async () => {
    const close = vi.fn();
    const tries = REFUSED_PORTS.size + 1;
    await expect(onUsablePort(async () => ({ port: 10080, close }))).rejects.toThrow(
      `Only ports browsers refuse after ${tries} tries, the last 10080`,
    );
    expect(close).toHaveBeenCalledTimes(tries);
  });
});

describe("listenOnUsablePort and usablePort (#1492)", () => {
  it("listens on a port the system picks that browsers reach", async () => {
    const server = createServer((_request, response) => response.end("ok"));
    const port = await listenOnUsablePort(server, "127.0.0.1");
    try {
      expect(REFUSED_PORTS.has(port)).toBe(false);
      expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe("ok");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("rejects when the server can't listen there", async () => {
    await expect(listenOnUsablePort(createServer(), "203.0.113.1")).rejects.toThrow();
  });

  it("gives a closed port that browsers reach", async () => {
    const port = await usablePort();
    expect(REFUSED_PORTS.has(port)).toBe(false);
    await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
  });
});
