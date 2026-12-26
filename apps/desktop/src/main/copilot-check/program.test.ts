import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CheckOptions, CheckOutcome } from "./run.js";
import type { View } from "./window.js";

const held = vi.hoisted(() => ({
  clipboard: "",
  opened: [] as string[],
  exits: 0,
  handled: [] as string[],
  views: [] as unknown[],
  press: (_id: string): void => undefined,
  closed: (): void => undefined,
  run: vi.fn(),
}));
vi.mock("electron", () => ({
  app: {
    setPath: vi.fn(),
    on: (event: string) => void held.handled.push(event),
    whenReady: async () => undefined,
    exit: () => {
      held.exits += 1;
    },
  },
  clipboard: {
    readText: async () => held.clipboard,
    writeText: (text: string) => {
      held.clipboard = text;
    },
    clear: () => {
      held.clipboard = "";
    },
  },
  net: { fetch: vi.fn() },
  shell: { openExternal: async (url: string) => void held.opened.push(url) },
}));
vi.mock("./window.js", () => ({
  openWindow: async (pressed: (id: string) => void) => {
    held.press = pressed;
    return {
      window: { on: (_event: string, closed: () => void) => (held.closed = closed) },
      show: (view: unknown) => held.views.push(view),
    };
  },
}));
vi.mock("./run.js", () => ({ runCheck: held.run }));

const last = () => held.views.at(-1) as View;
const real = process.execPath;
let place = "";

/** Starts the program in a folder of its own, with a check that hands over its options. */
async function start(clientId: string | undefined) {
  mkdirSync(join(place, "program"));
  process.execPath = join(place, "program", "check.exe");
  if (clientId !== undefined) writeFileSync(join(place, "client-id.txt"), clientId);
  const outcome = Promise.withResolvers<CheckOutcome>();
  const options = Promise.withResolvers<CheckOptions>();
  held.run.mockImplementation((given: CheckOptions) => {
    options.resolve(given);
    return outcome.promise;
  });
  vi.resetModules();
  const { startCheck } = await import("./program.js");
  return { done: startCheck(), options: options.promise, end: outcome.resolve };
}
const RECORD = { answers: { "a reply came": "yes" }, hosts: [], tokensOnDisk: "no" };
const recorded = { status: "recorded", record: RECORD } as unknown as CheckOutcome;

beforeEach(() => {
  Object.assign(process, { resourcesPath: "resources" });
  place = mkdtempSync(join(tmpdir(), "check-program-"));
  Object.assign(held, { clipboard: "", opened: [], exits: 0, handled: [], views: [] });
  held.run.mockReset();
});
afterEach(() => {
  process.execPath = real;
  vi.useRealTimers();
  rmSync(place, { recursive: true, force: true });
});

it.each([undefined, "", "not an id!"])("sends nothing with a Client ID of %o", async (id) => {
  await (await start(id)).done;
  expect(last().title).toBe("Not ready yet");
  expect(held.run).not.toHaveBeenCalled();
});

it("copies the code, opens GitHub's page, and takes the code off the clipboard after", async () => {
  const { options, done, end } = await start(" Ov23liMadeUpClient0\r\n");
  const { clientId, showCode, step } = await options;
  expect(clientId).toBe("Ov23liMadeUpClient0");
  showCode("MADE-UPCD");
  expect(last().code).toBe("MADE-UPCD");
  held.press("copy");
  expect(held.clipboard).toBe("MADE-UPCD");
  held.press("github");
  expect(held.opened).toEqual(["https://github.com/login/device"]);
  step("Signed in.");
  expect(last().code).toBeUndefined();
  await vi.waitFor(() => expect(held.clipboard).toBe(""));
  end({ status: "stopped" });
  await done;
});

it("leaves something else on the clipboard alone", async () => {
  const { options, done, end } = await start("Ov23liMadeUpClient0");
  const { showCode, step } = await options;
  showCode("MADE-UPCD");
  held.press("copy");
  held.clipboard = "Someone's own words";
  step("Signed in.");
  end({ status: "stopped" });
  await done;
  expect(held.clipboard).toBe("Someone's own words");
});

it("saves the record only when asked, exactly as shown", async () => {
  const { done, end } = await start("Ov23liMadeUpClient0");
  end(recorded);
  await done;
  const file = join(place, "record.json");
  expect(existsSync(file)).toBe(false);
  const shown = last().record;
  held.press("save");
  expect(shown).toContain(readFileSync(file, "utf8"));
});

it("keeps nothing with Don't Save, even with Save after it", async () => {
  const { done, end } = await start("Ov23liMadeUpClient0");
  end(recorded);
  await done;
  held.press("dont-save");
  held.press("save");
  expect(existsSync(join(place, "record.json"))).toBe(false);
});

it.each([
  [{ status: "unsafe-record" }, "unsafe-record"],
  [{ status: "not-signed-in", why: "refused" }, "not-signed-in: refused"],
])("says why %o has no record", async (outcome, why) => {
  const { done, end } = await start("Ov23liMadeUpClient0");
  end(outcome as CheckOutcome);
  await done;
  expect(last().text.join()).toContain(why);
  expect(last().buttons).toBeUndefined();
});

it("stops the check when the window closes, takes the code away and quits", async () => {
  const { options } = await start("Ov23liMadeUpClient0");
  const { signal, showCode } = await options;
  showCode("MADE-UPCD");
  held.press("copy");
  // Electron quits by itself with the last window unless this is handled, and nothing is cleaned up.
  expect(held.handled).toContain("window-all-closed");
  const left = join(place, "check-data", "run", "cache");
  mkdirSync(left, { recursive: true });
  vi.useFakeTimers();
  held.closed();
  expect(signal.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(3_000);
  expect(held.clipboard).toBe("");
  expect(held.exits).toBe(1);
  expect(existsSync(join(place, "check-data", "run"))).toBe(false);
});
