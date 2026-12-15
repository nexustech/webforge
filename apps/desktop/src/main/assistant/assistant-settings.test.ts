import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it, vi } from "vitest";
import type { AssistantStatus } from "../../shared/ipc/assistant.js";
import { covers, createAssistantSettings } from "./assistant-settings.js";

const tempDir = tempDirFactory("webforge-assistant-settings-");

/** Settings in a fresh folder at `clock`'s time, with the keys' side recorded. */
function setUp(clock: { now: Date }) {
  const keys = {
    listed: () => [],
    forget: vi.fn(async (_name: string) => undefined),
    forgetAll: vi.fn(async () => undefined),
  };
  const emit = vi.fn();
  const settings = createAssistantSettings({
    dir: tempDir(),
    now: () => clock.now,
    keys,
    projectOf: () => undefined,
    emit,
    changed: vi.fn<() => Promise<AssistantStatus>>(),
  });
  return { settings, keys, emit };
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

  it("asks the keys to forget a server's key when its address changes, and every key when off", async () => {
    const { settings, keys } = setUp({ now: new Date(2026, 11, 15) });
    await settings.update({ provider: { kind: "server", baseUrl: "https://models.example/v1" } });
    await settings.update({ provider: { kind: "server", baseUrl: "https://models.example/v1" } });
    expect(keys.forget).not.toHaveBeenCalled();
    await settings.update({ provider: { kind: "server", baseUrl: "https://other.example/v1" } });
    expect(keys.forget).toHaveBeenCalledTimes(1);

    await settings.setEnabled(false, 1);
    expect(keys.forgetAll).toHaveBeenCalledTimes(1);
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
