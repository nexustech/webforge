import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { IpcEntry } from "./ipc-api.js";
import {
  allChannels,
  allEvents,
  ipcDomains as domains,
  internalChannels,
  ipcEvents,
  windowChannels,
} from "./ipc-contract.js";

describe("the contract", () => {
  it("gives every channel once in allChannels, each prefixed by its domain", () => {
    for (const [domain, channels] of [
      ...Object.entries(domains),
      ...Object.entries(windowChannels),
      ...Object.entries(internalChannels),
    ]) {
      for (const { channel } of Object.values(channels)) {
        expect(channel.startsWith(`${domain}:`), channel).toBe(true);
      }
    }
    const channels = allChannels.map((entry) => entry.channel);
    expect(new Set(channels).size).toBe(channels.length);
  });

  it("gives every event a channel of its own, each prefixed by its domain (#2314)", () => {
    for (const [domain, events] of Object.entries(ipcEvents)) {
      for (const { channel } of Object.values(events)) {
        expect(channel.startsWith(`${domain}:`), channel).toBe(true);
      }
    }
    const channels = allEvents.map(({ channel }) => channel);
    expect(new Set(channels).size).toBe(channels.length);
  });
});

/**
 * The trailing request elements of `entry` that take `undefined` without being optional (#1987):
 * the preload leaves a trailing `undefined` argument out of a request, which such an element could
 * refuse where it took `[…, undefined]`.
 */
const undefinedButNotOptional = (entry: IpcEntry): number[] => {
  const items = entry.request.def.items;
  const found: number[] = [];
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item === undefined || !z.safeParse(item, undefined).success) break;
    // Zod's own rule for a tuple's trailing elements: absent is allowed where `optin` is set
    // (`.optional()`, `.default()`).
    if (item._zod.optin === undefined) found.push(index);
  }
  return found;
};

describe("the requests the preload sends (#1987)", () => {
  it("finds a trailing element that takes undefined without being optional", () => {
    const entry = {
      channel: "test:x",
      request: z.tuple([z.string(), z.undefined()]),
      response: z.null(),
    };
    expect(undefinedButNotOptional(entry)).toEqual([1]);
    const optional = { ...entry, request: z.tuple([z.string(), z.string().optional()]) };
    expect(undefinedButNotOptional(optional)).toEqual([]);
    const defaulted = { ...entry, request: z.tuple([z.string(), z.string().default("x")]) };
    expect(undefinedButNotOptional(defaulted)).toEqual([]);
  });

  it("makes every trailing element that takes undefined optional, so leaving it out is the same", () => {
    expect(allChannels.filter((entry) => undefinedButNotOptional(entry).length > 0)).toEqual([]);
  });
});
