import { createServer, type Server } from "node:net";

// Ports a browser or Node's `fetch` reaches (`@webforge/publish/ports`, #1492): never one they
// refuse. Imports nothing else of publishing, so main's start-up and the tests that take it load
// no FTP, SFTP or Netlify code.

/**
 * The ports `fetch` and the browsers refuse to reach: the Fetch standard's "bad port" list
 * (https://fetch.spec.whatwg.org/#port-blocking), which Node's `fetch` (undici) and Chromium
 * (`ERR_UNSAFE_PORT`) both keep. A port the system picks (`listen(0)`) is drawn from its dynamic
 * range, which is 49152 to 65535 by default but starts at 1024 where Docker Desktop, WSL or
 * Hyper-V have set it: there it can be one of these.
 */
export const REFUSED_PORTS: ReadonlySet<number> = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102,
  103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465,
  512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993,
  995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668,
  6669, 6679, 6697, 10080,
]);

/**
 * How many ports the system is asked for before giving up: one more than there are refused ports, so
 * a system that gives a different one each time, in any order, must give a usable one by then. Five
 * weren't enough: Windows can give ports in order, and 6665 to 6669 are all refused (#2931).
 */
const TRIES = REFUSED_PORTS.size + 1;

/** A listener: anything that listens on a port the system picks and can be closed again. */
type Listening = { readonly port: number; readonly close: () => Promise<void> | void };

/**
 * Calls `listen` (which listens on a port the system picks, `0`) until the port it gets is one
 * `fetch` and the browsers reach, closing each refused one. What `listen` gave, the last time.
 */
export async function onUsablePort<T extends Listening>(listen: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const listening = await listen();
    if (!REFUSED_PORTS.has(listening.port)) return listening;
    await listening.close();
    if (attempt === TRIES) {
      throw new Error(
        `Only ports browsers refuse after ${TRIES} tries, the last ${listening.port}`,
      );
    }
  }
}

/** `server` listening at `host` on a port the system picks and browsers reach. Its port. */
export async function listenOnUsablePort(server: Server, host: string): Promise<number> {
  const { port } = await onUsablePort(async () => {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, host, () => {
        server.off("error", reject);
        resolve();
      });
    });
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("Not a TCP listener");
    return {
      port: address.port,
      close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    };
  });
  return port;
}

/**
 * A port nothing listens on at `host` that browsers reach: one a listener had, closed again. For
 * a test that needs a closed port, or that hands a port to code that listens on it itself.
 */
export async function usablePort(host = "127.0.0.1"): Promise<number> {
  const server = createServer();
  const port = await listenOnUsablePort(server, host);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}
