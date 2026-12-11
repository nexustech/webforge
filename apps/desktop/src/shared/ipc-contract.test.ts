import { describe, expect, it } from "vitest";
import { allChannels, ipcDomains as domains, ipcContract, windowChannels } from "./ipc-contract.js";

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
    ]) {
      for (const { channel } of Object.values(channels)) {
        expect(channel.startsWith(`${domain}:`), channel).toBe(true);
      }
    }
    const channels = allChannels.map((entry) => entry.channel);
    expect(new Set(channels).size).toBe(channels.length);
  });
});
