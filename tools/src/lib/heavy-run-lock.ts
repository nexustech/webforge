import { execFile, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:os";
import { basename, resolve } from "node:path";
import { isatty } from "node:tty";
import {
  heavyRunPlaces,
  joinQueue,
  QUEUE_POLL_MS,
  type Queue,
  type Waiter,
} from "@webforge/tools/lib/heavy-run-places";
import { type AskTimes, askPort, listenOn, portSchema } from "@webforge/tools/lib/heavy-run-port";
import { type HeavyRun, scanMachine } from "@webforge/tools/lib/heavy-run-scan";
import { messageOf } from "@webforge/tools/lib/run";
import { z } from "zod";

// The machine's heavy-run lock (#2131): one heavy run at a time on a shared machine, claimed by
// the run itself rather than checked before it (CLAUDE.md, _One heavy run at a time on a shared
// machine_). Imported as `@webforge/tools/lib/heavy-run-lock` by `heavy-run.ts`, which each heavy
// script in the root package.json starts, and by `machine-busy.ts`.
//
// The lock is a listening port on 127.0.0.1, not a file. Only one process can listen on a port,
// and the system closes it however that process ends (exit, Ctrl+C, a crash, being killed
// outright), so a lock whose owner has gone can't happen and there's nothing to take over. Whoever
// connects is told who holds it: the greeting line `webforge-heavy-run 1`, then one line of JSON,
// `{ run, worktree, pid, started, checking }`, the worktree by its folder name only. Nothing is
// written to disk.
//
// The port is the first of a fixed list of five, the same for every claimer, that can be listened
// on. One that's reserved (Windows reserves ranges for Hyper-V and WSL, which change on restart,
// and its dynamic range can start at 1024) or used by another program is skipped: one that can't
// be listened on, or whose listener answers with something other than the greeting. A listener
// that doesn't answer in time may be a holder on a busy machine, so the claim waits and asks
// again; only once it has stayed silent for a minute while the process scan finds no heavy run is
// it skipped as something else's (a Docker or WSL port proxy with nothing behind it, say). A
// claimer that gets a port then looks at the others, and lets go if a holder sits on one of them,
// or one doesn't answer in time (unless it's been skipped so), so two claimers that a passing
// stranger sent to different ports can't both run. Until it has looked, its answer says
// `"checking": true`, and who holds the lock is one that has looked. With all five unusable the
// claim stops (exit 2), saying what to do.
//
// Holding the lock, a claim then scans the machine's processes (`heavy-run-scan.ts`) before it
// starts its run, leaving out its own: while the scan finds a heavy run, one not started through
// the scripts or left going by a claimer that was killed, it lets go and waits for it.
//
// Who tries for the lock is settled first (#2906): a waiting run has a place in a queue
// (`heavy-run-places.ts`), and claims only while no live run that asked before it is waiting, so the
// machine goes to runs in the order they asked. The queue never decides who runs. That's the lock's
// alone, so a fault in the queue can cost a run its turn but can't let two run at once. A worktree
// from before the queue claims whenever the machine is free, as every run did then.
//
// A run can take a first step before it claims (#2722): the static checks, which fail fast and
// hold no one up, so a typo never waits its turn only to fail. The run asks for the machine once
// that passes (its place in the queue dates from then), and skips the step when it claims, unless
// the worktree changed while it waited (`worktreeState`): then it runs in full, the step included.

/**
 * The ports the lock may listen on, in order, on 127.0.0.1 (#2131): the first that can be listened
 * on is the lock. None is a port browsers refuse (`@webforge/publish`'s `REFUSED_PORTS`).
 */
export const HEAVY_RUN_PORTS: readonly number[] = [28733, 28743, 28753, 28763, 28773];

/** The first line a holder sends to whoever connects. */
export const GREETING = "webforge-heavy-run 1";

/** Who holds the machine: the run, its worktree's folder name, its process and when it began. */
export type Holder = {
  readonly run: string;
  readonly worktree: string;
  readonly pid: number;
  readonly started: Date;
};

/**
 * What a port says: nobody listens; a heavy run holds it (`checking` while it hasn't yet looked
 * at the other ports, so it may let go); something else, which answered otherwise; or no answer in
 * time, which may be a holder on a busy machine and is never taken for something else.
 */
export type Holding =
  | { readonly kind: "free" }
  | { readonly kind: "held"; readonly holder: Holder; readonly checking?: true }
  | { readonly kind: "stranger"; readonly why: string }
  | { readonly kind: "unknown"; readonly why: string };

/** A port that's something else's, and why it's taken for one. */
export type Stranger = { readonly port: number; readonly why: string };

/** A port whose listener didn't answer in time, and how. */
type Unanswered = { readonly port: number; readonly why: string };

/**
 * What the lock's ports say: who holds it and on which port; nobody; that a port didn't answer in
 * time (so it may be held); or that every one is a stranger's. Every stranger is listed.
 */
export type PortsHolding =
  | { readonly kind: "free"; readonly strangers: readonly Stranger[] }
  | {
      readonly kind: "held";
      readonly holder: Holder;
      readonly port: number;
      readonly checking?: true;
      readonly strangers: readonly Stranger[];
    }
  | {
      readonly kind: "unknown";
      readonly unanswered: readonly Unanswered[];
      readonly strangers: readonly Stranger[];
      /** Whether another port is free: if not, every port is unanswered or a stranger's. */
      readonly anyFree: boolean;
    }
  | { readonly kind: "stranger"; readonly strangers: readonly Stranger[] };

/** A claim that's held until it's released (or its process ends). */
export type Lock = {
  readonly holder: Holder;
  readonly port: number;
  readonly release: () => Promise<void>;
};

/**
 * What a claim found: the machine is ours; someone else's; a port that didn't answer in time; or
 * every port is something else's. `backedOff` says it got a port and let go of it again, having
 * found another holder, or a port that didn't answer, on one of the others.
 */
export type Claim =
  | { readonly kind: "claimed"; readonly lock: Lock }
  | { readonly kind: "held"; readonly holder: Holder; readonly backedOff?: true }
  | {
      readonly kind: "unknown";
      readonly port: number;
      readonly why: string;
      readonly backedOff?: true;
    }
  | { readonly kind: "stranger"; readonly strangers: readonly Stranger[] };

/** The claim found every port the lock may use taken by something that isn't a heavy run's lock. */
export class StrangerOnPortError extends Error {
  readonly strangers: readonly Stranger[];

  constructor(strangers: readonly Stranger[]) {
    const [only] = strangers;
    const found =
      strangers.length === 1 && only !== undefined
        ? `Port ${only.port} is taken by something else (${only.why}).`
        : "Every port the heavy-run lock can use is taken by something else: " +
          `${strangers.map((each) => `${each.port} (${each.why})`).join(", ")}.`;
    super(
      `${found} On Windows, \`netsh int ipv4 show excludedportrange protocol=tcp\` lists the ` +
        "ports the system has reserved. Set WEBFORGE_HEAVY_RUN_PORT to a free port, the same one " +
        "in every session on this machine (and WEBFORGE_HEAVY_RUN_PLACES to a few more, " +
        "comma-separated, for waiting runs to keep their order).",
    );
    this.strangers = strangers;
  }
}

/**
 * The lock's ports: {@link HEAVY_RUN_PORTS}, or only `WEBFORGE_HEAVY_RUN_PORT` when it's set (for
 * a machine where all five are unusable, and for the tests).
 */
export function heavyRunPorts(env: NodeJS.ProcessEnv): readonly number[] {
  const given = env.WEBFORGE_HEAVY_RUN_PORT;
  if (given === undefined || given === "") return HEAVY_RUN_PORTS;
  const parsed = portSchema.safeParse(given);
  if (!parsed.success) {
    throw new Error(`WEBFORGE_HEAVY_RUN_PORT must be a port number (1 to 65535), not ${given}.`);
  }
  return [parsed.data];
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

/** What a claim waits for. */
export type Waiting =
  /** Another run holds the lock. */
  | { readonly kind: "held"; readonly holder: Holder }
  /**
   * Runs that asked before this one are waiting too, in the order they'll go; and who holds the
   * lock, unless nobody does or it's one of them, about to start.
   */
  | {
      readonly kind: "behind";
      readonly ahead: readonly Waiter[];
      readonly holder: Holder | undefined;
    }
  /** One of the lock's ports accepts connections but doesn't answer, not yet for a minute. */
  | { readonly kind: "unanswered"; readonly port: number }
  /** Not a wait: a port that never answered, with no heavy run going, is skipped from now on. */
  | { readonly kind: "skipping"; readonly port: number }
  /** The process scan finds heavy runs that hold no lock. */
  | { readonly kind: "running"; readonly runs: readonly HeavyRun[] }
  /** The process list couldn't be read. */
  | { readonly kind: "unscanned"; readonly why: string };

/** "a", "a and b", "a, b and c". */
function listed(items: readonly string[]): string {
  const last = items.at(-1) ?? "";
  return items.length <= 1 ? last : `${items.slice(0, -1).join(", ")} and ${last}`;
}

/** "Waiting for e2e in stream-a, since 14:02." */
function heldLine(holder: Holder): string {
  return `Waiting for ${holder.run} in ${holder.worktree}, since ${clock(holder.started)}.`;
}

/** What a waiting run prints: whom it waits for. */
export function waitingLine(waiting: Waiting): string {
  switch (waiting.kind) {
    case "held":
      return heldLine(waiting.holder);
    case "behind": {
      const { ahead, holder } = waiting;
      const names = ahead.map((each) => `${each.run} in ${each.worktree} (${clock(each.since)})`);
      return (
        `${holder === undefined ? "Waiting its turn." : heldLine(holder)} ` +
        `${ahead.length === 1 ? "1 run" : `${ahead.length} runs`} asked before this one: ` +
        `${listed(names)}.`
      );
    }
    case "unanswered":
      return (
        `Waiting: port ${waiting.port} accepts connections but doesn't answer; waiting up to a ` +
        "minute in case it's a heavy run starting, then skipping it."
      );
    case "skipping":
      return (
        `Skipping port ${waiting.port}: it accepts connections but never answers, and no heavy ` +
        "run is going, so it's something else's."
      );
    case "running": {
      const names = waiting.runs.map((each) => {
        const where =
          each.worktree === undefined ? "an unknown worktree" : folderName(each.worktree);
        return `${each.run} in ${where}${each.started === undefined ? "" : ` (since ${clock(each.started)})`}`;
      });
      const one = waiting.runs.length === 1;
      return (
        `Waiting for ${listed(names)}, which ${one ? "runs" : "run"} without holding the lock ` +
        `(pnpm machine-busy lists ${one ? "it" : "them"}).`
      );
    }
    case "unscanned":
      return `Waiting: the process list couldn't be read (${waiting.why}); trying again.`;
  }
}

/** What a wait is told again only when it changes, or as a reminder. */
function waitingKey(waiting: Waiting): string {
  switch (waiting.kind) {
    case "held":
      return `held ${waiting.holder.pid} ${waiting.holder.started.toISOString()}`;
    // Not by the holder: a slow answer from one, or the moment between two, is no news.
    case "behind":
      return `behind ${waiting.ahead.map((each) => each.pid).join(" ")}`;
    case "unanswered":
    case "skipping":
      return `${waiting.kind} ${waiting.port}`;
    case "running":
      return `running ${waiting.runs
        .map((each) => `${each.run} ${each.worktree} ${each.started?.toISOString()}`)
        .join(", ")}`;
    case "unscanned":
      return `unscanned ${waiting.why}`;
  }
}

const holderLine = z.object({
  run: z.string().min(1).max(200),
  worktree: z
    .string()
    .max(260)
    .regex(/^[^\\/]*$/, "a folder name, not a path"),
  pid: z.number().int().nonnegative(),
  started: z.iso.datetime({ offset: true }),
  checking: z.boolean().optional(),
});

/** What an answer (the bytes a connection got, all of them) says about the port. */
export function parseAnswer(text: string): Holding {
  const lines = text.split("\n");
  if (lines.length < 3) return { kind: "stranger", why: "it didn't answer as a heavy run does" };
  if (lines[0] !== GREETING) return { kind: "stranger", why: "it answered something else" };
  try {
    const parsed = holderLine.safeParse(JSON.parse(lines[1] ?? ""));
    if (!parsed.success) return { kind: "stranger", why: "its answer named no heavy run" };
    const { checking, ...holder } = parsed.data;
    return {
      kind: "held",
      holder: { ...holder, started: new Date(holder.started) },
      ...(checking === true ? { checking } : {}),
    };
  } catch {
    return { kind: "stranger", why: "its answer named no heavy run" };
  }
}

/**
 * Who holds the port: nobody (nothing listens), a heavy run (it greets and names itself within
 * `answerMs`, 2 seconds), something else (it answered otherwise), or unknown: no answer by the
 * time the connection timed out, was reset or closed, which a holder on a busy machine can give.
 */
export async function holderOf(port: number, times: AskTimes = {}): Promise<Holding> {
  const asked = await askPort(port, times);
  return asked.kind === "answered" ? parseAnswer(asked.text) : asked;
}

/** A port's holder, and whether it's still checking. */
type HeldPort = { readonly port: number; readonly holder: Holder; readonly checking?: true };

/**
 * The holder among what the ports said: one that has looked at the other ports before one still
 * looking (which may let go), then the one that began first.
 */
function runningHolder(
  holdings: readonly { readonly port: number; readonly holding: Holding }[],
): HeldPort | undefined {
  const held = holdings.flatMap(({ port, holding }): HeldPort[] =>
    holding.kind === "held"
      ? [{ port, holder: holding.holder, ...(holding.checking ? { checking: true } : {}) }]
      : [],
  );
  return held.toSorted(
    (one, other) =>
      Number(one.checking === true) - Number(other.checking === true) ||
      one.holder.started.getTime() - other.holder.started.getTime(),
  )[0];
}

/** Asks each of `ports` at once. */
function ask(
  ports: readonly number[],
  times: AskTimes,
): Promise<{ readonly port: number; readonly holding: Holding }[]> {
  return Promise.all(ports.map(async (port) => ({ port, holding: await holderOf(port, times) })));
}

/** The ports that didn't answer in time, among what the ports said. */
function unansweredIn(
  holdings: readonly { readonly port: number; readonly holding: Holding }[],
): Unanswered[] {
  return holdings.flatMap(({ port, holding }) =>
    holding.kind === "unknown" ? [{ port, why: holding.why }] : [],
  );
}

/**
 * Who holds the lock, asking each of `ports` at once: the running holder (one that has looked at
 * the other ports first, then the earliest), else that a port didn't answer in time (so it may be
 * held), else nobody when any port is free, else that every one is a stranger. Every stranger is
 * listed either way.
 */
export async function holderOfAny(
  ports: readonly number[],
  times: AskTimes = {},
): Promise<PortsHolding> {
  const holdings = await ask(ports, times);
  const strangers = holdings.flatMap(({ port, holding }) =>
    holding.kind === "stranger" ? [{ port, why: holding.why }] : [],
  );
  const held = runningHolder(holdings);
  if (held !== undefined) return { kind: "held", ...held, strangers };
  const unanswered = unansweredIn(holdings);
  const anyFree = holdings.some(({ holding }) => holding.kind === "free");
  if (unanswered.length > 0) return { kind: "unknown", unanswered, strangers, anyFree };
  return anyFree ? { kind: "free", strangers } : { kind: "stranger", strangers };
}

/** A port listened on: the lock, answering as checking until `passed` says it has looked. */
type Listening = { readonly lock: Lock; readonly passed: () => void };

/** Listens on the port as `holder`, or gives the error code that stopped it. */
async function listen(holder: Holder, port: number): Promise<Listening | string> {
  let checking = true;
  const listening = await listenOn(
    port,
    () =>
      `${GREETING}\n${JSON.stringify({ ...holder, started: holder.started.toISOString(), checking })}\n`,
  );
  if (typeof listening === "string") return listening;
  return {
    lock: { holder, port, release: listening.release },
    passed: () => {
      checking = false;
    },
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

/** Who claims: the run and its worktree (a folder name; a path is cut to its last folder). */
export type Claimant = { readonly run: string; readonly worktree: string; readonly pid: number };

/** Why a port that accepts connections but never answers is taken for something else's. */
export const SILENT = "it accepts connections but never answers";

/**
 * How {@link claim} asks: the times, and what {@link waitAndClaim} has learnt across claims.
 */
export type ClaimOptions = AskTimes & {
  /**
   * Ports that have accepted connections without answering for {@link UNKNOWN_PORT_GRACE_MS}
   * while no heavy run was going: no answer from one is something else's, not a holder's.
   */
  readonly silent?: ReadonlySet<number>;
  /** Told what each port said, each time it's asked, and "free" when it's listened on. */
  readonly observe?: (port: number, holding: Holding) => void;
};

/**
 * Claims one port for `claimant` once: the port listened on (dated now), or who holds it, or that
 * it didn't answer in time, or that it's something else's. A holder that lets go while it's asked
 * is tried again, and so is a port that doesn't answer, twice. A silent port's no answer is
 * something else's.
 */
async function claimPort(
  claimant: Claimant,
  port: number,
  options: ClaimOptions,
): Promise<({ readonly kind: "claimed" } & Listening) | Exclude<Holding, { kind: "free" }>> {
  const holder = (): Holder => ({
    run: claimant.run,
    worktree: folderName(claimant.worktree),
    pid: claimant.pid,
    started: new Date(),
  });
  let unanswered = 0;
  for (let attempt = 0; attempt < 20; attempt++) {
    const listening = await listen(holder(), port);
    if (typeof listening !== "string") {
      options.observe?.(port, { kind: "free" });
      return { kind: "claimed", ...listening };
    }
    if (listening !== "EADDRINUSE") {
      return { kind: "stranger", why: `it can't be listened on: ${listening}` };
    }
    const holding = await holderOf(port, options);
    options.observe?.(port, holding);
    if (holding.kind === "held" || holding.kind === "stranger") return holding;
    if (holding.kind === "unknown" && options.silent?.has(port)) {
      return { kind: "stranger", why: SILENT };
    }
    // No answer may be a holder starting, stopping or slow: ask again, a little later, twice.
    if (holding.kind === "unknown" && ++unanswered > 2) return holding;
    await sleep(holding.kind === "free" ? 10 : 200);
  }
  return { kind: "stranger", why: "it's in use, yet nothing listens on it" };
}

/**
 * Claims the machine for `claimant` once, on the first of `ports` that isn't something else's: the
 * lock, or who holds it, or a port that didn't answer in time, or that every port is something
 * else's. Having got a port, it looks at the others and lets go if a holder sits on one (one still
 * looking too) or one doesn't answer in time (unless it's silent: `options.silent`). Each listens
 * before it looks, so of two claimers on different ports the later one always sees the other:
 * they never both run (both may let go, which is why {@link waitAndClaim} waits a random while
 * after letting go).
 */
export async function claim(
  claimant: Claimant,
  ports: readonly number[],
  options: ClaimOptions = {},
): Promise<Claim> {
  const strangers: Stranger[] = [];
  for (const port of ports) {
    const result = await claimPort(claimant, port, options);
    if (result.kind === "held") return { kind: "held", holder: result.holder };
    if (result.kind === "unknown") return { kind: "unknown", port, why: result.why };
    if (result.kind === "stranger") {
      strangers.push({ port, why: result.why });
      continue;
    }
    const others = await ask(
      ports.filter((other) => other !== port),
      options,
    );
    for (const other of others) options.observe?.(other.port, other.holding);
    const held = runningHolder(others);
    if (held !== undefined) {
      await result.lock.release();
      return { kind: "held", holder: held.holder, backedOff: true };
    }
    const [unanswered] = unansweredIn(others).filter((each) => !options.silent?.has(each.port));
    if (unanswered !== undefined) {
      await result.lock.release();
      return { kind: "unknown", ...unanswered, backedOff: true };
    }
    result.passed();
    return { kind: "claimed", lock: result.lock };
  }
  return { kind: "stranger", strangers };
}

/** The machine's heavy runs besides the claimer's own: what a claim waits on, holding the lock. */
export type Scan = () => Promise<readonly HeavyRun[]>;

/** How {@link waitAndClaim} waits. */
export type WaitOptions = AskTimes & {
  readonly ports: readonly number[];
  /** The queue's ports ({@link heavyRunPlaces}); none for a wait that keeps no order. */
  readonly places: readonly number[];
  /** Told whom it waits for: at once, when that changes, and every `remindMs`. */
  readonly onWait: (waiting: Waiting) => void;
  /** How often the first in the queue tries again (half a second). */
  readonly pollMs?: number;
  /** How often one with others ahead of it in the queue asks again ({@link QUEUE_POLL_MS}). */
  readonly queuePollMs?: number;
  /** How often to say again whom it waits for (3 minutes). */
  readonly remindMs?: number;
  /**
   * How long to wait, at random between the two, after letting go of a port because another
   * holder sat on one (half a second to 3 seconds): two claimers that saw each other and both let
   * go then try again at different moments.
   */
  readonly backOffMs?: readonly [number, number];
  /**
   * The process scan, asked once the lock is held and before it's kept: while it finds a run (or
   * fails), the claim lets go, waits `scanPollMs` and claims again. None when left out.
   */
  readonly scan?: Scan;
  /** How often to scan again while the scan finds a run (15 seconds). */
  readonly scanPollMs?: number;
  /** How long a port may not answer before it can be skipped ({@link UNKNOWN_PORT_GRACE_MS}). */
  readonly unknownGraceMs?: number;
};

/**
 * How long a port of the lock's may accept connections without answering before a claim skips
 * it, if no heavy run is going then (a minute). A holder answers within 2 seconds unless the
 * machine is very busy, and then its run shows in the process scan; one still checking answers
 * too. A listener that accepts and stays silent past this (a Docker or WSL port proxy with nothing
 * behind it, say) is something else's.
 */
export const UNKNOWN_PORT_GRACE_MS = 60_000;

/** What the scan says to wait for: the runs it finds, its failure, or nothing. */
async function scanned(scan: Scan): Promise<Waiting | undefined> {
  try {
    const runs = await scan();
    return runs.length === 0 ? undefined : { kind: "running", runs };
  } catch (error) {
    return { kind: "unscanned", why: messageOf(error) };
  }
}

/**
 * What a run with others ahead of it waits for: them, and the lock's holder, asked only to say so.
 * One of them holding the lock is about to start, or let go again if the scan finds a run.
 */
async function behind(ahead: readonly Waiter[], options: WaitOptions): Promise<Waiting> {
  const found = await holderOfAny(options.ports, options);
  const holder = found.kind === "held" ? found.holder : undefined;
  const isAhead = ahead.some((each) => each.pid === holder?.pid);
  return { kind: "behind", ahead, holder: isAhead ? undefined : holder };
}

/**
 * Claims the machine once it's `claimant`'s turn: it joins the queue, tries for the lock only while
 * no live run that asked before it is waiting (#2906), and leaves the queue once it keeps the lock.
 * It waits for as long as another run holds the machine, a port doesn't answer, or the
 * scan finds a run: it never gives up (a wait that times out would start a heavy run beside
 * another). A port that hasn't answered for `unknownGraceMs` is skipped from then on, if the scan
 * then finds no run (or there's no scan). Throws {@link StrangerOnPortError} when every port is
 * something else's.
 */
export async function waitAndClaim(claimant: Claimant, options: WaitOptions): Promise<Lock> {
  const { run, worktree, pid } = claimant;
  const queue = joinQueue(
    { run, worktree: folderName(worktree), pid, since: new Date() },
    {
      ports: options.places,
      connectMs: options.connectMs,
      answerMs: options.answerMs,
      ...(options.queuePollMs === undefined ? {} : { pollMs: options.queuePollMs }),
    },
  );
  try {
    return await claimInTurn(claimant, queue, options);
  } finally {
    await queue.leave();
  }
}

/** {@link waitAndClaim}, in `queue`. */
async function claimInTurn(claimant: Claimant, queue: Queue, options: WaitOptions): Promise<Lock> {
  const {
    ports,
    onWait,
    scan,
    pollMs = 500,
    queuePollMs = QUEUE_POLL_MS,
    remindMs = 180_000,
    backOffMs = [500, 3_000],
    scanPollMs = 15_000,
    unknownGraceMs = UNKNOWN_PORT_GRACE_MS,
  } = options;
  // When each port began not answering, and those found silent, across this wait's claims.
  const unansweredSince = new Map<number, number>();
  const silent = new Set<number>();
  const observe = (port: number, holding: Holding) => {
    if (holding.kind !== "unknown") {
      unansweredSince.delete(port);
      silent.delete(port);
    } else if (!unansweredSince.has(port)) {
      unansweredSince.set(port, Date.now());
    }
  };
  let told: { readonly key: string; readonly at: number } | undefined;
  const tell = (waiting: Waiting) => {
    const key = waitingKey(waiting);
    if (told === undefined || told.key !== key || Date.now() - told.at >= remindMs) {
      onWait(waiting);
      told = { key, at: Date.now() };
    }
  };
  const [least, most] = backOffMs;
  for (;;) {
    const ahead = await queue.ahead();
    if (ahead.length > 0) {
      tell(await behind(ahead, options));
      await sleep(queuePollMs);
      continue;
    }
    const result = await claim(claimant, ports, { ...options, silent, observe });
    if (result.kind === "stranger") throw new StrangerOnPortError(result.strangers);
    if (result.kind === "claimed") {
      const waiting = scan === undefined ? undefined : await scanned(scan);
      if (waiting === undefined) return result.lock;
      // It lets go while it waits, so a claim never names a run that isn't going.
      await result.lock.release();
      tell(waiting);
      await sleep(scanPollMs);
      continue;
    }
    if (result.kind === "unknown") {
      const since = unansweredSince.get(result.port) ?? Date.now();
      if (Date.now() - since >= unknownGraceMs) {
        // Past the grace, a port that still doesn't answer is a holder's only if its run shows.
        const waiting = scan === undefined ? undefined : await scanned(scan);
        if (waiting === undefined) {
          silent.add(result.port);
          tell({ kind: "skipping", port: result.port });
        } else {
          tell(waiting);
          await sleep(scanPollMs);
        }
        continue;
      }
    }
    tell(
      result.kind === "held"
        ? { kind: "held", holder: result.holder }
        : { kind: "unanswered", port: result.port },
    );
    await sleep(result.backedOff ? least + Math.random() * (most - least) : pollMs);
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

/** The signals this process listens for while its child runs. */
const HANDLED = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/**
 * The signals passed on to the child: SIGTERM and SIGHUP, and SIGINT too without a terminal (a
 * background run, whose `kill -INT` reaches only this process); in a terminal, Ctrl+C reaches the
 * child from the terminal itself. None on Windows, where killing the child would leave its own
 * children running. The rest only keep this process until the child ends.
 */
export function passedOnSignals(
  platform: NodeJS.Platform,
  terminal: boolean,
): readonly NodeJS.Signals[] {
  if (platform === "win32") return [];
  return terminal ? ["SIGTERM", "SIGHUP"] : ["SIGINT", "SIGTERM", "SIGHUP"];
}

/** How many children {@link runChild} runs now. */
let childrenRunning = 0;

/**
 * Whether a run's child is going now (the first step or the run), rather than this process
 * waiting its turn: Ctrl+C then ends that child, which this process outlives.
 */
export function isChildRunning(): boolean {
  return childrenRunning > 0;
}

/** Runs `call`, its output straight through, and gives its exit code ({@link passedOnSignals}). */
function runChild(
  call: Invocation,
  options: {
    readonly env: NodeJS.ProcessEnv;
    readonly platform: NodeJS.Platform;
    readonly cwd?: string | undefined;
  },
): Promise<number> {
  const passed = passedOnSignals(options.platform, isatty(0));
  return new Promise((done, fail) => {
    const child = spawn(call.file, call.args, {
      stdio: "inherit",
      env: options.env,
      shell: call.shell,
      cwd: options.cwd,
    });
    childrenRunning++;
    let running = true;
    const handlers = new Map<NodeJS.Signals, () => void>();
    const stopListening = () => {
      if (running) childrenRunning--;
      running = false;
      for (const [signal, handler] of handlers) process.off(signal, handler);
    };
    for (const signal of HANDLED) {
      handlers.set(signal, passed.includes(signal) ? () => child.kill(signal) : () => {});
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

/**
 * The process scan a claim waits on: the machine's heavy runs other than this process's own (it
 * and its ancestors), or none when `WEBFORGE_HEAVY_RUN_SCAN` is "0", for the tests' processes,
 * which mustn't wait for the machine's real runs.
 */
export function machineScan(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): Scan | undefined {
  if (env.WEBFORGE_HEAVY_RUN_SCAN === "0") return undefined;
  return () => scanMachine({ platform, self: process.pid });
}

/** How a {@link worktreeState} that couldn't be read begins. */
const UNREAD = "unread ";

/**
 * What a worktree holds, as a string that changes when it does (#2722): its HEAD, its changes
 * since HEAD (or, before the first commit, all its tracked files) and its untracked files, names
 * and contents. A read that fails (a folder git can't read, a diff over its buffer, an untracked
 * nested repository, which `hash-object` refuses) gives a value no other read equals, so the
 * change is never missed. Its git calls run in parallel and never block: a holder reads it while
 * it must still answer the lock's callers.
 */
export async function worktreeState(cwd: string): Promise<string> {
  const git = (args: readonly string[], input = "") =>
    new Promise<Buffer | undefined>((done) => {
      const child = execFile(
        "git",
        args,
        { cwd, encoding: "buffer", maxBuffer: 256 * 1024 * 1024 },
        (error, stdout) => done(error === null ? stdout : undefined),
      );
      // Git may end before it reads its input (it refuses a path): the callback says it failed.
      child.stdin?.on("error", () => {});
      child.stdin?.end(input);
    });
  // Before the first commit there's no HEAD: the changes are then from the empty tree.
  const [head, untracked] = await Promise.all([
    git(["rev-parse", "--verify", "--quiet", "HEAD"]).then(
      (found) => found ?? git(["hash-object", "-t", "tree", "--stdin"]),
    ),
    git(["ls-files", "--others", "--exclude-standard", "-z"]),
  ]);
  const base = head?.toString("utf8").trim();
  const names = untracked?.toString("utf8").split("\0").filter(Boolean) ?? [];
  const [diff, contents] = await Promise.all([
    base ? git(["diff", base, "--binary", "--no-ext-diff"]) : undefined,
    names.length === 0 ? Buffer.alloc(0) : git(["hash-object", "--stdin-paths"], names.join("\n")),
  ]);
  const parts = [head, diff, untracked, contents];
  if (!parts.every((part) => part !== undefined)) return `${UNREAD}${randomUUID()}`;
  const hash = createHash("sha256");
  for (const part of parts) {
    hash.update(part).update("\0");
  }
  return hash.digest("hex");
}

/**
 * The static checks, a step a run takes before it claims the machine (#2722), from the run's
 * `cwd`: they hold no one up while they go. Their pass counts only while what they checked is
 * unchanged.
 */
export type FirstStep = {
  readonly command: string;
  readonly args: readonly string[];
  /** What they check, as a string that changes when that does: {@link worktreeState}. */
  readonly state: () => Promise<string>;
  /** The arguments, with the run's own command, once they've passed on an unchanged state. */
  readonly passedArgs: readonly string[];
};

/**
 * `pnpm run check:static` as a run's first step, with `state` for what it checks, and
 * `passedArgs` for the run once it has passed (`check:quick:run --static-checked`, say).
 */
export function staticChecksFirst(
  pnpm: { readonly command: string; readonly prefix: readonly string[] },
  state: () => Promise<string>,
  passedArgs: readonly string[],
): FirstStep {
  return {
    command: pnpm.command,
    args: [...pnpm.prefix, "run", "check:static"],
    state,
    passedArgs,
  };
}

/** What a run needs from its process. */
export type RunContext = {
  readonly env: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
  readonly nodePath: string;
  readonly log: (line: string) => void;
};

/** A run that holds the machine while it goes. */
export type ClaimedRun = {
  /** What it's called in the holder's answer. */
  readonly run: string;
  readonly worktree: string;
  /** The run in full: with {@link first}, what it runs when the step's state changed meanwhile. */
  readonly command: string;
  readonly args: readonly string[];
  /** Where the step and the run go: this process's folder when it's left out. */
  readonly cwd?: string | undefined;
  /** A step taken before the claim, which ends the run, unclaimed, if it fails. */
  readonly first?: FirstStep | undefined;
  readonly env: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
  readonly log: (line: string) => void;
  readonly pollMs?: number;
  /** The process scan, {@link machineScan} when it's left out. */
  readonly scan?: Scan;
  readonly scanPollMs?: number;
};

/**
 * Runs a command holding the machine: claims it (waiting while another run holds it or the scan
 * finds one, and saying whom for), runs the command with `WEBFORGE_HEAVY_RUN=1` so a heavy run
 * inside it doesn't claim again, lets go and gives its exit code. On CI, or inside a run that
 * holds it, it doesn't claim. A command cmd.exe would change is refused at once, before any wait.
 *
 * With a {@link FirstStep}, it takes that step first, unclaimed, and gives its exit code without
 * claiming if it fails. Once claimed, it runs the command with the step's `passedArgs`, or with
 * its own `args`, the step included, if the step's state has changed since the step began.
 */
export async function runClaimed(run: ClaimedRun): Promise<number> {
  const call = invocation(run.command, run.args, run.platform);
  const child = {
    env: { ...run.env, WEBFORGE_HEAVY_RUN: "1" },
    platform: run.platform,
    cwd: run.cwd,
  };
  const claiming = shouldClaim(run.env);
  let atClaim = async () => call;
  const { first } = run;
  if (first) {
    const passed = invocation(run.command, first.passedArgs, run.platform);
    run.log(`The static checks first, before ${run.run} claims the machine.`);
    // Read before the step reads a file, so a change it might miss shows; only a run that waits
    // its turn reads it again.
    const before = claiming ? await first.state() : undefined;
    const code = await runChild(invocation(first.command, first.args, run.platform), {
      env: run.env,
      platform: run.platform,
      cwd: run.cwd,
    });
    if (code !== 0) {
      run.log(`The static checks failed, so ${run.run} never claimed the machine.`);
      return code;
    }
    atClaim = async () => {
      const after = await first.state();
      if (before === undefined || after === before) return passed;
      const why = after.startsWith(UNREAD)
        ? "couldn't be read"
        : "changed since the static checks began";
      run.log(
        `The worktree ${why}, so ${run.run} runs in full, ` +
          "the static checks included, holding the machine.",
      );
      return call;
    };
  }
  if (!claiming) return runChild(await atClaim(), child);
  const scan = run.scan ?? machineScan(run.env, run.platform);
  const lock = await waitAndClaim(
    { run: run.run, worktree: run.worktree, pid: process.pid },
    {
      ports: heavyRunPorts(run.env),
      places: heavyRunPlaces(run.env),
      onWait: (waiting) => run.log(waitingLine(waiting)),
      ...(run.pollMs === undefined ? {} : { pollMs: run.pollMs }),
      ...(scan === undefined ? {} : { scan }),
      ...(run.scanPollMs === undefined ? {} : { scanPollMs: run.scanPollMs }),
    },
  );
  try {
    return await runChild(await atClaim(), child);
  } finally {
    await lock.release();
  }
}
