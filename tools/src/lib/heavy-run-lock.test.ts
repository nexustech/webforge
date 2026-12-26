import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { scaledTestTimeout, tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import {
  type Claimant,
  claim,
  cmdArgument,
  exitCodeOf,
  folderName,
  GREETING,
  HEAVY_RUN_PORTS,
  type Holder,
  heavyRunPorts,
  holderOf,
  holderOfAny,
  invocation,
  type Lock,
  machineScan,
  parseAnswer,
  passedOnSignals,
  pnpmCommand,
  runClaimed,
  StrangerOnPortError,
  shouldClaim,
  thisWorktree,
  UNKNOWN_PORT_GRACE_MS,
  type Waiting,
  waitAndClaim,
  waitingLine,
  worktreeState,
} from "./heavy-run-lock.js";
import {
  claimingEnv,
  firstLine,
  freePort,
  freePorts,
  PROBE_PNPM,
  readProbe,
  readProbes,
  serverFactory,
} from "./heavy-run-lock.test-helper.js";
import type { HeavyRun } from "./heavy-run-scan.js";

const LIB = pathToFileURL(join(import.meta.dirname, "heavy-run-lock.ts")).href;

/** A process that claims `port` as `run` at `goAt`, prints what it found, and holds on. */
const CLAIMER = `
const { claim } = await import(process.env.LIB);
await new Promise((go) => setTimeout(go, Math.max(0, Number(process.env.GO_AT) - Date.now())));
const result = await claim(
  { run: process.env.RUN, worktree: "/home/sam/" + process.env.RUN + "-tree/", pid: process.pid },
  [Number(process.env.WEBFORGE_HEAVY_RUN_PORT)],
);
console.log(JSON.stringify(result.kind === "held" ? { kind: "held", holder: result.holder } : { kind: result.kind }));
if (result.kind === "claimed") setInterval(() => {}, 60_000);
`;

/**
 * A process that waits its turn over the ports in PORTS from GO_AT, printing each holder it waits
 * for and then its own claim, a line of JSON each, and holds on.
 */
const WAITER = `
const { waitAndClaim } = await import(process.env.LIB);
await new Promise((go) => setTimeout(go, Math.max(0, Number(process.env.GO_AT) - Date.now())));
const print = (line) => console.log(JSON.stringify(line));
const lock = await waitAndClaim(
  { run: process.env.RUN, worktree: process.env.RUN + "-tree", pid: process.pid },
  {
    ports: JSON.parse(process.env.PORTS),
    places: [],
    pollMs: 50,
    backOffMs: [20, 200],
    onWait: (waiting) =>
      print(waiting.kind === "held" ? { kind: "waiting", holder: waiting.holder } : { kind: waiting.kind }),
  },
);
print({ kind: "claimed", holder: lock.holder });
setInterval(() => {}, 60_000);
`;

/** A line a WAITER printed. */
type Printed = {
  readonly kind: string;
  readonly holder?: { readonly run: string; readonly pid: number; readonly started: string };
};

const children: ChildProcess[] = [];
const locks: Lock[] = [];
afterEach(async () => {
  for (const child of children.splice(0)) child.kill("SIGKILL");
  for (const lock of locks.splice(0)) await lock.release();
});

function claimer(port: number, run: string, goAt: number): ChildProcess {
  const child = spawn(process.execPath, ["--input-type=module", "-e", CLAIMER], {
    env: { ...process.env, LIB, RUN: run, GO_AT: String(goAt), WEBFORGE_HEAVY_RUN_PORT: `${port}` },
    stdio: ["ignore", "pipe", "inherit"],
  });
  children.push(child);
  return child;
}

function waiter(ports: readonly number[], run: string, goAt: number) {
  const child = spawn(process.execPath, ["--input-type=module", "-e", WAITER], {
    env: { ...process.env, LIB, RUN: run, GO_AT: String(goAt), PORTS: JSON.stringify(ports) },
    stdio: ["ignore", "pipe", "inherit"],
  });
  children.push(child);
  const lines: Printed[] = [];
  let text = "";
  child.stdout.on("data", (chunk: Buffer) => {
    text += chunk.toString();
    for (let end = text.indexOf("\n"); end >= 0; end = text.indexOf("\n")) {
      lines.push(JSON.parse(text.slice(0, end)) as Printed);
      text = text.slice(end + 1);
    }
  });
  return { child, lines };
}

const claimant = (run: string, worktree = "stream-b"): Claimant => ({
  run,
  worktree,
  pid: process.pid,
});

async function claimed(run: string, ...ports: number[]): Promise<Lock> {
  const result = await claim(claimant(run), ports);
  if (result.kind !== "claimed") throw new Error(`not claimed: ${result.kind}`);
  locks.push(result.lock);
  return result.lock;
}

/** A holder's answer, as a claimer gives it. */
const answer = (holder: Holder, checking: boolean) =>
  `${GREETING}\n${JSON.stringify({ ...holder, started: holder.started.toISOString(), checking })}\n`;

const at = (minute: number) => new Date(Date.UTC(2026, 11, 7, 9, minute));

describe("claim, across processes", () => {
  it("lets exactly one of two claimers at the same moment hold the machine", async () => {
    const port = await freePort();
    const goAt = Date.now() + 1_500;
    const first = claimer(port, "check", goAt);
    const second = claimer(port, "e2e", goAt);
    const answers = await Promise.all([firstLine(first), firstLine(second)]);
    const results = answers.map(
      (line) => JSON.parse(line) as { kind: string; holder?: Holder & { started: string } },
    );
    const winner = results.findIndex((each) => each.kind === "claimed");
    const loser = results[1 - winner];
    expect(results.filter((each) => each.kind === "claimed")).toHaveLength(1);
    expect(loser?.kind).toBe("held");
    expect(loser?.holder).toMatchObject({
      run: winner === 0 ? "check" : "e2e",
      worktree: winner === 0 ? "check-tree" : "e2e-tree",
      pid: (winner === 0 ? first : second).pid,
    });
  });

  it("lets exactly one of two claimers over two ports at the same moment run, and the other names it", {
    timeout: 30_000,
  }, async () => {
    const [first = 0, second = 0] = await freePorts(2);
    const goAt = Date.now() + 1_500;
    // Each starts on a different port, as a passing stranger could send them.
    const one = waiter([first, second], "check", goAt);
    const other = waiter([second, first], "e2e", goAt);
    const running = () =>
      [one, other].filter((each) => each.lines.some((l) => l.kind === "claimed"));
    await expect.poll(() => running().length, { timeout: 20_000 }).toBe(1);
    const [winner] = running();
    if (winner === undefined) throw new Error("no winner");
    const loser = winner === one ? other : one;
    const holder = winner.lines.find((line) => line.kind === "claimed")?.holder;
    expect(holder).toMatchObject({ pid: winner.child.pid });
    // The other waits, naming the one that runs.
    await expect
      .poll(() => loser.lines.filter((line) => line.kind === "waiting").at(-1)?.holder, {
        timeout: 5_000,
      })
      .toEqual(holder);
    await new Promise((done) => setTimeout(done, 500));
    expect(running()).toEqual([winner]);
    expect(await holderOfAny([first, second])).toMatchObject({
      kind: "held",
      holder: { pid: winner.child.pid },
    });
  });

  it("is free again at once when its holder is killed outright", async () => {
    const port = await freePort();
    const holder = claimer(port, "visual", Date.now());
    expect(await firstLine(holder)).toBe('{"kind":"claimed"}');
    const holding = await holderOf(port);
    expect(holding).toMatchObject({ kind: "held", holder: { run: "visual" } });

    const exited = new Promise((done) => holder.once("exit", done));
    holder.kill("SIGKILL");
    await exited;
    const started = Date.now();
    const result = await claim(claimant("check:quick"), [port]);
    if (result.kind === "claimed") locks.push(result.lock);
    expect(result.kind).toBe("claimed");
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe("holderOf", () => {
  const server = serverFactory();

  it("finds the port free when nothing listens", async () => {
    expect(await holderOf(await freePort())).toEqual({ kind: "free" });
  });

  it("reads the holder's greeting and its JSON, the worktree by its folder name only", async () => {
    const port = await freePort();
    const result = await claim(
      { run: "check:quick", worktree: "D:\\dev\\webforge\\.claude\\worktrees\\stream-b", pid: 42 },
      [port],
    );
    if (result.kind !== "claimed") throw new Error(result.kind);
    locks.push(result.lock);
    const holding = await holderOf(port);
    expect(holding).toEqual({ kind: "held", holder: result.lock.holder });
    expect(result.lock.holder).toMatchObject({ run: "check:quick", worktree: "stream-b", pid: 42 });
  });

  it("calls a server that answers something else a stranger", async () => {
    const port = await freePort();
    await server(port, "SSH-2.0-OpenSSH_9.6\r\n");
    expect(await holderOf(port)).toMatchObject({ kind: "stranger" });
  });

  it("calls a server that answers only once spoken to, as a web server does, a stranger", async () => {
    const port = await freePort();
    await server(port, "HTTP/1.1 400 Bad Request\r\n\r\n", "asked");
    expect(await holderOf(port, { answerMs: 1_000 })).toEqual({
      kind: "stranger",
      why: "it answered something else",
    });
  });

  it("calls a server that answers nothing in time unknown, never a stranger", async () => {
    const port = await freePort();
    await server(port, undefined);
    const started = Date.now();
    expect(await holderOf(port, { answerMs: 200 })).toEqual({
      kind: "unknown",
      why: "it didn't answer in time",
    });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("calls a server that closes without a word unknown, never a stranger", async () => {
    const port = await freePort();
    await server(port, "");
    expect(await holderOf(port)).toEqual({
      kind: "unknown",
      why: "it closed the connection without answering",
    });
  });

  it("calls a greeting with a path, or no run, a stranger, and reads one still checking", () => {
    const line = (holder: object) => `${GREETING}\n${JSON.stringify(holder)}\n`;
    const started = new Date().toISOString();
    expect(parseAnswer(line({ run: "e2e", worktree: "w", pid: 1, started }))).toMatchObject({
      kind: "held",
    });
    expect(
      parseAnswer(line({ run: "e2e", worktree: "w", pid: 1, started, checking: false })),
    ).toEqual({
      kind: "held",
      holder: { run: "e2e", worktree: "w", pid: 1, started: new Date(started) },
    });
    expect(
      parseAnswer(line({ run: "e2e", worktree: "w", pid: 1, started, checking: true })),
    ).toEqual({
      kind: "held",
      holder: { run: "e2e", worktree: "w", pid: 1, started: new Date(started) },
      checking: true,
    });
    expect(parseAnswer(line({ run: "e2e", worktree: "/home/w", pid: 1, started }))).toMatchObject({
      kind: "stranger",
    });
    expect(parseAnswer(line({ worktree: "w", pid: 1, started }))).toMatchObject({
      kind: "stranger",
    });
    expect(parseAnswer(`${GREETING}\nnot json\n`)).toMatchObject({ kind: "stranger" });
    expect(parseAnswer("webforge-heavy-run 2\n{}\n")).toMatchObject({ kind: "stranger" });
    expect(parseAnswer(GREETING)).toMatchObject({ kind: "stranger" });
  });
});

describe("claim and waitAndClaim, in this process", () => {
  const server = serverFactory();

  it("reports the holder while another run holds the machine", async () => {
    const port = await freePort();
    const lock = await claimed("e2e", port);
    expect(await claim(claimant("check"), [port])).toEqual({ kind: "held", holder: lock.holder });
  });

  it("reports a stranger on the port, never waiting on it", async () => {
    const port = await freePort();
    await server(port, "HTTP/1.1 400 Bad Request\r\n\r\n");
    expect(await claim(claimant("check"), [port])).toMatchObject({
      kind: "stranger",
      strangers: [{ port }],
    });
    const waiting = waitAndClaim(claimant("check"), {
      places: [],
      ports: [port],
      onWait: () => {},
      pollMs: 10,
    });
    await expect(waiting).rejects.toThrow(StrangerOnPortError);
    await expect(waiting).rejects.toThrow(`Port ${port} is taken by something else`);
  });

  it("waits while the machine is held, says whom for at once and again, then claims it", async () => {
    const port = await freePort();
    const holding = await claimed("e2e", port);
    const told: Waiting[] = [];
    const waiting = waitAndClaim(claimant("check:quick"), {
      places: [],
      ports: [port],
      onWait: (each) => told.push(each),
      pollMs: 20,
      remindMs: 150,
    });
    await expect.poll(() => told.length, { timeout: 5_000 }).toBeGreaterThanOrEqual(2);
    expect(told[0]).toEqual({ kind: "held", holder: holding.holder });
    await holding.release();
    const lock = await waiting;
    locks.push(lock);
    expect(lock.holder.run).toBe("check:quick");
    expect(await holderOf(port)).toEqual({ kind: "held", holder: lock.holder });
  });

  it("waits on a port that doesn't answer in time, within the grace never taking it for a stranger's", async () => {
    const port = await freePort();
    const silent = await server(port, undefined);
    expect(await claim(claimant("check"), [port], { answerMs: 100 })).toEqual({
      kind: "unknown",
      port,
      why: "it didn't answer in time",
    });
    const told: Waiting[] = [];
    const waiting = waitAndClaim(claimant("check"), {
      places: [],
      ports: [port],
      onWait: (each) => told.push(each),
      pollMs: 20,
      answerMs: 100,
    });
    await expect.poll(() => told.length, { timeout: 5_000 }).toBe(1);
    expect(told[0]).toEqual({ kind: "unanswered", port });
    silent.close();
    const lock = await waiting;
    locks.push(lock);
    expect(lock.port).toBe(port);
  });

  it("lets go once, however often it's released", async () => {
    const port = await freePort();
    const lock = await claimed("bench", port);
    await Promise.all([lock.release(), lock.release()]);
    expect(await holderOf(port)).toEqual({ kind: "free" });
  });
});

describe("claim, holderOfAny and waitAndClaim, over several ports", () => {
  const server = serverFactory();
  const STRANGER = "HTTP/1.1 400 Bad Request\r\n\r\n";

  it("skips a stranger on the first port, and the holder is found on the second", async () => {
    const [first = 0, second = 0, third = 0] = await freePorts(3);
    await server(first, STRANGER);
    const lock = await claimed("e2e", first, second, third);
    expect(lock.port).toBe(second);
    expect(await holderOfAny([first, second, third])).toEqual({
      kind: "held",
      holder: lock.holder,
      port: second,
      strangers: [{ port: first, why: "it answered something else" }],
    });
  });

  it("doesn't skip a first port that doesn't answer in time: it waits on it", async () => {
    const [first = 0, second = 0] = await freePorts(2);
    await server(first, undefined);
    expect(await claim(claimant("check"), [first, second], { answerMs: 100 })).toEqual({
      kind: "unknown",
      port: first,
      why: "it didn't answer in time",
    });
    expect(await holderOf(second)).toEqual({ kind: "free" });
  });

  it("waits for a holder on the second port while the first is a stranger's, never taking it", async () => {
    const [first = 0, second = 0] = await freePorts(2);
    await server(first, STRANGER);
    const holding = await claimed("visual", first, second);
    expect(holding.port).toBe(second);
    const told: Waiting[] = [];
    const waiting = waitAndClaim(claimant("check"), {
      places: [],
      ports: [first, second],
      onWait: (each) => told.push(each),
      pollMs: 20,
    });
    await expect.poll(() => told.length, { timeout: 10_000 }).toBe(1);
    expect(told[0]).toEqual({ kind: "held", holder: holding.holder });
    await holding.release();
    const lock = await waiting;
    locks.push(lock);
    expect(lock.port).toBe(second);
  });

  it("lets go of the first port, once the stranger has left it, while a holder sits on the second", async () => {
    const [first = 0, second = 0] = await freePorts(2);
    const stranger = await server(first, STRANGER);
    const holding = await claimed("bench", first, second);
    expect(holding.port).toBe(second);
    await new Promise<void>((done) => stranger.close(() => done()));
    // The claim listens on the first port, then finds the holder on the second: it lets go.
    expect(await claim(claimant("check"), [first, second])).toEqual({
      kind: "held",
      holder: holding.holder,
      backedOff: true,
    });
    expect(await holderOf(first)).toEqual({ kind: "free" });
    expect(await holderOfAny([first, second])).toMatchObject({ kind: "held", port: second });
    await holding.release();
    const lock = await claimed("check", first, second);
    expect(lock.port).toBe(first);
  });

  it("answers as checking until it has looked, and lets go when another port doesn't answer in time", async () => {
    const [first = 0, second = 0] = await freePorts(2);
    await server(second, undefined);
    const claiming = claim(claimant("check"), [first, second], { answerMs: 1_000 });
    await expect
      .poll(() => holderOf(first), { timeout: 5_000 })
      .toMatchObject({ kind: "held", holder: { run: "check" }, checking: true });
    expect(await claiming).toEqual({
      kind: "unknown",
      port: second,
      why: "it didn't answer in time",
      backedOff: true,
    });
    expect(await holderOf(first)).toEqual({ kind: "free" });
  });

  it("lets go when another claimer sits on a port, even one still checking", async () => {
    const [first = 0, second = 0] = await freePorts(2);
    const other: Holder = { run: "e2e", worktree: "w", pid: 2, started: at(5) };
    await server(second, answer(other, true));
    expect(await claim(claimant("check"), [first, second])).toEqual({
      kind: "held",
      holder: other,
      backedOff: true,
    });
    expect(await holderOf(first)).toEqual({ kind: "free" });
  });

  it("names the holder that has looked before one still checking, then the earliest", async () => {
    const [first = 0, second = 0, third = 0] = await freePorts(3);
    const checking: Holder = { run: "check", worktree: "w", pid: 1, started: at(0) };
    const late: Holder = { run: "e2e", worktree: "w", pid: 2, started: at(5) };
    const early: Holder = { run: "bench", worktree: "w", pid: 3, started: at(3) };
    await server(first, answer(checking, true));
    await server(second, answer(late, false));
    await server(third, answer(early, false));
    expect(await holderOfAny([first, second, third])).toEqual({
      kind: "held",
      holder: early,
      port: third,
      strangers: [],
    });
    expect(await holderOfAny([first, second])).toEqual({
      kind: "held",
      holder: late,
      port: second,
      strangers: [],
    });
    expect(await holderOfAny([first])).toEqual({
      kind: "held",
      holder: checking,
      port: first,
      checking: true,
      strangers: [],
    });
  });

  it("never lets two claimers on different ports at the same moment both hold the machine", async () => {
    for (let round = 0; round < 10; round++) {
      const [first = 0, second = 0] = await freePorts(2);
      // Different orders stand for a passing stranger that sent one claimer to the second port.
      const results = await Promise.all([
        claim(claimant("check"), [first, second]),
        claim(claimant("e2e"), [second, first]),
      ]);
      for (const result of results) if (result.kind === "claimed") locks.push(result.lock);
      expect(results.filter((result) => result.kind === "claimed").length).toBeLessThanOrEqual(1);
      expect(results.every((result) => result.kind !== "stranger")).toBe(true);
    }
  });

  it("lets one of two claimers started together run at a time, then the other, round after round", {
    timeout: 60_000,
  }, async () => {
    let holding = 0;
    let most = 0;
    for (let round = 0; round < 30; round++) {
      const [first = 0, second = 0] = await freePorts(2);
      const options = { onWait: () => {}, pollMs: 10, backOffMs: [5, 40] as const };
      const take = (lock: Lock) => {
        holding++;
        most = Math.max(most, holding);
        return lock;
      };
      // Odd rounds start them on different ports, as a passing stranger could.
      const claims = [
        waitAndClaim(claimant("check"), { ...options, places: [], ports: [first, second] }).then(
          take,
        ),
        waitAndClaim(claimant("e2e"), {
          places: [],
          ...options,
          ports: round % 2 === 0 ? [first, second] : [second, first],
        }).then(take),
      ];
      const winner = await Promise.race(claims);
      // Long enough for the other to try again several times, backing off included.
      await new Promise((done) => setTimeout(done, 60));
      expect(holding).toBe(1);
      // The one named is the one that runs, never the other while it looks and lets go.
      expect(await holderOfAny([first, second])).toEqual({
        kind: "held",
        holder: winner.holder,
        port: winner.port,
        strangers: [],
      });
      holding--;
      await winner.release();
      const [one, other] = await Promise.all(claims);
      const loser = one === winner ? other : one;
      if (loser === undefined) throw new Error("no second lock");
      expect(loser.holder.run).not.toBe(winner.holder.run);
      holding--;
      await loser.release();
    }
    expect(most).toBe(1);
  });

  it("finds the lock free when no port is held, listing the strangers", async () => {
    const [first = 0, second = 0] = await freePorts(2);
    await server(first, STRANGER);
    expect(await holderOfAny([first, second])).toEqual({
      kind: "free",
      strangers: [{ port: first, why: "it answered something else" }],
    });
  });

  it("finds the lock maybe held when a port doesn't answer in time", async () => {
    const [first = 0, second = 0] = await freePorts(2);
    await server(first, undefined);
    expect(await holderOfAny([first, second], { answerMs: 100 })).toEqual({
      kind: "unknown",
      unanswered: [{ port: first, why: "it didn't answer in time" }],
      strangers: [],
      anyFree: true,
    });
  });

  it("stops when every port is a stranger's, naming each and what to do", async () => {
    const all = await freePorts(3);
    for (const port of all) await server(port, STRANGER);
    expect(await holderOfAny(all)).toMatchObject({
      kind: "stranger",
      strangers: all.map((port) => ({ port })),
    });
    const waiting = waitAndClaim(claimant("check"), {
      places: [],
      ports: all,
      onWait: () => {},
      pollMs: 10,
    });
    await expect(waiting).rejects.toThrow(StrangerOnPortError);
    const error: unknown = await waiting.catch((caught: unknown) => caught);
    if (!(error instanceof StrangerOnPortError)) throw new Error("not a StrangerOnPortError");
    expect(error.strangers.map((each) => each.port)).toEqual(all);
    for (const port of all) expect(error.message).toContain(`${port} (it answered something else)`);
    expect(error.message).toContain("netsh int ipv4 show excludedportrange protocol=tcp");
    expect(error.message).toContain("WEBFORGE_HEAVY_RUN_PORT");
  });
});

describe("a port that accepts connections but never answers", () => {
  const server = serverFactory();
  const other: HeavyRun = { run: "e2e", worktree: "/home/sam/stream-a", started: undefined };
  // Longer than a claim's three tries at a silent port (about half a second here).
  const GRACE = 1_500;
  // Each wait below runs past the grace, claim by claim, so its time grows with the machine's load.
  const LONG = { timeout: scaledTestTimeout(30_000) };

  /**
   * What a wait tells, each with how long after `started` (#2620). Whether "it hasn't answered"
   * comes first depends on the load: it's told only if a claim of the silent port ends within the
   * grace, and a claim's three tries take longer on a busy machine. So `past` leaves it out.
   */
  const notices = () => {
    const started = Date.now();
    const told: { readonly waiting: Waiting; readonly after: number }[] = [];
    return {
      onWait: (waiting: Waiting) => told.push({ waiting, after: Date.now() - started }),
      past: () => told.filter((each) => each.waiting.kind !== "unanswered"),
      last: () => told.at(-1)?.waiting,
    };
  };

  it("is a minute's grace by default", () => {
    expect(UNKNOWN_PORT_GRACE_MS).toBe(60_000);
  });

  it("is skipped once it has been silent past the grace and the scan is clear", LONG, async () => {
    const [first = 0, second = 0] = await freePorts(2);
    await server(first, undefined);
    const told = notices();
    const lock = await waitAndClaim(claimant("check"), {
      places: [],
      ports: [first, second],
      onWait: told.onWait,
      pollMs: 20,
      answerMs: 50,
      unknownGraceMs: GRACE,
      scan: async () => [],
    });
    locks.push(lock);
    expect(lock.port).toBe(second);
    expect(told.past().map((each) => each.waiting)).toEqual([{ kind: "skipping", port: first }]);
    expect(told.past()[0]?.after).toBeGreaterThanOrEqual(GRACE);
  });

  it("is skipped past the grace with no scan, as nothing shows a run", LONG, async () => {
    const [first = 0, second = 0] = await freePorts(2);
    await server(first, undefined);
    const lock = await waitAndClaim(claimant("check"), {
      places: [],
      ports: [first, second],
      onWait: () => {},
      pollMs: 20,
      answerMs: 50,
      unknownGraceMs: GRACE,
    });
    locks.push(lock);
    expect(lock.port).toBe(second);
  });

  it("is waited on, past the grace too, while the scan finds a heavy run", LONG, async () => {
    const [first = 0, second = 0] = await freePorts(2);
    await server(first, undefined);
    let busy = true;
    // A failed check below would leave the wait going: it ends with the test.
    onTestFinished(() => {
      busy = false;
    });
    const told = notices();
    let lock: Lock | undefined;
    const waiting = waitAndClaim(claimant("check"), {
      places: [],
      ports: [first, second],
      onWait: told.onWait,
      pollMs: 20,
      answerMs: 50,
      unknownGraceMs: GRACE,
      scanPollMs: 20,
      scan: async () => (busy ? [other] : []),
    }).then((claimed) => {
      lock = claimed;
      locks.push(claimed);
      return claimed;
    });
    // The grace is first seen as past when a claim of the silent port ends, and only then does the
    // scan find the run: waited for, not a fixed time, since on a busy machine each claim's three
    // tries take longer than the half second they take here (#2620).
    // Waited on, not skipped: a timeout says what it was told instead (anti-pattern 20).
    await expect
      .poll(() => told.past().map((each) => each.waiting), { timeout: 20_000 })
      .toEqual([{ kind: "running", runs: [other] }]);
    // And only once the grace was past.
    expect(told.past()[0]?.after).toBeGreaterThanOrEqual(GRACE);
    expect(lock).toBeUndefined();
    busy = false;
    expect((await waiting).port).toBe(second);
    expect(told.last()).toEqual({ kind: "skipping", port: first });
  });

  it("makes a claimer that holds another port let go only within the grace", LONG, async () => {
    const [first = 0, second = 0] = await freePorts(2);
    await server(second, undefined);
    // Within the grace, a claim that gets the first port lets go of it.
    expect(await claim(claimant("check"), [first, second], { answerMs: 50 })).toEqual({
      kind: "unknown",
      port: second,
      why: "it didn't answer in time",
      backedOff: true,
    });
    // Once it's known to be silent, the claim keeps the port, and skips it when looking for one.
    const silent = new Set([second]);
    const kept = await claim(claimant("check"), [first, second], { answerMs: 50, silent });
    if (kept.kind !== "claimed") throw new Error(kept.kind);
    expect(kept.lock.port).toBe(first);
    await kept.lock.release();
    const skipped = await claim(claimant("check"), [second, first], { answerMs: 50, silent });
    if (skipped.kind !== "claimed") throw new Error(skipped.kind);
    locks.push(skipped.lock);
    expect(skipped.lock.port).toBe(first);
    // A waiting claimer gets there itself: it backs off until the grace is past, then keeps it.
    await skipped.lock.release();
    const told: Waiting[] = [];
    const started = Date.now();
    const lock = await waitAndClaim(claimant("check"), {
      places: [],
      ports: [first, second],
      onWait: (each) => told.push(each),
      pollMs: 20,
      backOffMs: [10, 20],
      answerMs: 50,
      unknownGraceMs: GRACE,
      scan: async () => [],
    });
    locks.push(lock);
    expect(lock.port).toBe(first);
    expect(Date.now() - started).toBeGreaterThanOrEqual(GRACE);
    expect(told).toEqual([
      { kind: "unanswered", port: second },
      { kind: "skipping", port: second },
    ]);
  });

  it("stops the claim when it's the only port: every port is unusable", LONG, async () => {
    const port = await freePort();
    await server(port, undefined);
    const waiting = waitAndClaim(claimant("check"), {
      places: [],
      ports: [port],
      onWait: () => {},
      pollMs: 20,
      answerMs: 50,
      unknownGraceMs: GRACE,
      scan: async () => [],
    });
    await expect(waiting).rejects.toThrow(
      `Port ${port} is taken by something else (it accepts connections but never answers).`,
    );
  });
});

describe("waiting on the process scan", () => {
  const tempDir = tempDirFactory("webforge-heavy-run-scan-");
  const other: HeavyRun = {
    run: "e2e",
    worktree: "D:/dev/webforge/.claude/worktrees/stream-a",
    started: new Date(2026, 11, 7, 9, 5),
  };

  it("lets go while the scan finds a run, says whom it waits for, and starts once it's clear", async () => {
    const port = await freePort();
    const out = join(tempDir(), "probe.json");
    let scans = 0;
    const lines: string[] = [];
    const code = await runClaimed({
      run: "check",
      worktree: "stream-b",
      command: process.execPath,
      args: [PROBE_PNPM],
      env: claimingEnv(port, { PROBE_OUT: out }),
      platform: process.platform,
      log: (line) => lines.push(line),
      scan: async () => (++scans <= 3 ? [other] : []),
      scanPollMs: 20,
    });
    expect(code).toBe(0);
    expect(scans).toBe(4);
    expect(lines).toEqual([
      "Waiting for e2e in stream-a (since 09:05), which runs without holding the lock " +
        "(pnpm machine-busy lists it).",
    ]);
    expect(readProbe(out).portHeld).toBe(true);
  });

  it("holds no lock while it waits on the scan, so another claimer can take the machine", async () => {
    const port = await freePort();
    let busy = true;
    const told: Waiting[] = [];
    const waiting = waitAndClaim(claimant("check"), {
      places: [],
      ports: [port],
      onWait: (each) => told.push(each),
      pollMs: 20,
      scanPollMs: 100,
      scan: async () => (busy ? [other] : []),
    });
    await expect.poll(() => told.length, { timeout: 5_000 }).toBe(1);
    expect(told[0]).toEqual({ kind: "running", runs: [other] });
    // It holds the port only while it scans: a claim in between gets it.
    let mine: Lock | undefined;
    await expect
      .poll(
        async () => {
          const result = await claim(claimant("e2e"), [port]);
          if (result.kind === "claimed") mine = result.lock;
          return result.kind;
        },
        { timeout: 5_000 },
      )
      .toBe("claimed");
    if (mine === undefined) throw new Error("not claimed");
    await expect.poll(() => told.length, { timeout: 5_000 }).toBe(2);
    expect(told[1]).toEqual({ kind: "held", holder: mine.holder });
    busy = false;
    await mine.release();
    const lock = await waiting;
    locks.push(lock);
    expect(lock.holder.run).toBe("check");
  });

  it("waits, saying so, while the process list can't be read", async () => {
    const port = await freePort();
    let scans = 0;
    const told: Waiting[] = [];
    const lock = await waitAndClaim(claimant("check"), {
      places: [],
      ports: [port],
      onWait: (each) => told.push(each),
      scanPollMs: 10,
      scan: async () => {
        if (++scans === 1) throw new Error("PowerShell couldn't list the processes.");
        return [];
      },
    });
    locks.push(lock);
    expect(told).toEqual([{ kind: "unscanned", why: "PowerShell couldn't list the processes." }]);
  });

  it("scans the machine unless WEBFORGE_HEAVY_RUN_SCAN is 0, as the tests' processes set it", () => {
    expect(machineScan({ WEBFORGE_HEAVY_RUN_SCAN: "0" }, "linux")).toBeUndefined();
    expect(machineScan({}, "linux")).toBeTypeOf("function");
    expect(claimingEnv(1).WEBFORGE_HEAVY_RUN_SCAN).toBe("0");
  });
});

describe("runClaimed", () => {
  const tempDir = tempDirFactory("webforge-heavy-run-");

  it("runs the command holding the machine, with WEBFORGE_HEAVY_RUN set, and lets go", async () => {
    const port = await freePort();
    const out = join(tempDir(), "probe.json");
    const code = await runClaimed({
      run: "e2e",
      worktree: "stream-b",
      command: process.execPath,
      args: [PROBE_PNPM, "app/x.spec.ts", "a b"],
      env: claimingEnv(port, { PROBE_OUT: out, PROBE_EXIT: "3" }),
      platform: process.platform,
      log: () => {},
    });
    expect(code).toBe(3);
    expect(readProbe(out)).toEqual({
      argv: ["app/x.spec.ts", "a b"],
      heavyRun: "1",
      portHeld: true,
    });
    expect(await holderOf(port)).toEqual({ kind: "free" });
  });

  it("waits its turn, saying whom for", async () => {
    const port = await freePort();
    const holding = await claimed("visual:docker", port);
    const out = join(tempDir(), "probe.json");
    const lines: string[] = [];
    const running = runClaimed({
      run: "e2e",
      worktree: "stream-b",
      command: process.execPath,
      args: [PROBE_PNPM],
      env: claimingEnv(port, { PROBE_OUT: out }),
      platform: process.platform,
      log: (line) => lines.push(line),
      pollMs: 20,
    });
    await expect.poll(() => lines.length, { timeout: 5_000 }).toBe(1);
    expect(lines[0]).toBe(waitingLine({ kind: "held", holder: holding.holder }));
    await holding.release();
    expect(await running).toBe(0);
    expect(readProbe(out).portHeld).toBe(true);
  });

  it("refuses what cmd.exe would change at once, before waiting for the machine", async () => {
    const port = await freePort();
    await claimed("visual", port);
    const lines: string[] = [];
    const started = Date.now();
    await expect(
      runClaimed({
        run: "e2e",
        worktree: "stream-b",
        command: "npx",
        args: ["playwright", 'say "hi"'],
        env: claimingEnv(port),
        platform: "win32",
        log: (line) => lines.push(line),
        pollMs: 20,
      }),
    ).rejects.toThrow(/can't pass through cmd\.exe/);
    expect(lines).toEqual([]);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it.each([
    ["on CI", { CI: "true" }],
    ["inside a heavy run", { WEBFORGE_HEAVY_RUN: "1" }],
  ])("doesn't claim %s", async (_, env) => {
    const port = await freePort();
    const holding = await claimed("check", port);
    const out = join(tempDir(), "probe.json");
    const code = await runClaimed({
      run: "e2e",
      worktree: "stream-b",
      command: process.execPath,
      args: [PROBE_PNPM],
      env: claimingEnv(port, { ...env, PROBE_OUT: out }),
      platform: process.platform,
      log: () => {},
    });
    expect(code).toBe(0);
    // The machine was held by another: it ran anyway, and claimed nothing.
    expect(readProbe(out)).toMatchObject({ heavyRun: "1", portHeld: true });
    expect(await holderOf(port)).toEqual({ kind: "held", holder: holding.holder });
  });
});

describe("runClaimed with a first step (#2722)", () => {
  const tempDir = tempDirFactory("webforge-heavy-run-");

  /** A run of the stand-in for pnpm, from `cwd`, after a first step of it with `stepArgs`. */
  const withFirst = (port: number, cwd: string, more: NodeJS.ProcessEnv = {}) => {
    const lines: string[] = [];
    const running = runClaimed({
      run: "check:quick",
      worktree: "stream-b",
      cwd,
      command: process.execPath,
      args: [PROBE_PNPM, "full"],
      first: {
        command: process.execPath,
        args: [PROBE_PNPM, "static"],
        state: async () => "same",
        passedArgs: [PROBE_PNPM, "skipping"],
      },
      // A relative file: it lands in the folder the steps run from.
      env: claimingEnv(port, { PROBE_OUT: "probe.json", ...more }),
      platform: process.platform,
      log: (line) => lines.push(line),
      pollMs: 20,
    });
    return { running, lines };
  };

  it("takes the step unclaimed, then claims for the run without it, both from cwd", async () => {
    const port = await freePort();
    const cwd = tempDir();
    const { running, lines } = withFirst(port, cwd);
    expect(await running).toBe(0);
    expect(readProbes(join(cwd, "probe.json"))).toEqual([
      { argv: ["static"], heavyRun: null, portHeld: false },
      { argv: ["skipping"], heavyRun: "1", portHeld: true },
    ]);
    expect(lines).toEqual(["The static checks first, before check:quick claims the machine."]);
  });

  it("never claims, nor waits, when the step fails", async () => {
    const port = await freePort();
    const holding = await claimed("e2e", port);
    const cwd = tempDir();
    const { running, lines } = withFirst(port, cwd, { PROBE_FAIL: "static" });
    expect(await running).toBe(1);
    expect(readProbes(join(cwd, "probe.json")).map((call) => call.argv)).toEqual([["static"]]);
    expect(lines.at(-1)).toBe(
      "The static checks failed, so check:quick never claimed the machine.",
    );
    expect(lines.some((line) => line.startsWith("Waiting"))).toBe(false);
    expect(await holderOf(port)).toEqual({ kind: "held", holder: holding.holder });
  });

  it("reads what the step checks before the step starts", async () => {
    const port = await freePort();
    const cwd = tempDir();
    const seen: boolean[] = [];
    const code = await runClaimed({
      run: "check:quick",
      worktree: "stream-b",
      cwd,
      command: process.execPath,
      args: [PROBE_PNPM, "full"],
      first: {
        command: process.execPath,
        args: [PROBE_PNPM, "static"],
        // It waits for the step's record a while (under a second: well beyond a spawn and a write,
        // well within the test's budget) before it looks, so a step started alongside it, rather
        // than after it, is seen.
        state: async () => {
          const record = join(cwd, "probe.json");
          for (let waited = 0; waited < 750 && !existsSync(record); waited += 50) {
            await new Promise((done) => setTimeout(done, 50));
          }
          seen.push(existsSync(record));
          return "same";
        },
        passedArgs: [PROBE_PNPM, "skipping"],
      },
      env: claimingEnv(port, { PROBE_OUT: "probe.json" }),
      platform: process.platform,
      log: () => {},
      pollMs: 20,
    });
    expect(code).toBe(0);
    // Before the step, and again once claimed.
    expect(seen).toEqual([false, true]);
  });

  it("runs in full, saying the worktree couldn't be read, when its state can't be", async () => {
    const port = await freePort();
    const cwd = tempDir();
    const lines: string[] = [];
    let reads = 0;
    const code = await runClaimed({
      run: "check:quick",
      worktree: "stream-b",
      cwd,
      command: process.execPath,
      args: [PROBE_PNPM, "full"],
      first: {
        command: process.execPath,
        args: [PROBE_PNPM, "static"],
        state: async () => `unread ${++reads}`,
        passedArgs: [PROBE_PNPM, "skipping"],
      },
      env: claimingEnv(port, { PROBE_OUT: "probe.json" }),
      platform: process.platform,
      log: (line) => lines.push(line),
      pollMs: 20,
    });
    expect(code).toBe(0);
    expect(readProbes(join(cwd, "probe.json")).map((call) => call.argv)).toEqual([
      ["static"],
      ["full"],
    ]);
    expect(lines).toContain(
      "The worktree couldn't be read, so check:quick runs in full, the static checks included, " +
        "holding the machine.",
    );
  });

  it("takes the step on CI too, then the run without it, claiming nothing", async () => {
    const port = await freePort();
    const cwd = tempDir();
    const { running } = withFirst(port, cwd, { CI: "true" });
    expect(await running).toBe(0);
    expect(readProbes(join(cwd, "probe.json"))).toEqual([
      { argv: ["static"], heavyRun: null, portHeld: false },
      { argv: ["skipping"], heavyRun: "1", portHeld: false },
    ]);
  });
});

describe("worktreeState (#2722)", () => {
  const tempDir = tempDirFactory("webforge-worktree-state-");
  const git = (cwd: string, ...args: string[]) =>
    expect(spawnSync("git", args, { cwd }).status).toBe(0);
  /** What a pipe holds at once on Linux: names past it are still to write when git refuses one. */
  const PIPE_BYTES = 64 * 1024;
  /** The longest path Git for Windows keeps without `core.longpaths`. */
  const WINDOWS_MAX_PATH = 260;

  it("changes with a tracked file's content and an untracked file's name or content", async () => {
    const cwd = tempDir();
    git(cwd, "init", "-q");
    writeFileSync(join(cwd, "a.ts"), "export const a = 1;\n");
    git(cwd, "add", "a.ts");
    const start = await worktreeState(cwd);
    expect(start).toMatch(/^[0-9a-f]{64}$/);
    expect(await worktreeState(cwd)).toBe(start);

    writeFileSync(join(cwd, "a.ts"), "export const a = 2;\n");
    const edited = await worktreeState(cwd);
    expect(edited).not.toBe(start);
    writeFileSync(join(cwd, "a.ts"), "export const a = 1;\n");
    expect(await worktreeState(cwd)).toBe(start);

    writeFileSync(join(cwd, "b.ts"), "export {};\n");
    const added = await worktreeState(cwd);
    expect(added).not.toBe(start);
    writeFileSync(join(cwd, "b.ts"), "export const b = 1;\n");
    expect(await worktreeState(cwd)).not.toBe(added);
  });

  it("leaves out what git ignores", async () => {
    const cwd = tempDir();
    git(cwd, "init", "-q");
    writeFileSync(join(cwd, ".gitignore"), "dist/\n");
    const start = await worktreeState(cwd);
    mkdirSync(join(cwd, "dist"));
    writeFileSync(join(cwd, "dist", "x.js"), "x\n");
    expect(await worktreeState(cwd)).toBe(start);
  });

  it("never matches itself when a read fails, as outside a git checkout", async () => {
    const missing = join(tempDir(), "missing");
    const first = await worktreeState(missing);
    expect(first).toMatch(/^unread /);
    expect(await worktreeState(missing)).not.toBe(first);
  });

  // Most of its time is 640 files written and removed, the work a loaded machine slows most.
  const NESTED = { timeout: scaledTestTimeout(30_000) };
  it(
    "never matches itself with an untracked nested repository, which git can't hash",
    NESTED,
    async ({ signal }) => {
      // Its own folder, removed with more retries than a test's: a run that timed out leaves a
      // git child holding it for a moment, and the timeout must fail as itself, not as EPERM
      // (#2775).
      const cwd = mkdtempSync(join(tmpdir(), "webforge-worktree-state-"));
      onTestFinished(() => {
        rmSync(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      });
      git(cwd, "init", "-q");
      // Sorted first, it fails git at once, with more names than a pipe holds still to write
      // (#2726): 640 of 120 characters, a third of the files 1,500 short names took (#2775).
      git(cwd, "init", "-q", "a-nested");
      for (let index = 0; index < 640 && !signal.aborted; index++) {
        writeFileSync(join(cwd, `z-${String(index).padStart(4, "0")}-${"x".repeat(110)}.ts`), "");
      }
      signal.throwIfAborted();
      // What worktreeState writes to git's stdin: the untracked names, a line each.
      const names = spawnSync("git", ["ls-files", "--others", "--exclude-standard", "-z"], {
        cwd,
        encoding: "utf8",
      })
        .stdout.split("\0")
        .filter(Boolean);
      expect(
        Buffer.byteLength(names.join("\n")),
        "no more than a pipe holds: git reads every name, and git's stdin never fails",
      ).toBeGreaterThan(PIPE_BYTES);
      expect(
        Math.max(...names.map((name) => join(cwd, name).length)),
        "a path past Windows' 260 characters, which git there fails on before the nested repository",
      ).toBeLessThan(WINDOWS_MAX_PATH);

      const first = await worktreeState(cwd);
      expect(first).toMatch(/^unread /);
      expect(await worktreeState(cwd)).not.toBe(first);
    },
  );
});

describe("the settings", () => {
  it("takes the five ports in order, or only WEBFORGE_HEAVY_RUN_PORT when it's set", () => {
    expect(HEAVY_RUN_PORTS).toEqual([28733, 28743, 28753, 28763, 28773]);
    expect(heavyRunPorts({})).toEqual(HEAVY_RUN_PORTS);
    expect(heavyRunPorts({ WEBFORGE_HEAVY_RUN_PORT: "" })).toEqual(HEAVY_RUN_PORTS);
    expect(heavyRunPorts({ WEBFORGE_HEAVY_RUN_PORT: "40001" })).toEqual([40001]);
    expect(() => heavyRunPorts({ WEBFORGE_HEAVY_RUN_PORT: "70000" })).toThrow(/port number/);
    expect(() => heavyRunPorts({ WEBFORGE_HEAVY_RUN_PORT: "x" })).toThrow(/port number/);
  });

  it("claims unless on CI or inside a heavy run", () => {
    expect(shouldClaim({})).toBe(true);
    expect(shouldClaim({ CI: "true" })).toBe(false);
    expect(shouldClaim({ CI: "1" })).toBe(false);
    expect(shouldClaim({ CI: "false" })).toBe(true);
    expect(shouldClaim({ CI: "" })).toBe(true);
    expect(shouldClaim({ WEBFORGE_HEAVY_RUN: "1" })).toBe(false);
    expect(shouldClaim({ WEBFORGE_HEAVY_RUN: "0" })).toBe(true);
  });

  it("names a worktree by its folder only", () => {
    expect(folderName("D:\\dev\\webforge\\.claude\\worktrees\\stream-b\\")).toBe("stream-b");
    expect(folderName("/home/sam/webforge")).toBe("webforge");
    expect(folderName("stream-b")).toBe("stream-b");
    expect(thisWorktree()).toBe(folderName(join(import.meta.dirname, "../../..")));
  });

  it("says whom it waits for", () => {
    const started = new Date(2026, 11, 7, 9, 5);
    expect(
      waitingLine({ kind: "held", holder: { run: "e2e", worktree: "stream-a", pid: 1, started } }),
    ).toBe("Waiting for e2e in stream-a, since 09:05.");
    expect(
      waitingLine({
        kind: "running",
        runs: [
          { run: "e2e", worktree: "D:/dev/stream-a", started },
          { run: "bench", worktree: "/home/sam/webforge", started: undefined },
          { run: "visual:docker", worktree: undefined, started: undefined },
        ],
      }),
    ).toBe(
      "Waiting for e2e in stream-a (since 09:05), bench in webforge and visual:docker in an " +
        "unknown worktree, which run without holding the lock (pnpm machine-busy lists them).",
    );
    expect(waitingLine({ kind: "unanswered", port: 28733 })).toBe(
      "Waiting: port 28733 accepts connections but doesn't answer; waiting up to a minute in " +
        "case it's a heavy run starting, then skipping it.",
    );
    expect(waitingLine({ kind: "skipping", port: 28733 })).toBe(
      "Skipping port 28733: it accepts connections but never answers, and no heavy run is " +
        "going, so it's something else's.",
    );
    expect(waitingLine({ kind: "unscanned", why: "ps couldn't list the processes." })).toBe(
      "Waiting: the process list couldn't be read (ps couldn't list the processes.); trying again.",
    );
  });
});

describe("starting the command", () => {
  it("passes a child's exit code on, and a signal's as 128 + its number", () => {
    expect(exitCodeOf(3, null)).toBe(3);
    expect(exitCodeOf(0, null)).toBe(0);
    expect(exitCodeOf(null, "SIGINT")).toBe(130);
    expect(exitCodeOf(null, "SIGKILL")).toBe(137);
    expect(exitCodeOf(null, null)).toBe(1);
  });

  it("passes Ctrl+C on only without a terminal, and nothing on Windows", () => {
    expect(passedOnSignals("linux", true)).toEqual(["SIGTERM", "SIGHUP"]);
    expect(passedOnSignals("darwin", false)).toEqual(["SIGINT", "SIGTERM", "SIGHUP"]);
    expect(passedOnSignals("win32", true)).toEqual([]);
    expect(passedOnSignals("win32", false)).toEqual([]);
  });

  it("starts pnpm as the pnpm running this, never npm", () => {
    const node = "/usr/bin/node";
    expect(pnpmCommand({ npm_execpath: "/x/pnpm/bin/pnpm.cjs" }, node, "linux")).toEqual({
      command: node,
      prefix: ["/x/pnpm/bin/pnpm.cjs"],
    });
    const exe = "C:\\nodejs\\node_modules\\pnpm\\pnpm.exe";
    expect(pnpmCommand({ npm_execpath: exe }, node, "win32")).toEqual({ command: exe, prefix: [] });
    expect(pnpmCommand({ npm_execpath: "/usr/local/bin/pnpm" }, node, "darwin")).toEqual({
      command: "/usr/local/bin/pnpm",
      prefix: [],
    });
    for (const npm_execpath of ["/x/npm/bin/npm-cli.js", "C:\\x\\pnpm", undefined]) {
      expect(pnpmCommand({ npm_execpath }, node, "win32")).toEqual({
        command: "pnpm",
        prefix: [],
      });
    }
  });

  it("runs a program directly, and on Windows a shim through cmd.exe, quoted", () => {
    const args = ["run", "e2e:run", "app/x.spec.ts", "--update", "a b", "a&b", "C:\\a b\\"];
    expect(invocation("pnpm", args, "linux")).toEqual({ file: "pnpm", args, shell: false });
    expect(invocation("C:\\n\\pnpm.exe", args, "win32")).toEqual({
      file: "C:\\n\\pnpm.exe",
      args,
      shell: false,
    });
    expect(invocation("pnpm", args, "win32")).toEqual({
      file: 'pnpm run e2e:run app/x.spec.ts --update "a b" "a&b" "C:\\a b\\\\"',
      args: [],
      shell: true,
    });
  });

  it("refuses what cmd.exe would change, rather than pass it on changed", () => {
    expect(() => cmdArgument('say "hi"')).toThrow(/can't pass through cmd\.exe/);
    expect(() => cmdArgument("%PATH%")).toThrow(/can't pass through cmd\.exe/);
    expect(() => cmdArgument("a\nb")).toThrow(/can't pass through cmd\.exe/);
    expect(cmdArgument("--grep=Picker")).toBe("--grep=Picker");
  });
});
