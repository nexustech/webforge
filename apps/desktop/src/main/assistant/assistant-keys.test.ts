import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AssistantModel, AssistantStatus } from "../../shared/ipc/assistant.js";
import { createCredentialStore } from "../credential-store.js";
import { reversingCipher } from "../credential-store.test-helper.js";
import { setLogSink } from "../log.js";
import { createAssistantKeys } from "./assistant-keys.js";
import { OPENROUTER_KEY, SERVER_KEY } from "./assistant-providers.js";
import { type AssistantFile, emptyFile, type ListFor } from "./assistant-settings.js";

// No model is marked tested until 6.9b's trials, so nothing would be preselected: here the first
// listed is, so that a preselection from a late list would show.
vi.mock("./models.js", async (original) => ({
  ...(await original<typeof import("./models.js")>()),
  preselected: (models: readonly AssistantModel[]) => models[0] ?? null,
}));

const tempDir = tempDirFactory("webforge-assistant-keys-");

/**
 * Keys over `provider`, with OpenRouter's key kept, and the store, the network and the settings'
 * preselection recorded. `file` is the settings as read: a test changes it as a person would.
 */
async function setUp(provider: AssistantFile["provider"]) {
  const file: { current: AssistantFile } = {
    current: { ...emptyFile(new Date(2026, 11, 15)), provider },
  };
  const preselect = vi.fn(async (_model: AssistantModel, _asked: ListFor) => true);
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
      read: async () => file.current,
      preselect,
    },
    changed: vi.fn<() => Promise<AssistantStatus>>(),
  });
  return { keys, credentials, set, remove, signIn, fetchFn, file, preselect };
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

describe("a key the store can't delete (#2533)", () => {
  /** A store failure whose message names a key and its value, as no log may. */
  const locked = (name: string) =>
    Object.assign(new Error(`could not delete ${name}: sk-or sk-server`), { code: "EACCES" });

  afterEach(() => {
    setLogSink();
  });

  it("still deletes every other key on turning off, and reports the one it couldn't", async () => {
    const { keys, credentials, remove, signIn } = await setUp({ kind: "openrouter" });
    await credentials.set(SERVER_KEY, "sk-server");
    const failure = locked(OPENROUTER_KEY);
    // OpenRouter's is deleted first; the server's goes through to the store.
    remove.mockRejectedValueOnce(failure);

    await expect(keys.forgetAll()).rejects.toBe(failure);
    expect(signIn.cancel).toHaveBeenCalledTimes(1);
    expect(remove.mock.calls.map(([name]) => name)).toEqual([OPENROUTER_KEY, SERVER_KEY]);
    expect(await credentials.get(SERVER_KEY)).toBeNull();
  });

  it("throws the first it couldn't delete, and logs the second by its code alone", async () => {
    const lines: string[] = [];
    setLogSink((_level, line) => lines.push(line));
    const { keys, remove } = await setUp({ kind: "openrouter" });
    const first = locked(OPENROUTER_KEY);
    remove.mockImplementation(async (name) => {
      throw name === OPENROUTER_KEY ? first : locked(name);
    });

    await expect(keys.forgetAll()).rejects.toBe(first);
    expect(lines).toEqual([
      "Webforge could not delete one of the assistant's keys (code=Error EACCES)",
    ]);
  });

  it("lets the list go on leaving a server whose key it can't delete (#2532)", async () => {
    const server = { kind: "server", baseUrl: "https://models.example/v1" } as const;
    const { keys, remove, fetchFn } = await setUp(server);
    fetchFn.mockImplementation(async () => Response.json({ data: [{ id: "qwen" }] }));
    expect(await keys.models()).toMatchObject({ status: "ok" });
    expect(keys.listed()).not.toEqual([]);
    const failure = locked(SERVER_KEY);
    remove.mockRejectedValue(failure);

    await expect(keys.leaving(server)).rejects.toBe(failure);
    expect(keys.listed()).toEqual([]);
  });
});

describe("a model list that comes late (#2532)", () => {
  const LM_STUDIO = { kind: "lmstudio", baseUrl: "http://localhost:1234/v1" } as const;
  const QWEN = { id: "qwen", name: "qwen", maker: null, tested: false, zdr: false };

  /** Keys over LM Studio whose next list is held until `release`. */
  async function held() {
    const set = await setUp(LM_STUDIO);
    const { promise: gate, resolve: release } = Promise.withResolvers<void>();
    set.fetchFn.mockImplementation(async () => {
      await gate;
      return Response.json({ data: [{ id: "qwen" }] });
    });
    const answer = set.keys.models();
    await vi.waitFor(() => expect(set.fetchFn).toHaveBeenCalledTimes(1));
    return { ...set, answer, release };
  }

  it("keeps nothing and preselects nothing from a list asked before the provider changed", async () => {
    const { keys, file, preselect, answer, release } = await held();
    // LM Studio on another port: another server, with its own models.
    file.current = {
      ...file.current,
      provider: { ...LM_STUDIO, baseUrl: "http://localhost:1235/v1" },
    };
    release();
    // The caller has its answer, and drops it by its own key.
    expect(await answer).toMatchObject({ status: "ok", models: [QWEN] });
    expect(keys.listed()).toEqual([]);
    expect(preselect).not.toHaveBeenCalled();
  });

  it("keeps nothing from a list asked before what it may offer changed", async () => {
    const { keys, file, preselect, answer, release } = await held();
    file.current = { ...file.current, allowRetainingModels: true };
    release();
    await answer;
    expect(keys.listed()).toEqual([]);
    expect(preselect).not.toHaveBeenCalled();
  });

  it("keeps a list for the provider still chosen, and preselects for that provider", async () => {
    const { keys, preselect, answer, release } = await held();
    release();
    await answer;
    expect(keys.listed()).toMatchObject([QWEN]);
    expect(preselect).toHaveBeenCalledWith(expect.objectContaining(QWEN), {
      provider: LM_STUDIO,
      allowRetainingModels: false,
    });
  });

  it("lets the list go on leaving the provider", async () => {
    const { keys, answer, release } = await held();
    release();
    await answer;
    await keys.leaving(LM_STUDIO);
    expect(keys.listed()).toEqual([]);
  });
});
