import { type ChildProcess, spawn } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it } from "vitest";
import {
  type Claimant,
  claim,
  cmdArgument,
  exitCodeOf,
  folderName,
  GREETING,
  HEAVY_RUN_PORT,
  type Holder,
  heavyRunPort,
  holderOf,
  invocation,
  type Lock,
  parseAnswer,
  pnpmCommand,
  runClaimed,
  StrangerOnPortError,
  shouldClaim,
  thisWorktree,
  waitAndClaim,
  waitingLine,
} from "./heavy-run-lock.js";
import {
  claimingEnv,
  firstLine,
  freePort,
  PROBE_PNPM,
  readProbe,
  serverFactory,
} from "./heavy-run-lock.test-helper.js";

const LIB = pathToFileURL(join(import.meta.dirname, "heavy-run-lock.ts")).href;

/** A process that claims `port` as `run` at `goAt`, prints what it found, and holds on. */
const CLAIMER = `
const { claim } = await import(process.env.LIB);
await new Promise((go) => setTimeout(go, Math.max(0, Number(process.env.GO_AT) - Date.now())));
const result = await claim(
  { run: process.env.RUN, worktree: "/home/sam/" + process.env.RUN + "-tree/", pid: process.pid },
  Number(process.env.WEBFORGE_HEAVY_RUN_PORT),
);
console.log(JSON.stringify(result.kind === "held" ? { kind: "held", holder: result.holder } : { kind: result.kind }));
if (result.kind === "claimed") setInterval(() => {}, 60_000);
`;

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

const claimant = (run: string, worktree = "stream-b"): Claimant => ({
  run,
  worktree,
  pid: process.pid,
});

async function claimed(run: string, port: number): Promise<Lock> {
  const result = await claim(claimant(run), port);
  if (result.kind !== "claimed") throw new Error(`not claimed: ${result.kind}`);
  locks.push(result.lock);
  return result.lock;
}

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
    const result = await claim(claimant("check:quick"), port);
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
      port,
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

  it("calls a server that answers nothing in time a stranger", async () => {
    const port = await freePort();
    await server(port, undefined);
    const started = Date.now();
    expect(await holderOf(port, { answerMs: 200 })).toEqual({
      kind: "stranger",
      why: "it didn't answer",
    });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("calls a greeting with a path, or no run, a stranger", async () => {
    const line = (holder: object) => `${GREETING}\n${JSON.stringify(holder)}\n`;
    const started = new Date().toISOString();
    expect(parseAnswer(line({ run: "e2e", worktree: "w", pid: 1, started }))).toMatchObject({
      kind: "held",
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
    expect(await claim(claimant("check"), port)).toEqual({ kind: "held", holder: lock.holder });
  });

  it("reports a stranger on the port, never waiting on it", async () => {
    const port = await freePort();
    await server(port, "HTTP/1.1 400 Bad Request\r\n\r\n");
    expect(await claim(claimant("check"), port)).toMatchObject({ kind: "stranger" });
    await expect(
      waitAndClaim(claimant("check"), { port, onWait: () => {}, pollMs: 10 }),
    ).rejects.toThrow(StrangerOnPortError);
    await expect(
      waitAndClaim(claimant("check"), { port, onWait: () => {}, pollMs: 10 }),
    ).rejects.toThrow(`Port ${port} is taken by something else`);
  });

  it("waits while the machine is held, says whom for at once and again, then claims it", async () => {
    const port = await freePort();
    const holding = await claimed("e2e", port);
    const told: Holder[] = [];
    const waiting = waitAndClaim(claimant("check:quick"), {
      port,
      onWait: (holder) => told.push(holder),
      pollMs: 20,
      remindMs: 150,
    });
    await expect.poll(() => told.length, { timeout: 5_000 }).toBeGreaterThanOrEqual(2);
    expect(told[0]).toEqual(holding.holder);
    await holding.release();
    const lock = await waiting;
    locks.push(lock);
    expect(lock.holder.run).toBe("check:quick");
    expect(await holderOf(port)).toEqual({ kind: "held", holder: lock.holder });
  });

  it("lets go once, however often it's released", async () => {
    const port = await freePort();
    const lock = await claimed("bench", port);
    await Promise.all([lock.release(), lock.release()]);
    expect(await holderOf(port)).toEqual({ kind: "free" });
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
    expect(lines[0]).toBe(waitingLine(holding.holder));
    await holding.release();
    expect(await running).toBe(0);
    expect(readProbe(out).portHeld).toBe(true);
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

describe("the settings", () => {
  it("takes the port from WEBFORGE_HEAVY_RUN_PORT, or 28733", () => {
    expect(HEAVY_RUN_PORT).toBe(28733);
    expect(heavyRunPort({})).toBe(28733);
    expect(heavyRunPort({ WEBFORGE_HEAVY_RUN_PORT: "" })).toBe(28733);
    expect(heavyRunPort({ WEBFORGE_HEAVY_RUN_PORT: "40001" })).toBe(40001);
    expect(() => heavyRunPort({ WEBFORGE_HEAVY_RUN_PORT: "70000" })).toThrow(/port number/);
    expect(() => heavyRunPort({ WEBFORGE_HEAVY_RUN_PORT: "x" })).toThrow(/port number/);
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
    expect(waitingLine({ run: "e2e", worktree: "stream-a", pid: 1, started })).toBe(
      "Waiting for e2e in stream-a, since 09:05.",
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
    expect(cmdArgument("--grep=Picker")).toBe("--grep=Picker");
  });
});
