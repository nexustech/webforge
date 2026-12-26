import { type ChildProcess, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { join } from "node:path";
import { afterEach } from "vitest";

// What the heavy-run lock's tests share (#2131): a free port for each test, servers that are
// closed after it, the stand-in for pnpm, and running a script as a process.

/** The stand-in for pnpm (tools/test/fixtures/heavy-run/pnpm.cjs): what it records. */
export const PROBE_PNPM = join(import.meta.dirname, "../../test/fixtures/heavy-run/pnpm.cjs");

/** What the stand-in for pnpm recorded of one call. */
export type Probe = {
  readonly argv: readonly string[];
  readonly heavyRun: string | null;
  readonly portHeld: boolean;
};

/** Every call the stand-in for pnpm recorded, in order. */
export function readProbes(file: string): Probe[] {
  return JSON.parse(readFileSync(file, "utf8")) as Probe[];
}

/** The last call the stand-in for pnpm recorded. */
export function readProbe(file: string): Probe {
  const last = readProbes(file).at(-1);
  if (last === undefined) throw new Error(`${file} records no call`);
  return last;
}

/** Ports nothing listens on, each a different one, from the system's own pick. */
export async function freePorts(count: number): Promise<number[]> {
  const servers = Array.from({ length: count }, () => createServer());
  // All are open at once while their ports are read, so no two get the same one.
  await Promise.all(
    servers.map(
      (server) => new Promise<void>((done) => server.listen({ host: "127.0.0.1", port: 0 }, done)),
    ),
  );
  const ports = servers.map((server) => {
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("no port");
    return address.port;
  });
  await Promise.all(
    servers.map((server) => new Promise<void>((done) => server.close(() => done()))),
  );
  return ports;
}

/** A port nothing listens on, from the system's own pick. */
export async function freePort(): Promise<number> {
  const [port] = await freePorts(1);
  if (port === undefined) throw new Error("no port");
  return port;
}

/**
 * Starts servers on 127.0.0.1 that are closed after each test: `answer` is what each connection
 * gets, then the server closes it, or nothing (`undefined`) for a server that never answers. One
 * that answers `when` "asked" waits for its client to speak first, as a web server does.
 */
export function serverFactory(): (
  port: number,
  answer: string | undefined,
  when?: "connected" | "asked",
) => Promise<Server> {
  const open: { readonly server: Server; readonly sockets: Set<Socket> }[] = [];
  afterEach(async () => {
    for (const { server, sockets } of open.splice(0)) {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((done) => server.close(() => done()));
    }
  });
  return async (port, answer, when = "connected") => {
    const sockets = new Set<Socket>();
    const server = createServer((socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
      socket.on("error", () => {});
      // What the asker sends is read, so the connection closes once the asker closes its side.
      socket.resume();
      if (answer === undefined) return;
      if (when === "asked") socket.once("data", () => socket.end(answer));
      else socket.end(answer);
    });
    open.push({ server, sockets });
    await new Promise<void>((done) => server.listen({ host: "127.0.0.1", port }, done));
    return server;
  };
}

/** A finished process: its exit code and output. */
export type Ran = {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
};

/** Runs a Node script to its end. */
export function runNode(
  args: readonly string[],
  options: { readonly cwd?: string; readonly env: NodeJS.ProcessEnv },
): Promise<Ran> {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, args, { ...options, stdio: "pipe" });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", fail);
    child.on("close", (code) => done({ code, stdout, stderr }));
  });
}

/** The first line a process prints. */
export function firstLine(child: ChildProcess): Promise<string> {
  return new Promise((done, fail) => {
    let text = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      text += chunk.toString();
      const end = text.indexOf("\n");
      if (end >= 0) done(text.slice(0, end).trim());
    });
    child.on("error", fail);
    child.on("close", (code) => fail(new Error(`exited ${code} before a line: ${text}`)));
  });
}

/**
 * This process's environment on `port`, with `more`, and without what turns the claim off (CI, a
 * run inside a run). A claim in it doesn't scan the machine's processes
 * (`WEBFORGE_HEAVY_RUN_SCAN`) and joins no queue unless `more` gives it places (#2906), so it never
 * waits for a real run on the machine. Names are
 * compared ignoring case, as Windows does: a test run through npx has `NPM_EXECPATH`, which a
 * child would read for the `npm_execpath` given here.
 */
export function claimingEnv(port: number, more: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const set: NodeJS.ProcessEnv = {
    WEBFORGE_HEAVY_RUN_PORT: String(port),
    WEBFORGE_HEAVY_RUN_PLACES: "",
    WEBFORGE_HEAVY_RUN_SCAN: "0",
    ...more,
  };
  const dropped = new Set(
    ["ci", "webforge_heavy_run", ...Object.keys(set)].map((key) => key.toLowerCase()),
  );
  const kept = Object.entries(process.env).filter(([key]) => !dropped.has(key.toLowerCase()));
  return { ...Object.fromEntries(kept), ...set };
}
