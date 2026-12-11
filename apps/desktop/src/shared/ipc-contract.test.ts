import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { IpcEntry } from "./ipc-api.js";
import {
  allChannels,
  ipcDomains as domains,
  internalChannels,
  ipcContract,
  windowChannels,
} from "./ipc-contract.js";

/** The domains keyed by method name (#1987): they're left out of the flat `ipcContract`. */
const KEYED_BY_METHOD: readonly (keyof typeof domains)[] = [
  "themes",
  "trust",
  "canvas",
  "clipboard",
  "fonts",
  "posts",
  "prefs",
  "templates",
  "updates",
  "help",
  "mcp",
  "media",
  "netlify",
  "preview",
  "publish",
  "site",
  "versions",
  "assistant",
  "app",
];

describe("ipcContract", () => {
  it("has every entry of the domains still keyed by name, none overwritten by another domain", () => {
    const entries = Object.entries(domains)
      .filter(([domain]) => !KEYED_BY_METHOD.some((keyed) => keyed === domain))
      .flatMap(([, channels]) => Object.keys(channels));

    expect(new Set(entries).size).toBe(entries.length);
    expect(Object.keys(ipcContract).sort()).toEqual([...entries].sort());
  });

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
