import * as fs from "node:fs/promises";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it, vi } from "vitest";
import { covers } from "../../shared/assistant-reach.js";
import type { AssistantStatus } from "../../shared/ipc/assistant.js";
import { createTurns } from "../in-turn.js";
import type { JsonStoreFiles } from "../json-store.js";
import { loggedLines } from "../log-capture.test-helper.js";
import { OPENROUTER_KEY, providersWith, SERVER_KEY } from "./assistant-providers.js";
import { createAssistantSettings, givenFor, keysLeftOf } from "./assistant-settings.js";

/** The providers as they are while Copilot isn't offered. */
const providerOf = providersWith(undefined);

const tempDir = tempDirFactory("webforge-assistant-settings-");

/**
 * Settings in a fresh folder at `clock`'s time, with the keys' side recorded: their turn is a
 * real one, as the keys' is. `files` stands in for the disk.
 */
function setUp(clock: { now: Date }, files?: JsonStoreFiles, dir = tempDir()) {
  const keys = {
    listed: () => [],
    turn: createTurns(),
    forgetKeysOf: vi.fn(async (_from: unknown, _to: unknown) => undefined),
    leaving: vi.fn(),
    forgetAll: vi.fn(async () => undefined),
    forgetLeft: vi.fn(async (_names: readonly string[]) => undefined),
    undeleted: vi.fn((): readonly string[] => []),
  };
  const emit = vi.fn();
  // What the status is doesn't matter here: that the window was told does.
  const changed = vi.fn(async () => ({}) as AssistantStatus);
  const settings = createAssistantSettings({
    dir,
    now: () => clock.now,
    keys,
    providerOf,
    projectOf: () => undefined,
    emit,
    changed,
    ...(files === undefined ? {} : { files }),
  });
  return { settings, keys, emit, changed };
}

describe("the assistant's settings (#2004)", () => {
  it("lets last month's spend go at the month's turn, as read and as written", async () => {
    const clock = { now: new Date(2026, 11, 31, 23, 59) };
    const { settings } = setUp(clock);
    await settings.addCost(2);
    expect((await settings.read()).month).toEqual({ key: "2026-12", spentUsd: 2, warned: false });

    clock.now = new Date(2027, 0, 1, 0, 1);
    expect((await settings.read()).month).toEqual({ key: "2027-01", spentUsd: 0, warned: false });
    // A write starts from this month's, not December's, so the spend doesn't carry over.
    expect(await settings.addCost(1)).toMatchObject({ spentUsd: 1, reached: false });
    expect((await settings.read()).month).toEqual({ key: "2027-01", spentUsd: 1, warned: false });
  });

  it("tells the keys which provider it left, never for the same one, and forgets all when off", async () => {
    const { settings, keys } = setUp({ now: new Date(2026, 11, 15) });
    const first = { kind: "server", baseUrl: "https://models.example/v1" } as const;
    await settings.update({ provider: first });
    await settings.update({ provider: first });
    await settings.update({ provider: { kind: "server", baseUrl: "https://other.example/v1" } });
    const other = { kind: "server", baseUrl: "https://other.example/v1" } as const;
    expect(keys.forgetKeysOf.mock.calls).toEqual([
      [{ kind: "openrouter" }, first],
      [first, other],
    ]);
    expect(keys.leaving).toHaveBeenCalledTimes(2);

    await settings.setEnabled(false, 1);
    expect(keys.forgetAll).toHaveBeenCalledTimes(1);
  });

  it("preselects only for the settings its list was asked for, and only where none is chosen (#2532)", async () => {
    const { settings } = setUp({ now: new Date(2026, 11, 15) });
    const model = (id: string) => ({
      id,
      name: id,
      maker: null,
      tested: true,
      zdr: true,
      perReplyUsd: null,
      pricey: false,
    });
    const local = { kind: "lmstudio", baseUrl: "http://localhost:1234/v1" } as const;
    await settings.update({ provider: local });
    const asked = { provider: local, allowRetainingModels: false };
    // A list OpenRouter gave, asked before the change: not this provider's.
    const openRouter = { provider: { kind: "openrouter" }, allowRetainingModels: false } as const;
    expect(await settings.preselect(model("openrouter/model"), openRouter)).toBe(false);
    // One asked while models that may keep requests were allowed, since turned off (AIA-7).
    const allowing = { ...asked, allowRetainingModels: true };
    expect(await settings.preselect(model("keeps/model"), allowing)).toBe(false);
    expect((await settings.read()).model).toBeNull();

    expect(await settings.preselect(model("qwen"), asked)).toBe(true);
    expect(await settings.preselect(model("llama"), asked)).toBe(false);
    expect((await settings.read()).model?.id).toBe("qwen");
  });
});

describe("consent's reach (§4)", () => {
  const openRouter = { reach: "openrouter" } as const;
  const local = { reach: "this-computer" } as const;
  const server = (host: string) => ({ reach: "server", host }) as const;

  it("covers the same reach, and a named server only by the same host", () => {
    expect(covers(openRouter, openRouter)).toBe(true);
    expect(covers(server("a.example"), server("a.example"))).toBe(true);
    expect(covers(server("a.example"), server("b.example"))).toBe(false);
    expect(covers(openRouter, server("a.example"))).toBe(false);
    expect(covers(server("a.example"), openRouter)).toBe(false);
  });

  it("covers this computer with any consent, and nothing that leaves it with a local one's", () => {
    expect(covers(openRouter, local)).toBe(true);
    expect(covers(server("a.example"), local)).toBe(true);
    expect(covers(local, openRouter)).toBe(false);
    expect(covers(local, server("a.example"))).toBe(false);
    expect(covers(null, local)).toBe(false);
  });
});

describe("a key the store can't delete (#2533)", () => {
  const failure = Object.assign(new Error("could not delete assistant/openrouter"), {
    code: "EACCES",
  });

  it("turns off all the same: the consent cleared, the window told, then the failure", async () => {
    const { settings, keys, changed } = setUp({ now: new Date(2026, 11, 15) });
    await settings.setEnabled(true, 1);
    changed.mockClear();
    keys.forgetAll.mockRejectedValueOnce(failure);

    await expect(settings.setEnabled(false, 1)).rejects.toBe(failure);
    expect(await settings.read()).toMatchObject({ consentVersion: null, consentReach: null });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("reports the keys' failure, and logs a telling that fails after it by its code", async () => {
    const lines = loggedLines();
    const { settings, keys, changed } = setUp({ now: new Date(2026, 11, 15) });
    keys.forgetAll.mockRejectedValueOnce(failure);
    changed.mockRejectedValueOnce(new TypeError("status unreadable"));

    await expect(settings.setEnabled(false, 1)).rejects.toBe(failure);
    expect(lines).toEqual(["Webforge could not finish turning the assistant off (code=TypeError)"]);
  });

  it("leaves the provider as it was when the old one's key can't be deleted, telling nothing", async () => {
    const { settings, keys, changed } = setUp({ now: new Date(2026, 11, 15) });
    keys.forgetKeysOf.mockRejectedValueOnce(failure);
    const lmStudio = { kind: "lmstudio", baseUrl: "http://localhost:1234/v1" } as const;

    await expect(settings.update({ provider: lmStudio, monthlyLimitUsd: 9 })).rejects.toBe(failure);
    expect(keys.forgetKeysOf.mock.calls).toEqual([[{ kind: "openrouter" }, lmStudio]]);
    expect(await settings.read()).toMatchObject({ provider: { kind: "openrouter" }, limitUsd: 5 });
    expect(keys.leaving).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
  });

  it("changes the provider in turn: a second change waits for the first's key to go (#2702)", async () => {
    const { settings, keys } = setUp({ now: new Date(2026, 11, 15) });
    const lmStudio = { kind: "lmstudio", baseUrl: "http://localhost:1234/v1" } as const;
    const server = { kind: "server", baseUrl: "https://models.example/v1" } as const;
    // OpenRouter's key is still going when a second change, to a server, is asked.
    let release = () => {};
    keys.forgetKeysOf.mockImplementationOnce(
      () => new Promise<undefined>((resolve) => (release = () => resolve(undefined))),
    );
    const first = settings.update({ provider: lmStudio });
    await vi.waitFor(() => expect(keys.forgetKeysOf).toHaveBeenCalledTimes(1));
    const second = settings.update({ provider: server });

    release();
    await Promise.all([first, second]);
    // The second started from where the first left it, and has the last word.
    expect(keys.forgetKeysOf.mock.calls).toEqual([
      [{ kind: "openrouter" }, lmStudio],
      [lmStudio, server],
    ]);
    expect((await settings.read()).provider).toEqual(server);
    expect(keys.leaving).toHaveBeenCalledTimes(2);
  });

  it("tells the window when the key went but the provider couldn't be written (#2702)", async () => {
    const unwritten = Object.assign(new Error("could not write assistant.json"), {
      code: "EACCES",
    });
    let failing = false;
    const files: JsonStoreFiles = {
      ...fs,
      rename: async (from, to) => {
        if (failing) throw unwritten;
        await fs.rename(from, to);
      },
    };
    const { settings, keys, changed } = setUp({ now: new Date(2026, 11, 15) }, files);
    const lmStudio = { kind: "lmstudio", baseUrl: "http://localhost:1234/v1" } as const;
    await settings.setEnabled(true, 1);
    changed.mockClear();
    failing = true;

    await expect(settings.update({ provider: lmStudio })).rejects.toBe(unwritten);
    failing = false;
    expect(keys.forgetKeysOf.mock.calls).toEqual([[{ kind: "openrouter" }, lmStudio]]);
    expect((await settings.read()).provider).toEqual({ kind: "openrouter" });
    // The key has gone, so the window hears the status that stands; the provider's list stays.
    expect(changed).toHaveBeenCalledTimes(1);
    expect(keys.leaving).not.toHaveBeenCalled();
  });
});

describe("the keys Turn off couldn't delete (#2755)", () => {
  const OPENROUTER = OPENROUTER_KEY;
  const SERVER = SERVER_KEY;
  /** One only a newer version knows. */
  const NEWER = "assistant/of-a-newer-version";

  /** Settings on `dir`'s file, which `failing` keeps from being written, with what's in it. */
  function onDisk() {
    const dir = tempDir();
    const disk = { failing: false };
    const files: JsonStoreFiles = {
      ...fs,
      rename: async (from, to) => {
        if (disk.failing) throw Object.assign(new Error("no"), { code: "ENOSPC" });
        await fs.rename(from, to);
      },
    };
    const path = join(dir, "assistant.json");
    const written = async (): Promise<Record<string, unknown>> =>
      JSON.parse(await fs.readFile(path, "utf8"));
    const made = setUp({ now: new Date(2026, 11, 15) }, files, dir);
    /** Turns off, `names` not deleted. */
    const turnOffLeaving = async (...names: string[]) => {
      made.keys.undeleted.mockReturnValue(names);
      made.keys.forgetAll.mockRejectedValueOnce(new Error("locked"));
      await expect(made.settings.setEnabled(false, 1)).rejects.toThrow("locked");
    };
    return { ...made, disk, path, written, turnOffLeaving };
  }

  it("keeps their names with the consent cleared, and lets them go once all are deleted", async () => {
    const { settings, keys, written, turnOffLeaving } = onDisk();
    await settings.setEnabled(true, 1);
    await turnOffLeaving(OPENROUTER, SERVER);
    expect(await written()).toMatchObject({
      consentVersion: null,
      keysLeft: [OPENROUTER, SERVER],
    });
    await turnOffLeaving(SERVER);
    expect(await written()).toMatchObject({ keysLeft: [SERVER] });

    keys.undeleted.mockReturnValue([]);
    await settings.setEnabled(false, 1);
    // Left out, not empty: a version from before it would read the file as damaged.
    expect(await written()).not.toHaveProperty("keysLeft");
  });

  it("adds nothing to the file when every key is deleted", async () => {
    const { settings, written } = onDisk();
    await settings.setEnabled(true, 1);
    await settings.setEnabled(false, 1);
    expect(await written()).not.toHaveProperty("keysLeft");
  });

  it("lets them go when the assistant is turned on: they're wanted again", async () => {
    const { settings, written, turnOffLeaving } = onDisk();
    await turnOffLeaving(OPENROUTER);
    await settings.setEnabled(true, 1);
    expect(await written()).not.toHaveProperty("keysLeft");
  });

  it("lets go only the name a new key is kept under", async () => {
    const { settings, written, turnOffLeaving } = onDisk();
    await turnOffLeaving(OPENROUTER, SERVER);
    await settings.keyKept(SERVER);
    expect(await written()).toMatchObject({ keysLeft: [OPENROUTER] });
  });

  it("lets it go with the next change that's written, when its own write fails", async () => {
    const lines = loggedLines();
    const { settings, disk, written, turnOffLeaving } = onDisk();
    await turnOffLeaving(OPENROUTER);
    disk.failing = true;
    await settings.keyKept(OPENROUTER);
    expect(lines).toEqual([
      "Webforge could not forget that a key of the assistant's was left (code=Error ENOSPC)",
    ]);
    expect(await written()).toMatchObject({ keysLeft: [OPENROUTER] });
    // Not said meanwhile: the key there now is the new one.
    expect(keysLeftOf(await settings.read())).toEqual([]);

    disk.failing = false;
    await settings.update({ monthlyLimitUsd: 9 });
    expect(await written()).toMatchObject({ limitUsd: 9 });
    expect(await written()).not.toHaveProperty("keysLeft");
    // Said again if it's left again: what was still to go doesn't take it away.
    await turnOffLeaving(OPENROUTER);
    await settings.update({ monthlyLimitUsd: 10 });
    expect(await written()).toMatchObject({ keysLeft: [OPENROUTER] });
  });

  it("treats a name only a newer version knows as the others (§11, #2865)", async () => {
    const { settings, keys, path, written, turnOffLeaving } = onDisk();
    await settings.update({ monthlyLimitUsd: 12 });
    await fs.writeFile(path, JSON.stringify({ ...(await written()), keysLeft: [NEWER] }));

    const file = await settings.read();
    expect(file.limitUsd).toBe(12);
    expect(keysLeftOf(file)).toEqual([NEWER]);
    await turnOffLeaving(OPENROUTER, NEWER);
    expect(keysLeftOf(await settings.read())).toEqual([OPENROUTER, NEWER]);
    keys.undeleted.mockReturnValue([]);
    await settings.setEnabled(false, 1);
    expect(await written()).not.toHaveProperty("keysLeft");
  });

  it("lets only the chosen provider's name go as it's turned on", async () => {
    const { settings, turnOffLeaving } = onDisk();
    await turnOffLeaving(OPENROUTER, SERVER);
    await settings.setEnabled(true, 1);
    expect(keysLeftOf(await settings.read())).toEqual([SERVER]);
  });

  it("tries only the names left on Delete Key, keeping those that stay, and turns nothing off", async () => {
    const { settings, keys, changed, turnOffLeaving } = onDisk();
    await turnOffLeaving(OPENROUTER, SERVER);
    await settings.setEnabled(true, 1);
    keys.forgetAll.mockClear();
    changed.mockClear();
    keys.forgetLeft.mockRejectedValueOnce(new Error("busy"));
    keys.undeleted.mockReturnValue([SERVER]);
    await expect(settings.deleteKeysLeft()).rejects.toThrow("busy");
    expect(changed).toHaveBeenCalledOnce();
    expect(keysLeftOf(await settings.read())).toEqual([SERVER]);

    keys.undeleted.mockReturnValue([]);
    await settings.deleteKeysLeft();
    expect(keys.forgetLeft.mock.calls).toEqual([[[SERVER]], [[SERVER]]]);
    expect(keys.forgetAll).not.toHaveBeenCalled();
    const file = await settings.read();
    expect(keysLeftOf(file)).toEqual([]);
    expect(file.consentVersion).toBe(1);
  });

  it("leaves out a name its file couldn't be read with, and keeps the rest", async () => {
    const { settings, turnOffLeaving } = onDisk();
    await settings.update({ monthlyLimitUsd: 12 });
    await turnOffLeaving(OPENROUTER, `assistant/${"x".repeat(100)}`);
    const file = await settings.read();
    expect(file.limitUsd).toBe(12);
    expect(keysLeftOf(file)).toEqual([OPENROUTER]);
  });
});

describe("a file a newer version wrote (6.37a)", () => {
  const SITE = "3f1b7c9e-0000-4000-8000-000000000001";
  /** As a version with another provider would leave it: this one knows neither it nor its reach. */
  const NEWER = {
    version: 1,
    consentVersion: 1,
    consentReach: { reach: "copilot", region: "eu" },
    provider: { kind: "copilot", account: { plan: 1 } },
    model: null,
    limitUsd: 12,
    allowRetainingModels: false,
    reviewBeforeApplying: true,
    month: { key: "2026-12", spentUsd: 3, warned: false },
    sites: { [SITE]: true },
  };

  async function newer(file: object = NEWER) {
    const dir = tempDir();
    const path = join(dir, "assistant.json");
    await fs.writeFile(path, JSON.stringify(file));
    const { settings, keys } = setUp({ now: new Date(2026, 11, 15) }, undefined, dir);
    const written = async (): Promise<unknown> => JSON.parse(await fs.readFile(path, "utf8"));
    return { settings, keys, written };
  }

  it("keeps everything in it, written for another reason and read again", async () => {
    const { settings, written } = await newer();
    expect(await settings.read()).toEqual(NEWER);
    await settings.update({ monthlyLimitUsd: 20 });
    await settings.addCost(1);
    const changed = { ...NEWER, limitUsd: 20, month: { ...NEWER.month, spentUsd: 4 } };
    expect(await written()).toEqual(changed);
    expect(await settings.read()).toEqual(changed);
  });

  it("keeps the names of the keys left in it too (#2755)", async () => {
    const { settings, written } = await newer({ ...NEWER, keysLeft: ["assistant/copilot"] });
    await settings.setEnabled(true, 1);
    await settings.update({ monthlyLimitUsd: 20 });
    expect(await written()).toEqual({ ...NEWER, limitUsd: 20, keysLeft: ["assistant/copilot"] });
  });

  it("can't be turned on until another provider is chosen, which leaves the rest", async () => {
    const { settings, written } = await newer();
    await settings.setEnabled(true, 1);
    expect(await written()).toEqual(NEWER);

    await settings.update({ provider: { kind: "ollama" } });
    const chosen = { ...NEWER, provider: { kind: "ollama", baseUrl: "http://localhost:11434/v1" } };
    expect(await written()).toEqual(chosen);
    // What a newer version was agreed to for covers nothing here, not even this computer.
    expect(covers((await settings.read()).consentReach, { reach: "this-computer" })).toBe(false);
    await settings.setEnabled(true, 1);
    expect(await written()).toEqual({ ...chosen, consentReach: { reach: "this-computer" } });
  });

  it("covers nowhere only a newer version knows, whatever was agreed to", () => {
    expect(covers({ reach: "openrouter" }, { reach: "newer-version" })).toBe(false);
    expect(covers({ reach: "copilot" }, { reach: "newer-version" })).toBe(false);
    expect(givenFor({ reach: "copilot" })).toEqual({ reach: "newer-version" });
  });

  it.each([
    ["a provider it knows, with an address it can't have", { kind: "ollama", baseUrl: 4 }],
    ["a provider with no kind", { account: 1 }],
  ])("still starts again from a damaged file: %s", async (_name, provider) => {
    const { settings } = await newer({ ...NEWER, provider });
    expect(await settings.read()).toMatchObject({ provider: { kind: "openrouter" }, limitUsd: 5 });
  });
});
