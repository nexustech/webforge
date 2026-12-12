import { randomUUID } from "node:crypto";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";
import { type StaleReason, sessionIdSchema, siteFailure } from "../shared/ipc/project.js";
import type { IpcChannels } from "../shared/ipc-api.js";
import { fakeIpc, TEST_APP_URL } from "./fake-ipc.test-helper.js";
import { registerDomain } from "./ipc.js";
import { staleCanceled, staleFailure, withSite } from "./with-site.js";

const isTrusted = (url: string) => url === TEST_APP_URL;

/** A session with `open` the open site's opening, or, without one, no site open. */
const sessionOf = (open?: string) => ({
  staleReason: (sessionId: string): StaleReason | undefined =>
    open === undefined ? "no-site" : sessionId === open ? undefined : "stale-session",
});

/** A call about the open site, as a domain's contract has one. */
const testChannels = {
  rename: {
    channel: "test:rename",
    request: z.tuple([sessionIdSchema, z.string().max(20)]),
    response: z.discriminatedUnion("status", [
      z.strictObject({ status: z.literal("renamed"), name: z.string() }),
      siteFailure("unknown"),
    ]),
  },
} as const satisfies IpcChannels;

describe("withSite", () => {
  it.each([
    ["no-site", sessionOf()],
    ["stale-session", sessionOf(randomUUID())],
  ] as const)("answers %s through onStale, never starting the work", (reason, session) => {
    const work = vi.fn(() => "worked");
    const onStale = vi.fn((why: StaleReason) => `stale: ${why}`);

    expect(withSite(session, work, onStale)(randomUUID())).toBe(`stale: ${reason}`);
    expect(onStale).toHaveBeenCalledExactlyOnceWith(reason);
    expect(work).not.toHaveBeenCalled();
  });

  it("does the work for the open site's opening, with its arguments, and answers what it does", async () => {
    const open = randomUUID();
    const onStale = vi.fn(() => "stale");
    const work = vi.fn((sessionId: string, name: string, count: number) => ({
      sessionId,
      name,
      count,
    }));

    expect(withSite(sessionOf(open), work, onStale)(open, "Rosa", 2)).toEqual({
      sessionId: open,
      name: "Rosa",
      count: 2,
    });
    const later = withSite(sessionOf(open), async (_sessionId, name: string) => name, onStale);
    await expect(later(open, "Rosa")).resolves.toBe("Rosa");
    expect(onStale).not.toHaveBeenCalled();
  });

  it("asks each time it's called, not once when it's made", () => {
    let open: string | undefined = randomUUID();
    const first = open;
    const session = { staleReason: (sessionId: string) => sessionOf(open).staleReason(sessionId) };
    const handler = withSite(session, () => "worked", staleFailure);

    expect(handler(first)).toBe("worked");
    open = undefined;
    expect(handler(first)).toEqual({ status: "failed", reason: "no-site" });
  });

  it("answers through the contract as a domain's handler, its stale answers checked there", async () => {
    const open = randomUUID();
    const { ipc, invoke } = fakeIpc();
    registerDomain(ipc, isTrusted, testChannels, {
      rename: withSite(
        sessionOf(open),
        (_sessionId, name) => ({ status: "renamed", name }),
        staleFailure,
      ),
    });

    await expect(invoke(testChannels.rename, open, "Rosa")).resolves.toEqual({
      status: "renamed",
      name: "Rosa",
    });
    await expect(invoke(testChannels.rename, randomUUID(), "Rosa")).resolves.toEqual({
      status: "failed",
      reason: "stale-session",
    });
  });

  it("keeps each handler's arguments and answer as its contract types them: a wrong one fails to compile", () => {
    const session = sessionOf(randomUUID());
    registerDomain(fakeIpc().ipc, isTrusted, testChannels, {
      rename: withSite(
        session,
        (sessionId, name) => {
          expectTypeOf(sessionId).toEqualTypeOf<string>();
          expectTypeOf(name).toEqualTypeOf<string>();
          return { status: "renamed", name };
        },
        staleFailure,
      ),
    });
    registerDomain(fakeIpc().ipc, isTrusted, testChannels, {
      // @ts-expect-error: the call's name is a string, not a number.
      rename: withSite(
        session,
        (_sessionId, name: number) => ({ status: "renamed", name: `${name}` }),
        staleFailure,
      ),
    });
    registerDomain(fakeIpc().ipc, isTrusted, testChannels, {
      // @ts-expect-error: `renamed` carries the name, which the work left out.
      rename: withSite(session, () => ({ status: "renamed" }), staleFailure),
    });
    registerDomain(fakeIpc().ipc, isTrusted, testChannels, {
      // @ts-expect-error: the call has no `canceled` answer for a stale site.
      rename: withSite(session, (_sessionId, name) => ({ status: "renamed", name }), staleCanceled),
    });
  });
});

describe("the usual answers to a stale call", () => {
  it("fail with the reason, or cancel a copy of a site that another has replaced", () => {
    expect(staleFailure("no-site")).toEqual({ status: "failed", reason: "no-site" });
    expect(staleFailure("stale-session")).toEqual({ status: "failed", reason: "stale-session" });
    expect(staleCanceled("stale-session")).toEqual({ status: "canceled" });
    expect(staleCanceled("no-site")).toEqual({ status: "failed", reason: "no-site" });
  });
});
