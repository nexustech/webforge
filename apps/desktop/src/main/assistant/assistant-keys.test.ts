import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it, vi } from "vitest";
import type { AssistantModel, AssistantStatus } from "../../shared/ipc/assistant.js";
import { createCredentialStore } from "../credential-store.js";
import { reversingCipher } from "../credential-store.test-helper.js";
import { loggedLines, MARKER } from "../log-capture.test-helper.js";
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
  const keyKept = vi.fn(async (_name: string) => undefined);
  const signIn = { start: vi.fn(), finishWithCode: vi.fn(), cancel: vi.fn() };
  const fetchFn = vi.fn<typeof fetch>(async () => new Response("{}"));
  const keys = createAssistantKeys({
    credentials,
    signIn,
    fetchFn,
    settings: {
      read: async () => file.current,
      preselect,
      keyKept,
    },
    changed: vi.fn<() => Promise<AssistantStatus>>(),
  });
  return { keys, credentials, set, remove, signIn, fetchFn, file, preselect, keyKept };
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
    const { keys, credentials, fetchFn, keyKept } = await setUp({
      kind: "server",
      baseUrl: "https://models.example/v1",
    });
    expect(await keys.setKey("sk-secret")).toEqual({ status: "signed-in" });
    // No longer one Turn off left, if it was (#2755).
    expect(keyKept.mock.calls).toEqual([[SERVER_KEY]]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0]?.[0]).toBe("https://models.example/v1/models");
    expect(await credentials.get(SERVER_KEY)).toBe("sk-secret");
  });

  it("forgets a server's key on leaving that server or going to one, and nothing otherwise", async () => {
    const { keys, credentials } = await setUp({ kind: "openrouter" });
    const ollama = { kind: "ollama", baseUrl: "http://localhost:11434/v1" } as const;
    const server = { kind: "server", baseUrl: "https://models.example/v1" } as const;
    await credentials.set(SERVER_KEY, "sk-server");
    await keys.forgetKeysOf({ kind: "openrouter" }, ollama);
    await keys.forgetKeysOf(ollama, { kind: "openrouter" });
    expect(await credentials.get(SERVER_KEY)).toBe("sk-server");

    await keys.forgetKeysOf(server, { kind: "openrouter" });
    expect(await credentials.get(SERVER_KEY)).toBeNull();
    expect(await credentials.get(OPENROUTER_KEY)).toBe("sk-or");

    // A key left where a server's would be, as after a damaged settings file read as OpenRouter,
    // never goes to the server chosen next (#2702).
    await credentials.set(SERVER_KEY, "sk-left");
    await keys.forgetKeysOf({ kind: "openrouter" }, server);
    expect(await credentials.get(SERVER_KEY)).toBeNull();
  });

  it("forgets a server's key it can't read now, as in a locked keychain, all the same (#2702)", async () => {
    const { keys, credentials } = await setUp({ kind: "openrouter" });
    const server = { kind: "server", baseUrl: "https://models.example/v1" } as const;
    const other = { kind: "server", baseUrl: "https://other.example/v1" } as const;
    const locked = vi.spyOn(credentials, "get").mockResolvedValue(null);

    await credentials.set(SERVER_KEY, "sk-for-server");
    await keys.forgetKeysOf(server, other);
    expect(await credentials.has(SERVER_KEY)).toBe(false);

    await credentials.set(SERVER_KEY, "sk-left");
    await keys.forgetKeysOf({ kind: "openrouter" }, server);
    expect(await credentials.has(SERVER_KEY)).toBe(false);
    locked.mockRestore();
  });

  it("ends any sign-in and deletes every kind's key when the assistant is turned off", async () => {
    const { keys, credentials, remove, signIn } = await setUp({ kind: "openrouter" });
    await keys.forgetAll();
    expect(signIn.cancel).toHaveBeenCalledTimes(1);
    expect(remove.mock.calls.map(([name]) => name)).toEqual([OPENROUTER_KEY, SERVER_KEY]);
    expect(await credentials.get(OPENROUTER_KEY)).toBeNull();
  });
});

describe("a key that comes after the assistant was turned off (#2702)", () => {
  it("keeps no OpenRouter key from a sign-in that finished after turning off", async () => {
    const { keys, credentials, signIn } = await setUp({ kind: "openrouter" });
    const signedIn = Promise.withResolvers<{ status: "signed-in"; key: string }>();
    signIn.start.mockReturnValueOnce(signedIn.promise);
    const signing = keys.signIn("browser");
    await vi.waitFor(() => expect(signIn.start).toHaveBeenCalled());

    await keys.turn(() => keys.forgetAll());
    // The browser's answer was already on its way: cancelling the sign-in didn't stop it.
    signedIn.resolve({ status: "signed-in", key: "sk-or-late" });
    expect(await signing).toEqual({ status: "failed" });
    expect(await credentials.get(OPENROUTER_KEY)).toBeNull();
  });
});

describe("a key the store can't delete (#2533)", () => {
  /** A store failure whose message names a key and a secret, as no log may. */
  const locked = (name: string) =>
    Object.assign(new Error(`could not delete ${name}: ${MARKER}`), { code: "EACCES" });

  it("still deletes every other key on turning off, and reports the one it couldn't", async () => {
    const { keys, credentials, remove, signIn } = await setUp({ kind: "openrouter" });
    await credentials.set(SERVER_KEY, "sk-server");
    const failure = locked(OPENROUTER_KEY);
    // OpenRouter's is deleted first; the server's goes through to the store.
    remove.mockRejectedValueOnce(failure);

    await expect(keys.forgetAll()).rejects.toBe(failure);
    expect(keys.undeleted()).toEqual([OPENROUTER_KEY]);
    expect(signIn.cancel).toHaveBeenCalledTimes(1);
    expect(remove.mock.calls.map(([name]) => name)).toEqual([OPENROUTER_KEY, SERVER_KEY]);
    expect(await credentials.get(SERVER_KEY)).toBeNull();
  });

  it("throws the first it couldn't delete, and logs the second by its code alone", async () => {
    const lines = loggedLines();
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
});

describe("whether a key Turn off left is still kept (#2755)", () => {
  const LEFT = [OPENROUTER_KEY, SERVER_KEY];

  it("goes by what's in the store, whatever provider is chosen", async () => {
    const { keys, credentials } = await setUp({ kind: "openrouter" });
    expect(await keys.anyKept(LEFT, undefined)).toBe(true);
    expect(await keys.anyKept([SERVER_KEY], OPENROUTER_KEY)).toBe(false);
    await credentials.delete(OPENROUTER_KEY);
    expect(await keys.anyKept(LEFT, OPENROUTER_KEY)).toBe(false);
  });

  it("counts only the chosen provider's own key while the store can't be read", async () => {
    const { keys, credentials } = await setUp({ kind: "openrouter" });
    vi.spyOn(credentials, "has").mockRejectedValue(new Error("busy"));
    expect(await keys.anyKept(LEFT, OPENROUTER_KEY)).toBe(true);
    expect(await keys.anyKept([OPENROUTER_KEY], SERVER_KEY)).toBe(false);
    expect(await keys.anyKept(LEFT, undefined)).toBe(false);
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
    keys.leaving();
    expect(keys.listed()).toEqual([]);
  });
});
