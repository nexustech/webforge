import { describe, expect, it, vi } from "vitest";
import { trustChannels } from "../shared/ipc/trust.js";
import type { CodeToTrust, CodeTrust } from "./code-trust.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { IPC_FAILED } from "./ipc.js";
import { codeTrustFeature } from "./trust-ipc.js";

const SITE = "8f7c2a9e-1b3d-4e5f-9a7b-2c4d6e8f0a1b";
const SESSION = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";

const site = (text: string): CodeToTrust => ({ text, kind: "site" });
const component = (text: string): CodeToTrust => ({ text, kind: "component" });

/** The trust handlers, over a record that trusts `go()`, for a site open as `SESSION` (#1981). */
function handlers({ open = true } = {}) {
  const fake = fakeIpc();
  const trust = {
    trusted: vi.fn(
      async (_projectId: string) => (text: string, kind: string) =>
        text === "go()" && kind === "site",
    ),
    trust: vi.fn(async (_projectId: string, _pieces: readonly CodeToTrust[]) => {}),
    idle: async () => {},
  } satisfies Pick<CodeTrust, "trusted" | "trust" | "idle">;
  codeTrustFeature({
    trust,
    session: {
      staleReason: (sessionId) =>
        !open ? "no-site" : sessionId === SESSION ? undefined : "stale-session",
      projectId: () => (open ? SITE : undefined),
    },
  }).register?.(fake.ipc, trustedSender);
  return { invoke: fake.invoke, invokeFrom: fake.invokeFrom, trust };
}

describe("codeTrustFeature (#649)", () => {
  it("says which of the open site's code isn't trusted, by position", async () => {
    const { invoke, trust } = handlers();

    expect(
      await invoke(trustChannels.untrusted, SESSION, [
        site("skim()"),
        site("go()"),
        component("go()"),
      ]),
    ).toEqual({
      status: "checked",
      untrusted: [0, 2],
    });
    expect(trust.trusted).toHaveBeenCalledWith(SITE);
  });

  it("trusts code for the open site", async () => {
    const { invoke, trust } = handlers();

    expect(await invoke(trustChannels.trust, SESSION, [component("mine()")])).toEqual({
      status: "trusted",
    });
    expect(trust.trust).toHaveBeenCalledWith(SITE, [component("mine()")]);
  });

  it("answers for no other site: a stale session, or none open", async () => {
    const stale = handlers();
    expect(
      await stale.invoke(trustChannels.trust, "9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a", [site("x")]),
    ).toEqual({ status: "failed", reason: "stale-session" });
    expect(stale.trust.trust).not.toHaveBeenCalled();

    const none = handlers({ open: false });
    expect(await none.invoke(trustChannels.untrusted, SESSION, [site("x")])).toEqual({
      status: "failed",
      reason: "no-site",
    });
  });

  it("refuses a renderer it does not trust", async () => {
    await expect(
      handlers().invokeFrom("https://elsewhere.example/", trustChannels.untrusted, SESSION, []),
    ).rejects.toThrow(IPC_FAILED);
  });
});

describe("codeTrustFeature (A12)", () => {
  it("handles the trust calls, and finishes the record's last write before Webforge exits", async () => {
    const fake = fakeIpc();
    const trust = { trusted: vi.fn(), trust: vi.fn(), idle: vi.fn(async () => {}) };
    const feature = codeTrustFeature({
      trust,
      session: { staleReason: () => undefined, projectId: () => SITE },
    });

    feature.register?.(fake.ipc, trustedSender);
    await feature.quit?.();

    expect(fake.channels()).toEqual(["trust:untrusted-code", "trust:trust-code"]);
    expect(trust.idle).toHaveBeenCalledOnce();
  });
});
