import { describe, expect, it, vi } from "vitest";
import type { RecentSite } from "../../shared/ipc-contract.js";
import { createRecentList } from "./recent-list.js";

/** A recent site named `name`, its id from its first letter. */
const site = (name: string): RecentSite => ({
  id: name.charAt(0).toLowerCase().repeat(32),
  name,
  fileName: `${name}.wforge`,
  folder: "Sites",
  lastOpened: "2026-12-17T09:00:00.000Z",
  lastEdited: "2026-12-17T09:30:00.000Z",
  thumbnail: null,
  missing: false,
  pinned: false,
  open: false,
});

describe("the window's recent sites (3.18, #2008)", () => {
  it("keeps the latest read's answer: one a later read overtook sets nothing (#2499)", async () => {
    const first = Promise.withResolvers<RecentSite[]>();
    const second = Promise.withResolvers<RecentSite[]>();
    const listRecent = vi
      .fn<() => Promise<RecentSite[]>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const recent = createRecentList({ listRecent }, "The list couldn't be read.");

    const reading = [recent.relist(), recent.relist()];
    second.resolve([site("Bakery"), site("Florist")]);
    first.resolve([site("Bakery")]);
    await Promise.all(reading);

    expect(recent.sites.getState()?.map(({ name }) => name)).toEqual(["Bakery", "Florist"]);
  });

  it("keeps the latest read's list when an older read fails after it (#2499)", async () => {
    const first = Promise.withResolvers<RecentSite[]>();
    const listRecent = vi
      .fn<() => Promise<RecentSite[]>>()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce([site("Bakery")]);
    const recent = createRecentList({ listRecent }, "The list couldn't be read.");

    const reading = recent.relist();
    await recent.relist();
    const shown = recent.sites.getState();
    first.reject(new Error("unreadable"));
    await reading;

    // Not even a new list: the failed read is over, and nothing follows it.
    expect(recent.sites.getState()).toBe(shown);
  });

  it("keeps what it showed when a read fails, as a new list (#1971)", async () => {
    const listRecent = vi
      .fn<() => Promise<RecentSite[]>>()
      .mockResolvedValueOnce([site("Bakery")])
      .mockRejectedValueOnce(new Error("unreadable"));
    const recent = createRecentList({ listRecent }, "The list couldn't be read.");
    await recent.relist();
    const shown = recent.sites.getState();

    await recent.relist();

    expect(recent.sites.getState()).toEqual(shown);
    expect(recent.sites.getState()).not.toBe(shown);
  });
});
