import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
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
  readProbes,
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
  // A checkout, as the scripts run in, apart from the record, which would change it: the static
  // checks' pass counts only while the worktree's state can be read and is unchanged (#2722).
  const repo = join(dir, "repo");
  mkdirSync(repo);
  expect(spawnSync("git", ["init", "-q"], { cwd: repo }).status).toBe(0);
  const env = claimingEnv(port, { npm_execpath: PROBE_PNPM, PROBE_OUT: out, ...more });
  const ran = await runNode([HEAVY_RUN, ...args], { cwd: repo, env });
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
    // The same steps as when it claims (#2722): the static checks, then the tests without them.
    expect(readProbes(out).map(({ argv, portHeld }) => ({ argv, portHeld }))).toEqual([
      { argv: ["run", "check:static"], portHeld: false },
      { argv: ["run", "check:tests"], portHeld: false },
    ]);
  });

  describe("the static checks first, before the claim (#2722)", () => {
    it("never claims when they fail, and exits with their code", async () => {
      const { code, out, port, stderr } = await wrapper(["check:quick", "a.ts"], {
        PROBE_FAIL: "check:static",
      });
      expect(code).toBe(1);
      expect(readProbes(out)).toEqual([
        { argv: ["run", "check:static"], heavyRun: null, portHeld: false },
      ]);
      expect(stderr).toContain(
        "The static checks failed, so check:quick never claimed the machine.",
      );
      expect(await holderOf(port)).toEqual({ kind: "free" });
    });

    it.each([
      [["--except", "../other"], "--except takes a folder inside the repository, not ../other"],
      [["a.ts", "--except"], "--except needs a folder: --except tools/"],
    ])("refuses check:quick %j before the static checks, never waiting", async (args, why) => {
      const { code, out, port, stderr } = await wrapper(["check:quick", ...args]);
      expect(code).toBe(2);
      expect(existsSync(out)).toBe(false);
      expect(stderr).toContain(why);
      expect(await holderOf(port)).toEqual({ kind: "free" });
    });

    it.each([
      ["check:quick", ["check:quick:run", "--static-checked", "a.ts"]],
      ["check", ["check:tests", "a.ts"]],
    ])("claims for %s once they pass, and runs it without them", async (script, claimed) => {
      const { code, out } = await wrapper([script, "a.ts"]);
      expect(code).toBe(0);
      expect(readProbes(out)).toEqual([
        { argv: ["run", "check:static"], heavyRun: null, portHeld: false },
        { argv: ["run", ...claimed], heavyRun: "1", portHeld: true },
      ]);
    });

    it("runs in full, the static checks again, when the worktree changed while it waited", async () => {
      const port = await freePort();
      const out = join(tempDir(), "probe.json");
      const held = await claim({ run: "e2e", worktree: "w", pid: 1 }, [port]);
      if (held.kind !== "claimed") throw new Error(held.kind);
      locks.push(held.lock);
      let edits = 0;
      const lines: string[] = [];
      const running = heavyRun(["check:quick", "a.ts"], {
        env: claimingEnv(port, { npm_execpath: PROBE_PNPM, PROBE_OUT: out }),
        platform: process.platform,
        nodePath: process.execPath,
        log: (line) => lines.push(line),
        state: async () => `state ${edits}`,
      });
      await expect
        .poll(() => lines.some((line) => line.startsWith("Waiting for e2e")), { timeout: 5_000 })
        .toBe(true);
      edits++;
      await held.lock.release();
      expect(await running).toBe(0);
      expect(readProbes(out).map((call) => call.argv)).toEqual([
        ["run", "check:static"],
        ["run", "check:quick:run", "a.ts"],
      ]);
      expect(lines).toContain(
        "The worktree changed since the static checks began, so check:quick runs in full, " +
          "the static checks included, holding the machine.",
      );
    });

    it("leaves every other script as it was", async () => {
      const { out } = await wrapper(["e2e"]);
      expect(readProbes(out).map((call) => call.argv)).toEqual([["run", "e2e:run"]]);
    });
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

  it("runs try-scaffolds itself, which claims for its tests only (#2722)", () => {
    expect(scripts["try-scaffolds"]).toBe("node tools/src/try-scaffolds.ts");
    expect(scripts["try-scaffolds:run"]).toBeUndefined();
  });

  it("runs check's tests without its static checks in check:tests (#2722)", () => {
    expect(scripts["check:run"]).toBe("pnpm check:static && pnpm check:tests");
  });

  it("claims in no other script", () => {
    const claiming = Object.entries(scripts)
      .filter(([, command]) => command.includes("heavy-run.ts"))
      .map(([name]) => name);
    expect(claiming.toSorted()).toEqual([...CLAIMING_SCRIPTS].toSorted());
  });
});
