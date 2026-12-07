import { spawn } from "node:child_process";
import { connect, createServer, type Socket } from "node:net";
import { constants } from "node:os";
import { basename, resolve } from "node:path";
import { z } from "zod";

// The machine's heavy-run lock (#2131): one heavy run at a time on a shared machine, claimed by
// the run itself rather than checked before it (CLAUDE.md, _One heavy run at a time on a shared
// machine_). Imported as `@webforge/tools/lib/heavy-run-lock` by `heavy-run.ts`, which each heavy
// script in the root package.json starts, and by `machine-busy.ts`.
//
// The lock is a listening port on 127.0.0.1, not a file. Only one process can listen on it, and
// the system closes it however that process ends (exit, Ctrl+C, a crash, being killed outright),
// so a lock whose owner has gone can't happen and there's nothing to take over. Whoever connects
// is told who holds it: the greeting line `webforge-heavy-run 1`, then one line of JSON, `{ run,
// worktree, pid, started }`, the worktree by its folder name only. A listener that doesn't answer
// that way within 2 seconds is something else, and the claim stops (exit 2) instead of waiting
// on it. Nothing is written to disk.

/** The port the lock listens on: private, below every system's ephemeral range (#2131). */
export const HEAVY_RUN_PORT = 28733;

/** The first line a holder sends to whoever connects. */
export const GREETING = "webforge-heavy-run 1";

/** Who holds the machine: the run, its worktree's folder name, its process and when it began. */
export type Holder = {
  readonly run: string;
  readonly worktree: string;
  readonly pid: number;
  readonly started: Date;
};

/** What the port says. */
export type Holding =
  | { readonly kind: "free" }
  | { readonly kind: "held"; readonly holder: Holder }
  | { readonly kind: "stranger"; readonly why: string };

/** A claim that's held until it's released (or its process ends). */
export type Lock = { readonly holder: Holder; readonly release: () => Promise<void> };

/** What a claim found: the machine is ours, someone else's, or the port is something else's. */
export type Claim =
  | { readonly kind: "claimed"; readonly lock: Lock }
  | { readonly kind: "held"; readonly holder: Holder }
  | { readonly kind: "stranger"; readonly why: string };

/** The claim found the port taken by something that isn't a heavy run's lock. */
export class StrangerOnPortError extends Error {
  readonly port: number;

  constructor(port: number, why: string) {
    super(
      `Port ${port} is taken by something else (${why}); set WEBFORGE_HEAVY_RUN_PORT to a free ` +
        "port, the same one in every session on this machine.",
    );
    this.port = port;
  }
}

const portSchema = z.coerce.number().int().min(1).max(65_535);

/** The lock's port: {@link HEAVY_RUN_PORT}, or `WEBFORGE_HEAVY_RUN_PORT` (for the tests). */
export function heavyRunPort(env: NodeJS.ProcessEnv): number {
  const given = env.WEBFORGE_HEAVY_RUN_PORT;
  if (given === undefined || given === "") return HEAVY_RUN_PORT;
  const parsed = portSchema.safeParse(given);
  if (!parsed.success) {
    throw new Error(`WEBFORGE_HEAVY_RUN_PORT must be a port number (1 to 65535), not ${given}.`);
  }
  return parsed.data;
}

/** True when a variable is set to something other than "", "0" or "false". */
function isSet(value: string | undefined): boolean {
  return value !== undefined && value !== "" && value !== "0" && value.toLowerCase() !== "false";
}

/**
 * Whether a run claims the machine: not on CI (`CI`), where each runner is its own machine, nor
 * inside a run that has claimed it already (`WEBFORGE_HEAVY_RUN`), so nothing waits on itself.
 */
export function shouldClaim(env: NodeJS.ProcessEnv): boolean {
  return !isSet(env.CI) && !isSet(env.WEBFORGE_HEAVY_RUN);
}

/** A path's last folder name: a holder never names more of a path than that. */
export function folderName(path: string): string {
  return (
    path
      .replace(/[\\/]+$/, "")
      .split(/[\\/]/)
      .at(-1) ?? ""
  );
}

/** The folder name of the checkout this file is in: the worktree a run here belongs to. */
export function thisWorktree(): string {
  return basename(resolve(import.meta.dirname, "../../.."));
}

/** "14:02", in local time. */
export function clock(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** What a waiting run prints: whom it waits for. */
export function waitingLine(holder: Holder): string {
  return `Waiting for ${holder.run} in ${holder.worktree}, since ${clock(holder.started)}.`;
}

const holderLine = z.object({
  run: z.string().min(1).max(200),
  worktree: z
    .string()
    .max(260)
    .regex(/^[^\\/]*$/, "a folder name, not a path"),
  pid: z.number().int().nonnegative(),
  started: z.iso.datetime({ offset: true }),
});

/** The most a holder's answer can be; anything longer isn't one. */
const MOST_ANSWER = 1024;

/** What an answer (the bytes a connection got, all of them) says about the port. */
export function parseAnswer(text: string): Holding {
  const lines = text.split("\n");
  if (lines.length < 3) return { kind: "stranger", why: "it didn't answer as a heavy run does" };
  if (lines[0] !== GREETING) return { kind: "stranger", why: "it answered something else" };
  try {
    const parsed = holderLine.safeParse(JSON.parse(lines[1] ?? ""));
    if (!parsed.success) return { kind: "stranger", why: "its answer named no heavy run" };
    return { kind: "held", holder: { ...parsed.data, started: new Date(parsed.data.started) } };
  } catch {
    return { kind: "stranger", why: "its answer named no heavy run" };
  }
}

/** How long {@link holderOf} waits: to connect, then for the answer. */
export type AskTimes = { readonly connectMs?: number; readonly answerMs?: number };

/**
 * Who holds the port: nobody (nothing listens), a heavy run (it greets and names itself within
 * `answerMs`, 2 seconds) or something else.
 */
export function holderOf(port: number, times: AskTimes = {}): Promise<Holding> {
  const { connectMs = 10_000, answerMs = 2_000 } = times;
  return new Promise((done) => {
    const socket = connect({ host: "127.0.0.1", port });
    let text = "";
    let finished = false;
    const finish = (holding: Holding) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      // The asker closes first, so the holder's side of the port is left with nothing waiting.
      socket.destroy();
      done(holding);
    };
    let timer = setTimeout(
      () => finish({ kind: "stranger", why: "it didn't accept a connection" }),
      connectMs,
    );
    socket.setEncoding("utf8");
    socket.on("connect", () => {
      clearTimeout(timer);
      timer = setTimeout(() => finish({ kind: "stranger", why: "it didn't answer" }), answerMs);
    });
    socket.on("data", (chunk: string) => {
      text += chunk;
      if (text.split("\n").length >= 3) finish(parseAnswer(text));
      else if (text.length > MOST_ANSWER) finish(parseAnswer(text));
    });
    socket.on("close", () => finish(parseAnswer(text)));
    socket.on("error", (error: NodeJS.ErrnoException) =>
      finish(
        error.code === "ECONNREFUSED"
          ? { kind: "free" }
          : { kind: "stranger", why: `connecting failed: ${error.code ?? error.message}` },
      ),
    );
  });
}

/** Listens on the port as `holder`: the lock, or the error code that stopped it. */
function listen(holder: Holder, port: number): Promise<Lock | string> {
  const answer = `${GREETING}\n${JSON.stringify({ ...holder, started: holder.started.toISOString() })}\n`;
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    // An asker that never closes is cut off, without leaving the port anything to wait out.
    socket.setTimeout(5_000, () => socket.resetAndDestroy());
    socket.write(answer);
  });
  return new Promise((done) => {
    server.once("error", (error: NodeJS.ErrnoException) => done(error.code ?? error.message));
    server.listen({ host: "127.0.0.1", port, exclusive: true }, () => {
      server.removeAllListeners("error");
      server.on("error", () => {});
      let released: Promise<void> | undefined;
      done({
        holder,
        release: () => {
          released ??= new Promise((closed) => {
            for (const socket of sockets) socket.resetAndDestroy();
            server.close(() => closed());
          });
          return released;
        },
      });
    });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

/** Who claims: the run and its worktree (a folder name; a path is cut to its last folder). */
export type Claimant = { readonly run: string; readonly worktree: string; readonly pid: number };

/**
 * Claims the machine for `claimant` once: the lock (dated now), or who holds it, or that the port
 * is something else's. A holder that lets go while it's asked is tried again.
 */
export async function claim(
  claimant: Claimant,
  port: number,
  times: AskTimes = {},
): Promise<Claim> {
  const holder = (): Holder => ({
    run: claimant.run,
    worktree: folderName(claimant.worktree),
    pid: claimant.pid,
    started: new Date(),
  });
  let strangers = 0;
  for (let attempt = 0; attempt < 20; attempt++) {
    const listening = await listen(holder(), port);
    if (typeof listening !== "string") return { kind: "claimed", lock: listening };
    if (listening !== "EADDRINUSE") {
      return { kind: "stranger", why: `it can't be listened on: ${listening}` };
    }
    const holding = await holderOf(port, times);
    if (holding.kind === "held") return holding;
    // A stranger may be a holder starting or stopping: ask again, a little later, twice.
    if (holding.kind === "stranger" && ++strangers > 2) return holding;
    await sleep(holding.kind === "free" ? 10 : 200);
  }
  return { kind: "stranger", why: "it's in use, yet nothing answers on it" };
}

/** How {@link waitAndClaim} waits. */
export type WaitOptions = AskTimes & {
  readonly port: number;
  /** Told whom it waits for: at once, when the holder changes, and every `remindMs`. */
  readonly onWait: (holder: Holder) => void;
  /** How often to try again (3 seconds). */
  readonly pollMs?: number;
  /** How often to say again whom it waits for (3 minutes). */
  readonly remindMs?: number;
};

/**
 * Claims the machine, waiting for as long as another run holds it: it never gives up (a wait
 * that times out would start a heavy run beside another). Throws {@link StrangerOnPortError}
 * when the port is something else's.
 */
export async function waitAndClaim(claimant: Claimant, options: WaitOptions): Promise<Lock> {
  const { port, onWait, pollMs = 3_000, remindMs = 180_000 } = options;
  let told: { readonly key: string; readonly at: number } | undefined;
  for (;;) {
    const result = await claim(claimant, port, options);
    if (result.kind === "claimed") return result.lock;
    if (result.kind === "stranger") throw new StrangerOnPortError(port, result.why);
    const key = `${result.holder.pid} ${result.holder.started.toISOString()}`;
    if (told === undefined || told.key !== key || Date.now() - told.at >= remindMs) {
      onWait(result.holder);
      told = { key, at: Date.now() };
    }
    await sleep(pollMs);
  }
}

/** The exit code for a child's end: its own, or 128 + the signal's number when one ended it. */
export function exitCodeOf(code: number | null, signal: NodeJS.Signals | null): number {
  if (code !== null) return code;
  const number = signal === null ? undefined : constants.signals[signal];
  return number === undefined ? 1 : 128 + number;
}

/** What to spawn: a file and its arguments, through a shell only where Windows needs one. */
export type Invocation = {
  readonly file: string;
  readonly args: readonly string[];
  readonly shell: boolean;
};

/** cmd.exe's special characters that quoting doesn't make plain: `"` and `%` (and line ends). */
const CMD_UNQUOTABLE = /["%\r\n]/;

/** An argument for a cmd.exe command line, quoted when it needs to be, so it arrives unchanged. */
export function cmdArgument(arg: string): string {
  if (CMD_UNQUOTABLE.test(arg)) {
    throw new Error(
      `${JSON.stringify(arg)} can't pass through cmd.exe unchanged. Run it through its pnpm script, ` +
        "or a program by its .exe, which need no shell.",
    );
  }
  if (/^[\w\-./\\:=@+,]+$/.test(arg)) return arg;
  // Backslashes before the closing quote are doubled, or they'd escape it.
  return `"${arg.replace(/(\\+)$/, "$1$1")}"`;
}

/**
 * How to start `command` with `args` so each argument arrives as it is: directly, or on Windows
 * through cmd.exe for what isn't an `.exe` (a `.cmd` shim, such as npx's), quoted for it.
 */
export function invocation(
  command: string,
  args: readonly string[],
  platform: NodeJS.Platform,
): Invocation {
  if (platform !== "win32" || /\.exe$/i.test(command)) return { file: command, args, shell: false };
  return { file: [command, ...args].map(cmdArgument).join(" "), args: [], shell: true };
}

/** The program and leading arguments that run pnpm: the pnpm running this, when it's pnpm. */
export function pnpmCommand(
  env: NodeJS.ProcessEnv,
  nodePath: string,
  platform: NodeJS.Platform,
): { readonly command: string; readonly prefix: readonly string[] } {
  // pnpm names itself to the scripts it runs. npm and npx do too, so it's checked to be pnpm.
  const execPath = env.npm_execpath ?? "";
  const name = folderName(execPath).toLowerCase();
  if (/^pnpm\.[cm]?js$/.test(name)) return { command: nodePath, prefix: [execPath] };
  if (name === "pnpm.exe" || (name === "pnpm" && platform !== "win32")) {
    return { command: execPath, prefix: [] };
  }
  return { command: "pnpm", prefix: [] };
}

/** Signals passed on to the child. Ctrl+C reaches it from the terminal itself, as it did before. */
const PASSED_ON = ["SIGTERM", "SIGHUP"] as const;

/**
 * Runs `command` with `args`, its output straight through, and gives its exit code. SIGTERM and
 * SIGHUP are passed on (not on Windows, where killing it would leave its own children running);
 * SIGINT, which the terminal sends to the child too, only keeps this process until the child ends.
 */
export function runChild(
  command: string,
  args: readonly string[],
  options: { readonly env: NodeJS.ProcessEnv; readonly platform: NodeJS.Platform },
): Promise<number> {
  const call = invocation(command, args, options.platform);
  return new Promise((done, fail) => {
    const child = spawn(call.file, call.args, {
      stdio: "inherit",
      env: options.env,
      shell: call.shell,
    });
    const handlers = new Map<NodeJS.Signals, () => void>();
    const stopListening = () => {
      for (const [signal, handler] of handlers) process.off(signal, handler);
    };
    handlers.set("SIGINT", () => {});
    for (const signal of PASSED_ON) {
      handlers.set(signal, () => {
        if (options.platform !== "win32") child.kill(signal);
      });
    }
    for (const [signal, handler] of handlers) process.on(signal, handler);
    child.on("error", (error) => {
      stopListening();
      fail(error);
    });
    child.on("close", (code, signal) => {
      stopListening();
      done(exitCodeOf(code, signal));
    });
  });
}

/** A run that holds the machine while it goes. */
export type ClaimedRun = {
  /** What it's called in the holder's answer. */
  readonly run: string;
  readonly worktree: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly env: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
  readonly log: (line: string) => void;
  readonly pollMs?: number;
};

/**
 * Runs a command holding the machine: claims it (waiting while another run holds it, and saying
 * whom for), runs the command with `WEBFORGE_HEAVY_RUN=1` so a heavy run inside it doesn't claim
 * again, lets go and gives its exit code. On CI, or inside a run that holds it, it doesn't claim.
 */
export async function runClaimed(run: ClaimedRun): Promise<number> {
  const env = { ...run.env, WEBFORGE_HEAVY_RUN: "1" };
  const child = { env, platform: run.platform };
  if (!shouldClaim(run.env)) return runChild(run.command, run.args, child);
  const lock = await waitAndClaim(
    { run: run.run, worktree: run.worktree, pid: process.pid },
    {
      port: heavyRunPort(run.env),
      onWait: (holder) => run.log(waitingLine(holder)),
      ...(run.pollMs === undefined ? {} : { pollMs: run.pollMs }),
    },
  );
  try {
    return await runChild(run.command, run.args, child);
  } finally {
    await lock.release();
  }
}
