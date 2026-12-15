import { describe, expect, it, vi } from "vitest";
import type { AssistantStatus } from "../../shared/ipc/assistant.js";
import type { CredentialStore } from "../credential-store.js";
import { createAssistantKeys } from "./assistant-keys.js";
import { OPENROUTER_KEY, SERVER_KEY } from "./assistant-providers.js";
import type { AssistantFile } from "./assistant-settings.js";

/** The settings' file, with `provider`. */
const fileWith = (provider: AssistantFile["provider"]): AssistantFile => ({
  version: 1,
  consentVersion: null,
  consentReach: null,
  provider,
  model: null,
  limitUsd: 5,
  allowRetainingModels: false,
  reviewBeforeApplying: false,
  month: { key: "2026-12", spentUsd: 0, warned: false },
  sites: {},
});

/** Keys over `provider`, with the store, the sign-in and the network recorded. */
function setUp(provider: AssistantFile["provider"]) {
  const kept = new Map<string, string>([[OPENROUTER_KEY, "sk-or"]]);
  const credentials = {
    get: vi.fn(async (name: string) => kept.get(name) ?? null),
    set: vi.fn(async (name: string, value: string) => void kept.set(name, value)),
    delete: vi.fn(async (name: string) => void kept.delete(name)),
  } satisfies Pick<CredentialStore, "get" | "set" | "delete">;
  const signIn = { start: vi.fn(), finishWithCode: vi.fn(), cancel: vi.fn() };
  const fetchFn = vi.fn<typeof fetch>(async () => new Response("{}"));
  const keys = createAssistantKeys({
    credentials: credentials as unknown as CredentialStore,
    signIn,
    fetchFn,
    settings: { read: async () => fileWith(provider), write: async () => undefined },
    changed: vi.fn<() => Promise<AssistantStatus>>(),
  });
  return { keys, kept, credentials, signIn, fetchFn };
}

describe("the assistant's keys (#2004)", () => {
  it("refuses a key for a server over plain http on another computer, before sending it", async () => {
    const { keys, credentials, fetchFn } = setUp({
      kind: "server",
      baseUrl: "http://192.168.1.20:8080/v1",
    });
    expect(await keys.setKey("sk-secret")).toEqual({ status: "insecure-server" });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(credentials.set).not.toHaveBeenCalled();
  });

  it("checks a server's key with one request, then keeps it", async () => {
    const { keys, kept, fetchFn } = setUp({ kind: "server", baseUrl: "https://models.example/v1" });
    expect(await keys.setKey("sk-secret")).toEqual({ status: "signed-in" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0]?.[0]).toBe("https://models.example/v1/models");
    expect(kept.get(SERVER_KEY)).toBe("sk-secret");
  });

  it("ends any sign-in and deletes every kind's key when the assistant is turned off", async () => {
    const { keys, kept, credentials, signIn } = setUp({ kind: "openrouter" });
    await keys.forgetAll();
    expect(signIn.cancel).toHaveBeenCalledTimes(1);
    expect(credentials.delete.mock.calls.map(([name]) => name)).toEqual([
      OPENROUTER_KEY,
      SERVER_KEY,
    ]);
    expect(kept.size).toBe(0);
  });
});
