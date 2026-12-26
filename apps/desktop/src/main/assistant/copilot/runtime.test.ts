import { existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loggedLines } from "../../log-capture.test-helper.js";
import { fakeRuntime } from "./fake-runtime.test-helper.js";
import type { RuntimePlan } from "./fake-runtime-process.test-helper.js";
import { sweepRunFolders } from "./run-folder.js";
import { type CopilotRuntime, createCopilotRuntime, type RuntimeHold } from "./runtime.js";

const tempDir = tempDirFactory("webforge-copilot-runtime-");
const MINUTE = 60_000;

const open: CopilotRuntime[] = [];
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await Promise.all(open.splice(0).map((runtime) => runtime.stop()));
});

/** The runtime's keeper over a stand-in program, and the folder its runs are in. */
function setUp(plan?: RuntimePlan, swept: Promise<void> = Promise.resolve()) {
  const dir = tempDir();
  const userData = join(dir, "user-data");
  const fake = fakeRuntime(join(dir, "program"), plan);
  const runtime = createCopilotRuntime({ userData, path: fake.path, swept: () => swept });
  open.push(runtime);
  const folders = () =>
    existsSync(join(userData, "copilot-runs")) ? readdirSync(join(userData, "copilot-runs")) : [];
  return { fake, runtime, userData, folders };
}

/** Time that moves only as the test says, for the waits here: the program's own time is real. */
const stopClock = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });

async function held(runtime: CopilotRuntime): Promise<RuntimeHold> {
  const hold = await runtime.hold();
  if (hold.status !== "held") throw new Error(`Not held: ${hold.status}`);
  return hold;
}

describe("the life of Copilot's runtime (6.37c)", () => {
  it("starts it at the first hold, and gives the next the same one", async () => {
    const { fake, runtime } = setUp();
    expect(fake.starts()).toEqual([]);
    const both = await Promise.all([held(runtime), held(runtime)]);
    await held(runtime);
    expect(both[0].client).toBe(both[1].client);
    expect(fake.running()).toHaveLength(1);
    expect(fake.starts()).toHaveLength(1);
  });

  it("stops it five minutes after the last hold, which a hold in between starts again", async () => {
    const { fake, runtime, folders } = setUp();
    const [first, second] = [await held(runtime), await held(runtime)];
    stopClock();
    first.release();
    first.release();
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(fake.running(), "held for an hour, by a question's wait say").toHaveLength(1);

    second.release();
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    const third = await held(runtime);
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    third.release();
    await vi.advanceTimersByTimeAsync(5 * MINUTE - 1);
    expect(fake.running()).toHaveLength(1);
    expect(folders()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    vi.useRealTimers();
    await expect.poll(fake.running).toEqual([]);
    await expect.poll(folders).toEqual([]);
    expect(fake.starts()).toHaveLength(1);
  });

  it("stops it at once when it's told to, whatever holds it, and starts another at the next need", async () => {
    const { fake, runtime, folders } = setUp();
    const hold = await held(runtime);
    await runtime.stop();
    expect(fake.running()).toEqual([]);
    expect(folders()).toEqual([]);
    // The SDK would start it again by itself.
    expect(() => hold.client).toThrow();
    hold.release();
    await held(runtime);
    expect(fake.starts()).toHaveLength(2);
  });

  it("gives nothing to whoever asked while it was starting, once it's told to stop", async () => {
    const swept = Promise.withResolvers<void>();
    const { fake, runtime, folders } = setUp({}, swept.promise);
    const asked = runtime.hold();
    const over = vi.fn();
    const stopped = runtime.stop().then(over);
    await new Promise((resolve) => setImmediate(resolve));
    // Its folder is still to be made, and removed: quitting waits for no more than the stop.
    expect(over).not.toHaveBeenCalled();
    swept.resolve();
    await stopped;
    expect(folders()).toEqual([]);
    expect(await asked).toEqual({ status: "stopped" });
    expect(fake.starts()).toEqual([]);
  });

  it("starts none after it's told to stop, though someone found the one before it hung", async () => {
    const { fake, runtime } = setUp();
    (await held(runtime)).release();
    fake.plan({ deaf: true });
    stopClock();
    const first = runtime.hold();
    await vi.advanceTimersByTimeAsync(3_000);
    const second = runtime.hold();
    // The first gives it up, and starts another.
    await vi.advanceTimersByTimeAsync(2_000);
    await held({ ...runtime, hold: () => first });
    expect(fake.starts()).toHaveLength(2);
    const stopped = runtime.stop();
    await vi.advanceTimersByTimeAsync(1_500);
    await stopped;
    // The second gives up the one it asked, long since dropped.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await second).toEqual({ status: "stopped" });
    expect(fake.starts()).toHaveLength(2);
    expect(fake.running()).toEqual([]);
  });

  it("ends one that doesn't answer, after its time to stop by itself", async () => {
    const { fake, runtime, folders } = setUp();
    await held(runtime);
    fake.plan({ deaf: true });
    const from = performance.now();
    await runtime.stop();
    expect(performance.now() - from).toBeGreaterThan(1_400);
    expect(fake.running()).toEqual([]);
    expect(folders()).toEqual([]);
  });

  it("lets a reply finish when another provider is chosen, then stops with no five minutes", async () => {
    const { fake, runtime } = setUp();
    const hold = await held(runtime);
    runtime.chosen(false);
    expect(fake.running()).toHaveLength(1);
    hold.release();
    await expect.poll(fake.running).toEqual([]);

    // A hold isn't a choice: it stops at once after this one too.
    (await held(runtime)).release();
    await expect.poll(fake.running).toEqual([]);

    // Nothing holds it: at once.
    runtime.chosen(true);
    (await held(runtime)).release();
    expect(fake.running()).toHaveLength(1);
    runtime.chosen(false);
    await expect.poll(fake.running).toEqual([]);
    expect(fake.starts()).toHaveLength(3);
  });

  it("keeps it when Copilot is chosen again before the reply ends", async () => {
    const { fake, runtime } = setUp();
    const hold = await held(runtime);
    runtime.chosen(false);
    runtime.chosen(true);
    stopClock();
    hold.release();
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    vi.useRealTimers();
    await held(runtime);
    expect(fake.starts()).toHaveLength(1);
  });

  it("starts another in place of one that crashed", async () => {
    const { fake, runtime, folders } = setUp();
    (await held(runtime)).release();
    await fake.crash();
    await held(runtime);
    expect(fake.starts()).toHaveLength(2);
    expect(fake.running()).toHaveLength(1);
    await expect.poll(folders).toHaveLength(1);
  });

  it("starts another in place of one that hangs, five seconds after asking it", async () => {
    const { fake, runtime } = setUp();
    (await held(runtime)).release();
    fake.plan({ deaf: true });
    stopClock();
    const asked = runtime.hold();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(fake.starts()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await asked).toMatchObject({ status: "held" });
    expect(fake.starts()).toHaveLength(2);
    // The hung one is ended once its time to stop by itself is over.
    await vi.advanceTimersByTimeAsync(1_500);
    vi.useRealTimers();
    await expect.poll(fake.running).toHaveLength(1);
  });

  const notHere = (): string => {
    throw new Error("nothing-here");
  };
  it.each<[string, RuntimePlan, ((userData: string) => string) | undefined]>([
    ["isn't there", {}, (userData) => join(userData, "nothing-here")],
    ["has no path", {}, notHere],
    ["exits at once", { start: "exits" }, undefined],
  ])("says so when the program %s, once a minute, by a code alone", async (_why, plan, where) => {
    const lines = loggedLines();
    const { fake, userData, folders } = setUp(plan);
    const path = vi.fn(where === undefined ? fake.path : () => where(userData));
    const runtime = createCopilotRuntime({ userData, path, swept: async () => undefined });
    open.push(runtime);
    stopClock();
    expect(await runtime.hold()).toEqual({ status: "start-failed" });
    expect(await runtime.hold()).toEqual({ status: "start-failed" });
    expect(path).toHaveBeenCalledTimes(1);
    expect(folders()).toEqual([]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("copilot-start");
    expect(lines.join("\n")).not.toMatch(/LAST-WORDS|nothing-here/);

    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(await runtime.hold()).toEqual({ status: "start-failed" });
    expect(path).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("gives up on one that never answers its start, after half a minute", async () => {
    const { fake, runtime } = setUp({ start: "hangs" });
    stopClock();
    const asked = runtime.hold();
    // Real time for the program to start, then the wait's.
    await vi.waitUntil(() => fake.asked("connect").length === 1, { timeout: 10_000 });
    await vi.advanceTimersByTimeAsync(30_000);
    // And its time to stop.
    await vi.advanceTimersByTimeAsync(1_500);
    expect(await asked).toEqual({ status: "start-failed" });
    expect(fake.running()).toEqual([]);
  });
});

describe("a run's folder and environment (6.37c)", () => {
  it("are its own: nothing of the person's is given to it", async () => {
    // The last five Windows gives a program by itself, unless they're set.
    for (const name of [
      ...["GITHUB_TOKEN", "GH_TOKEN", "COPILOT_HOME", "NODE_OPTIONS"],
      ...["USERNAME", "USERDOMAIN", "LOGONSERVER", "HOMEDRIVE", "HOMEPATH"],
    ]) {
      vi.stubEnv(name, "PLANTED");
    }
    vi.stubEnv("HTTPS_PROXY", "http://proxy.example:3128");
    const { fake, runtime, userData } = setUp();
    await held(runtime);
    const [start] = fake.starts();
    if (start === undefined) throw new Error("Not started");
    expect(JSON.stringify([start.env, start.args])).not.toContain("PLANTED");
    expect(start.env.COPILOT_TELEMETRY_DISABLED).toBe("true");
    expect(start.env.HTTPS_PROXY).toBe("http://proxy.example:3128");
    const runs = join(userData, "copilot-runs");
    // It says its folder without the links in its path: macOS has one to its temporary folder.
    expect(start.folder.startsWith(realpathSync(runs))).toBe(true);
    for (const name of ["HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "COPILOT_HOME"]) {
      expect(start.env[name]?.startsWith(runs), name).toBe(true);
    }
  });

  it("are swept away before the first start, when a crash left some", async () => {
    const { fake, userData, folders } = setUp();
    mkdirSync(join(userData, "copilot-runs", "left", "home"), { recursive: true });
    writeFileSync(join(userData, "copilot-runs", "left", "home", "state"), "x");
    const swept = sweepRunFolders(userData);
    const runtime = createCopilotRuntime({ userData, path: fake.path, swept: () => swept });
    open.push(runtime);
    await held(runtime);
    expect(folders()).toHaveLength(1);
    expect(folders()).not.toContain("left");
    // None at all is no fault.
    await sweepRunFolders(join(userData, "nothing"));
  });
});
