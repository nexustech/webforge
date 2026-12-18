import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it, vi } from "vitest";
import type { AssistantStatus } from "../../shared/ipc/assistant.js";
import { createCredentialStore } from "../credential-store.js";
import { reversingCipher } from "../credential-store.test-helper.js";
import { createAssistantKeys } from "./assistant-keys.js";
import { OPENROUTER_KEY, SERVER_KEY } from "./assistant-providers.js";
import { type AssistantFile, emptyFile } from "./assistant-settings.js";

const tempDir = tempDirFactory("webforge-assistant-keys-");

/** Keys over `provider`, with OpenRouter's key kept, and the store and the network recorded. */
async function setUp(provider: AssistantFile["provider"]) {
  const credentials = createCredentialStore(join(tempDir(), "credentials.json"), reversingCipher());
  await credentials.set(OPENROUTER_KEY, "sk-or");
  const set = vi.spyOn(credentials, "set");
  const remove = vi.spyOn(credentials, "delete");
  const signIn = { start: vi.fn(), finishWithCode: vi.fn(), cancel: vi.fn() };
  const fetchFn = vi.fn<typeof fetch>(async () => new Response("{}"));
  const keys = createAssistantKeys({
    credentials,
    signIn,
    fetchFn,
    settings: {
      read: async () => ({ ...emptyFile(new Date(2026, 11, 15)), provider }),
      preselect: async () => undefined,
    },
    changed: vi.fn<() => Promise<AssistantStatus>>(),
  });
  return { keys, credentials, set, remove, signIn, fetchFn };
}

describe("the assistant's keys (#2004)", () => {
  it("refuses a key for a server over plain http on another computer, before sending it", async () => {
    const { keys, set, fetchFn } = await setUp({
      kind: "server",
      baseUrl: "http://192.168.1.20:8080/v1",
    });
    expect(await keys.setKey("sk-secret")).toEqual({ status: "insecure-server" });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it("checks a server's key with one request, then keeps it", async () => {
    const { keys, credentials, fetchFn } = await setUp({
      kind: "server",
      baseUrl: "https://models.example/v1",
    });
    expect(await keys.setKey("sk-secret")).toEqual({ status: "signed-in" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0]?.[0]).toBe("https://models.example/v1/models");
    expect(await credentials.get(SERVER_KEY)).toBe("sk-secret");
  });

  it("forgets a server's key on leaving that server, and nothing on leaving another", async () => {
    const { keys, credentials } = await setUp({ kind: "openrouter" });
    await credentials.set(SERVER_KEY, "sk-server");
    await keys.leaving({ kind: "openrouter" });
    await keys.leaving({ kind: "ollama", baseUrl: "http://localhost:11434/v1" });
    expect(await credentials.get(SERVER_KEY)).toBe("sk-server");

    await keys.leaving({ kind: "server", baseUrl: "https://models.example/v1" });
    expect(await credentials.get(SERVER_KEY)).toBeNull();
    expect(await credentials.get(OPENROUTER_KEY)).toBe("sk-or");
  });

  it("ends any sign-in and deletes every kind's key when the assistant is turned off", async () => {
    const { keys, credentials, remove, signIn } = await setUp({ kind: "openrouter" });
    await keys.forgetAll();
    expect(signIn.cancel).toHaveBeenCalledTimes(1);
    expect(remove.mock.calls.map(([name]) => name)).toEqual([OPENROUTER_KEY, SERVER_KEY]);
    expect(await credentials.get(OPENROUTER_KEY)).toBeNull();
  });
});
