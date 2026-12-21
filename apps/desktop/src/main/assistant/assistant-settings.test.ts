import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it, vi } from "vitest";
import type { AssistantStatus } from "../../shared/ipc/assistant.js";
import { loggedLines } from "../log-capture.test-helper.js";
import { covers, createAssistantSettings } from "./assistant-settings.js";

const tempDir = tempDirFactory("webforge-assistant-settings-");

/** Settings in a fresh folder at `clock`'s time, with the keys' side recorded. */
function setUp(clock: { now: Date }) {
  const keys = {
    listed: () => [],
    forgetKeyOf: vi.fn(async (_from: unknown) => undefined),
    leaving: vi.fn(),
    forgetAll: vi.fn(async () => undefined),
  };
  const emit = vi.fn();
  // What the status is doesn't matter here: that the window was told does.
  const changed = vi.fn(async () => ({}) as AssistantStatus);
  const settings = createAssistantSettings({
    dir: tempDir(),
    now: () => clock.now,
    keys,
    projectOf: () => undefined,
    emit,
    changed,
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
    expect(keys.forgetKeyOf.mock.calls).toEqual([[{ kind: "openrouter" }], [first]]);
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
    keys.forgetKeyOf.mockRejectedValueOnce(failure);
    const lmStudio = { kind: "lmstudio", baseUrl: "http://localhost:1234/v1" } as const;

    await expect(settings.update({ provider: lmStudio, monthlyLimitUsd: 9 })).rejects.toBe(failure);
    expect(keys.forgetKeyOf.mock.calls).toEqual([[{ kind: "openrouter" }]]);
    expect(await settings.read()).toMatchObject({ provider: { kind: "openrouter" }, limitUsd: 5 });
    expect(keys.leaving).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
  });

  it("changes the provider only from the one whose key went first", async () => {
    const { settings, keys } = setUp({ now: new Date(2026, 11, 15) });
    const lmStudio = { kind: "lmstudio", baseUrl: "http://localhost:1234/v1" } as const;
    const server = { kind: "server", baseUrl: "https://models.example/v1" } as const;
    // While OpenRouter's key goes, another change moves to a server: that change stands.
    keys.forgetKeyOf.mockImplementationOnce(async () => {
      await settings.update({ provider: server });
    });

    await settings.update({ provider: lmStudio });
    expect((await settings.read()).provider).toEqual(server);
    expect(keys.leaving).toHaveBeenCalledTimes(1);
  });
});
