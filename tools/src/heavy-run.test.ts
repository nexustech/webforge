import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { heavyRun } from "./heavy-run.js";
import { claim, holderOf, type Lock } from "./lib/heavy-run-lock.js";
import {
  claimingEnv,
  freePort,
  PROBE_PNPM,
  readProbe,
  runNode,
  serverFactory,
} from "./lib/heavy-run-lock.test-helper.js";
import { CLAIMING_SCRIPTS } from "./lib/heavy-run-scan.js";

const HEAVY_RUN = join(import.meta.dirname, "heavy-run.ts");
const ROOT = join(import.meta.dirname, "../..");

const tempDir = tempDirFactory("webforge-heavy-run-");
const server = serverFactory();
const locks: Lock[] = [];
afterEach(async () => {
  for (const lock of locks.splice(0)) await lock.release();
});

/** Runs heavy-run.ts as the root scripts do, with the stand-in for pnpm as the pnpm running it. */
async function wrapper(args: readonly string[], more: NodeJS.ProcessEnv = {}, onPort?: number) {
  const port = onPort ?? (await freePort());
  const dir = tempDir();
  const out = join(dir, "probe.json");
  const env = claimingEnv(port, { npm_execpath: PROBE_PNPM, PROBE_OUT: out, ...more });
  const ran = await runNode([HEAVY_RUN, ...args], { cwd: dir, env });
  return { ...ran, port, out };
}

describe("heavy-run.ts", () => {
  it("runs `pnpm run <script>:run`, every argument unchanged, holding the machine", async () => {
    const args = [
      "app/x.spec.ts",
      "--update",
      "--",
      "--grep",
      "a b",
      'q"uote',
      "x'y",
      "$HOME",
      "%PATH%",
      "a&b|c",
    ];
    const { code, out, port } = await wrapper(["e2e", ...args]);
    expect(code).toBe(0);
    expect(readProbe(out)).toEqual({
      argv: ["run", "e2e:run", ...args],
      heavyRun: "1",
      portHeld: true,
    });
    expect(await holderOf(port)).toEqual({ kind: "free" });
  });

  it("exits with the script's exit code", async () => {
    const { code } = await wrapper(["visual:docker", "--update"], { PROBE_EXIT: "3" });
    expect(code).toBe(3);
  });

  it.each([
    ["on CI", { CI: "true" }],
    ["inside a heavy run", { WEBFORGE_HEAVY_RUN: "1" }],
  ])("runs the script without claiming %s", async (_, env) => {
    const { code, out } = await wrapper(["check"], env);
    expect(code).toBe(0);
    expect(readProbe(out)).toEqual({ argv: ["run", "check:run"], heavyRun: "1", portHeld: false });
  });

  it("stops, exit 2, when the port is taken by something else", async () => {
    const port = await freePort();
    await server(port, "220 ftp.example.com ready\r\n");
    const { code, stderr, out } = await wrapper(["e2e"], {}, port);
    expect(code).toBe(2);
    expect(stderr).toContain(`Port ${port} is taken by something else`);
    expect(stderr).toContain("WEBFORGE_HEAVY_RUN_PORT");
    expect(existsSync(out)).toBe(false);
  });

  it("stops, exit 2, on a port setting that isn't a port", async () => {
    const { code, stderr } = await wrapper(["e2e"], { WEBFORGE_HEAVY_RUN_PORT: "not a port" });
    expect(code).toBe(2);
    expect(stderr).toMatch(/WEBFORGE_HEAVY_RUN_PORT must be a port number/);
  });

  it("names itself after its script while it holds the machine, in this process too", async () => {
    const port = await freePort();
    const out = join(tempDir(), "probe.json");
    const held = await claim({ run: "bench", worktree: "w", pid: 1 }, [port]);
    if (held.kind !== "claimed") throw new Error(held.kind);
    locks.push(held.lock);
    const lines: string[] = [];
    const running = heavyRun(["e2e:perf"], {
      env: claimingEnv(port, { npm_execpath: PROBE_PNPM, PROBE_OUT: out }),
      platform: process.platform,
      nodePath: process.execPath,
      log: (line) => lines.push(line),
    });
    await expect
      .poll(() => lines, { timeout: 5_000 })
      .toEqual([expect.stringMatching(/^Waiting for bench in w, since \d\d:\d\d\.$/)]);
    await held.lock.release();
    expect(await running).toBe(0);
    expect(readProbe(out).argv).toEqual(["run", "e2e:perf:run"]);
  });

  it("refuses a call without a script", async () => {
    const lines: string[] = [];
    const context = {
      env: {},
      platform: process.platform,
      nodePath: process.execPath,
      log: (line: string) => lines.push(line),
    };
    expect(await heavyRun([], context)).toBe(2);
    expect(await heavyRun(["--update"], context)).toBe(2);
    expect(lines[0]).toMatch(/^Usage: node tools\/src\/heavy-run\.ts <script>/);
  });
});

describe("the root package.json", () => {
  const { scripts } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
    scripts: Record<string, string>;
  };

  it.each(CLAIMING_SCRIPTS)("runs %s through heavy-run.ts, its command in <name>:run", (name) => {
    expect(scripts[name]).toBe(`node tools/src/heavy-run.ts ${name}`);
    expect(scripts[`${name}:run`]).toBeDefined();
    expect(scripts[`${name}:run`]).not.toContain("heavy-run.ts");
  });

  it("claims in no other script", () => {
    const claiming = Object.entries(scripts)
      .filter(([, command]) => command.includes("heavy-run.ts"))
      .map(([name]) => name);
    expect(claiming.toSorted()).toEqual([...CLAIMING_SCRIPTS].toSorted());
  });
});
