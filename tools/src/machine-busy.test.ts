import { join } from "node:path";
import { scaledTestTimeout, tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it } from "vitest";
import {
  claim,
  type Holder,
  holderOfAny,
  type Lock,
  StrangerOnPortError,
} from "./lib/heavy-run-lock.js";
import {
  claimingEnv,
  freePort,
  freePorts,
  PROBE_PNPM,
  readProbe,
  runNode,
  serverFactory,
} from "./lib/heavy-run-lock.test-helper.js";
import { claimedCommand, holderIn, report } from "./machine-busy.js";

// The scan itself, and its recorded process trees, are tested in lib/heavy-run-scan.test.ts.
const MAIN = "D:/dev/webforge";
const STREAM_C = `${MAIN}/.claude/worktrees/stream-c`;
const STREAM_A = `${MAIN}/.claude/worktrees/stream-a`;

describe("report", () => {
  it("says the machine is free, and exits 0, when nothing heavy runs", () => {
    expect(report([], STREAM_C)).toEqual({
      text: "No heavy run is going on this machine.",
      exitCode: 0,
    });
  });

  it("names each run by its worktree's folder only, and exits 1", () => {
    const since = new Date(2026, 10, 30, 14, 2);
    const { text, exitCode } = report(
      [
        { run: "check:quick", worktree: STREAM_A, started: since },
        { run: "e2e", worktree: STREAM_C.toUpperCase(), started: undefined },
        { run: "bench", worktree: undefined, started: undefined },
      ],
      STREAM_C,
    );
    expect(exitCode).toBe(1);
    expect(text).toBe(
      [
        "3 heavy runs are going on this machine:",
        "  check:quick in stream-a (since 14:02)",
        "  e2e in STREAM-C (this worktree)",
        "  bench in an unknown worktree",
        "Wait for it to finish, or run CI on your branch: gh workflow run ci.yml --ref <branch>",
      ].join("\n"),
    );
    expect(text).not.toContain(MAIN);
  });

  const holder: Holder = {
    run: "check:quick",
    worktree: "stream-a",
    pid: 7,
    started: new Date(2026, 11, 7, 14, 2),
  };

  it("counts the machine busy while the port is held, with no run in the process list", () => {
    expect(report([], STREAM_C, holder)).toEqual({
      text: [
        "1 heavy run is going on this machine:",
        "  check:quick in stream-a (since 14:02, claimed)",
        "Wait for it to finish, or run CI on your branch: gh workflow run ci.yml --ref <branch>",
      ].join("\n"),
      exitCode: 1,
    });
  });

  it("lists the holder's run once when the scan finds it too, beside other runs", () => {
    const { text } = report(
      [
        { run: "check:quick", worktree: STREAM_A, started: undefined },
        { run: "check:quick", worktree: STREAM_C, started: undefined },
      ],
      STREAM_A,
      holder,
    );
    expect(text.split("\n").slice(1, -1)).toEqual([
      "  check:quick in stream-a (this worktree, since 14:02, claimed)",
      "  check:quick in stream-c",
    ]);
  });

  it("lists a port that didn't answer after the runs", () => {
    const run = { run: "e2e" as const, worktree: STREAM_A, started: undefined };
    const { text, exitCode } = report([run], STREAM_C, undefined, [28733]);
    expect(exitCode).toBe(1);
    expect(text.split("\n").slice(0, 3)).toEqual([
      "1 heavy run is going on this machine:",
      "  e2e in stream-a",
      "  port 28733 of the heavy-run lock's didn't answer in time, as a heavy run's may not on a " +
        "busy machine",
    ]);
  });

  it("counts one run as one", () => {
    expect(report([{ run: "e2e", worktree: MAIN, started: undefined }], STREAM_C).text).toMatch(
      /^1 heavy run is going/,
    );
  });
});

describe("the lock's ports", () => {
  const server = serverFactory();
  const why = "it answered something else";

  it("gives the holder, none when it's free, and stops when every port is a stranger's", () => {
    const holder: Holder = { run: "e2e", worktree: "w", pid: 1, started: new Date() };
    expect(holderIn({ kind: "held", holder, port: 28733, strangers: [] })).toEqual({
      holder,
      unanswered: [],
      warnings: [],
    });
    expect(holderIn({ kind: "free", strangers: [] })).toEqual({
      holder: undefined,
      unanswered: [],
      warnings: [],
    });
    const late = { port: 28743, why: "it didn't answer in time" };
    expect(holderIn({ kind: "unknown", unanswered: [late], strangers: [] })).toEqual({
      holder: undefined,
      unanswered: [28743],
      warnings: [],
    });
    const strangers = [
      { port: 28733, why },
      { port: 28743, why },
    ];
    expect(() => holderIn({ kind: "stranger", strangers })).toThrow(StrangerOnPortError);
  });

  it("is free, exit 0, with a warning, when a stranger sits on the first port only", async () => {
    const [first = 0, second = 0] = await freePorts(2);
    await server(first, "HTTP/1.1 400 Bad Request\r\n\r\n");
    const { holder, warnings } = holderIn(await holderOfAny([first, second]));
    expect(warnings).toEqual([
      `Warning: port ${first}, one of the heavy-run lock's, is taken by something else (${why}); ` +
        "the lock uses another.",
    ]);
    expect(report([], "/x/stream-b", holder)).toMatchObject({ exitCode: 0 });
  });

  it("counts the machine busy, exit 1, when a port doesn't answer in time, never a stranger", async () => {
    const [first = 0, second = 0] = await freePorts(2);
    await server(first, undefined);
    const found = holderIn(await holderOfAny([first, second], { answerMs: 200 }));
    expect(found).toEqual({ holder: undefined, unanswered: [first], warnings: [] });
    expect(report([], "/x/stream-b", found.holder, found.unanswered)).toEqual({
      text: [
        "A heavy run may be going on this machine:",
        `  port ${first} of the heavy-run lock's didn't answer in time, as a heavy run's may not ` +
          "on a busy machine",
        "Wait for it to finish, or run CI on your branch: gh workflow run ci.yml --ref <branch>",
      ].join("\n"),
      exitCode: 1,
    });
  });
});

describe("--claim", () => {
  it("takes the command after --", () => {
    expect(claimedCommand([])).toBeUndefined();
    expect(claimedCommand(["--claim", "--", "npx", "playwright", "test", "a b"])).toEqual({
      command: "npx",
      args: ["playwright", "test", "a b"],
    });
    expect(claimedCommand(["--claim"])).toMatch(/^Usage/);
    expect(claimedCommand(["--claim", "--"])).toMatch(/^Usage/);
    expect(claimedCommand(["--", "x", "--claim"])).toMatch(/^Usage/);
  });
});

describe("machine-busy.ts, run", () => {
  const SCRIPT = join(import.meta.dirname, "machine-busy.ts");
  const server = serverFactory();
  const tempDir = tempDirFactory("webforge-machine-busy-");
  const locks: Lock[] = [];
  afterEach(async () => {
    for (const lock of locks.splice(0)) await lock.release();
  });

  // machine-busy itself, in a process of its own: it lists the machine's processes, which takes
  // PowerShell on Windows seconds, more under another worktree's heavy run (ADR 0014).
  const SPAWNED = scaledTestTimeout(30_000);

  it(
    "exits 2 when every port of the lock's is taken by something else",
    async () => {
      const port = await freePort();
      await server(port, "SSH-2.0-OpenSSH_9.6\r\n");
      const { code, stderr } = await runNode([SCRIPT], { env: claimingEnv(port) });
      expect(code).toBe(2);
      expect(stderr).toContain(`Port ${port} is taken by something else`);
      expect(stderr).toContain("WEBFORGE_HEAVY_RUN_PORT");
    },
    SPAWNED,
  );

  it(
    "is busy, exit 1, while a port of the lock's doesn't answer, naming it",
    async () => {
      const port = await freePort();
      await server(port, undefined);
      const { code, stdout } = await runNode([SCRIPT], { env: claimingEnv(port) });
      expect(code).toBe(1);
      expect(stdout).toContain(`port ${port} of the heavy-run lock's didn't answer in time`);
    },
    SPAWNED,
  );

  it(
    "is busy, exit 1, while the machine is claimed, naming the claim",
    async () => {
      const port = await freePort();
      const result = await claim({ run: "bench", worktree: "/x/stream-z", pid: 9 }, [port]);
      if (result.kind !== "claimed") throw new Error(result.kind);
      locks.push(result.lock);
      const { code, stdout } = await runNode([SCRIPT], { env: claimingEnv(port) });
      expect(code).toBe(1);
      expect(stdout).toMatch(/^ {2}bench in stream-z \(since \d\d:\d\d, claimed\)$/m);
    },
    SPAWNED,
  );

  it(
    "runs a command holding the machine with --claim, passing its exit code on",
    async () => {
      const port = await freePort();
      const out = join(tempDir(), "probe.json");
      const env = claimingEnv(port, { PROBE_OUT: out, PROBE_EXIT: "4" });
      const command = [process.execPath, PROBE_PNPM, "a b", "--update"];
      const { code } = await runNode([SCRIPT, "--claim", "--", ...command], { env });
      expect(code).toBe(4);
      expect(readProbe(out)).toEqual({ argv: ["a b", "--update"], heavyRun: "1", portHeld: true });
    },
    SPAWNED,
  );
});
