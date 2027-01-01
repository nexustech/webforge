import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it, vi } from "vitest";
import type { AssistantModel, AssistantStatus } from "../../shared/ipc/assistant.js";
import {
  createCredentialStore,
  mcpCredentialKey,
  publishCredentialKey,
} from "../credential-store.js";
import { reversingCipher } from "../credential-store.test-helper.js";
import { fakeTime } from "../fake-time.test-helper.js";
import { loggedLines, MARKER } from "../log-capture.test-helper.js";
import { createAssistantKeys } from "./assistant-keys.js";
import { COPILOT_KEY, OPENROUTER_KEY, providersWith, SERVER_KEY } from "./assistant-providers.js";
import { type AssistantFile, emptyFile, type ListFor } from "./assistant-settings.js";

/** The providers as they are while Copilot isn't offered. */
const providerOf = providersWith(undefined);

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
async function setUp(
  provider: AssistantFile["provider"],
  options: { readonly read?: () => Promise<AssistantFile> } = {},
) {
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
    gitHub: { offered: false, clientId: undefined, signedOut: () => undefined },
    fetchFn,
    providerOf,
    settings: {
      read: options.read ?? (async () => file.current),
      preselect,
      keyKept,
    },
    changed: vi.fn<() => Promise<AssistantStatus>>(),
  });
  return { keys, credentials, set, remove, signIn, fetchFn, file, preselect, keyKept };
}

/** A server on the local network, and one on the internet. */
const LOCAL = { kind: "server", baseUrl: "http://192.168.1.20:8080/v1" } as const;
const EXAMPLE = { kind: "server", baseUrl: "https://models.example/v1" } as const;

describe("a key goes only to the provider it was typed for (#3135)", () => {
  const OTHER = { kind: "server", baseUrl: "https://other.example/v1" } as const;
  const OPENROUTER = { kind: "openrouter" } as const;

  it.each([
    ["another server", EXAMPLE, OTHER],
    ["OpenRouter's, to a server", OPENROUTER, EXAMPLE],
    ["a server's, to OpenRouter", EXAMPLE, OPENROUTER],
    ["OpenRouter's, to Copilot, which has no address either", OPENROUTER, { kind: "copilot" }],
  ] as const)("sends and keeps nothing once another is chosen: %s", async (_name, typed, now) => {
    const { keys, set, fetchFn, file } = await setUp(typed);
    file.current = { ...file.current, provider: now };
    expect(await keys.setKey("sk-secret", typed)).toEqual({ status: "provider-changed" });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it("takes an address as it's kept, with a slash at its end", async () => {
    const slashed = { kind: "server", baseUrl: "https://models.example/v1/" } as const;
    const { keys } = await setUp(slashed);
    expect(await keys.setKey("sk-secret", slashed)).toEqual({ status: "signed-in" });
  });

  it.each([
    ["took it", 200],
    ["refused it", 401],
  ])("says the provider changed during a check that %s, and keeps nothing", async (_name, code) => {
    const { keys, set, fetchFn, file } = await setUp(EXAMPLE);
    fetchFn.mockImplementation(async () => {
      file.current = { ...file.current, provider: OTHER };
      return new Response("{}", { status: code });
    });
    expect(await keys.setKey("sk-secret", EXAMPLE)).toEqual({ status: "provider-changed" });
    expect(String(fetchFn.mock.calls[0]?.[0])).toBe("https://models.example/v1/models");
    expect(fetchFn).toHaveBeenCalledOnce();
    expect(set).not.toHaveBeenCalled();
  });
});

describe("the assistant's keys (#2004)", () => {
  it("refuses a key for a server over plain http on another computer, before sending it", async () => {
    const { keys, set, fetchFn } = await setUp({
      kind: "server",
      baseUrl: "http://192.168.1.20:8080/v1",
    });
    expect(await keys.setKey("sk-secret", LOCAL)).toEqual({ status: "insecure-server" });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it("checks a server's key with one request, then keeps it", async () => {
    const { keys, credentials, fetchFn, keyKept } = await setUp({
      kind: "server",
      baseUrl: "https://models.example/v1",
    });
    expect(await keys.setKey("sk-secret", EXAMPLE)).toEqual({ status: "signed-in" });
    // No longer one Turn off left, if it was (#2755).
    expect(keyKept.mock.calls).toEqual([[SERVER_KEY]]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0]?.[0]).toBe("https://models.example/v1/models");
    expect(await credentials.get(SERVER_KEY)).toBe("sk-secret");
  });

  it("gives up on a server that never answers, and keeps no key (#3085)", async () => {
    const { keys, set, fetchFn } = await setUp({
      kind: "server",
      baseUrl: "https://models.example/v1",
    });
    fakeTime();
    try {
      fetchFn.mockImplementation(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
          }),
      );
      const saving = keys.setKey("sk-secret", EXAMPLE);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(await saving).toEqual({ status: "offline" });
      expect(set).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      vi.mocked(AbortSignal.timeout).mockRestore();
    }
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
    expect(remove.mock.calls.map(([name]) => name)).toEqual([
      OPENROUTER_KEY,
      SERVER_KEY,
      COPILOT_KEY,
    ]);
    expect(await credentials.get(OPENROUTER_KEY)).toBeNull();
  });

  it("lets a change of provider through when the store can't say whether a key is there", async () => {
    const { keys, credentials, remove } = await setUp({ kind: "openrouter" });
    vi.spyOn(credentials, "has").mockRejectedValue(new Error("locked by another program"));
    // A file that can't be read holds no key to send to the server.
    await expect(
      keys.forgetKeysOf(
        { kind: "openrouter" },
        { kind: "server", baseUrl: "https://models.example/v1" },
      ),
    ).resolves.toBeUndefined();
    expect(remove).not.toHaveBeenCalled();
  });
});

describe("turning off with a key only a newer version knows (#2865)", () => {
  const NEWER = "assistant/copilot-next";
  const PUBLISHING = publishCredentialKey("project", "destination");
  const AI_APP = mcpCredentialKey("claude");

  it("deletes it with the rest, and nothing of publishing's or the AI apps'", async () => {
    const { keys, credentials } = await setUp({ kind: "openrouter" });
    for (const name of [NEWER, PUBLISHING, AI_APP]) await credentials.set(name, "made-up");
    await keys.forgetAll();
    expect(await credentials.names("")).toEqual([PUBLISHING, AI_APP]);
  });

  it("tries the others when that one can't be deleted, and reports it", async () => {
    const { keys, credentials, remove } = await setUp({ kind: "openrouter" });
    await credentials.set(NEWER, "made-up");
    const failure = new Error("locked");
    remove.mockImplementation(async (name) => {
      if (name === NEWER) throw failure;
    });
    await expect(keys.forgetAll()).rejects.toBe(failure);
    expect(remove.mock.calls.map(([name]) => name)).toEqual([
      OPENROUTER_KEY,
      SERVER_KEY,
      COPILOT_KEY,
      NEWER,
    ]);
  });

  it("still deletes those it knows when they can't be listed, and reports it: one may be left", async () => {
    const { keys, credentials } = await setUp({ kind: "openrouter" });
    const failure = new Error("locked by another program");
    vi.spyOn(credentials, "names").mockRejectedValueOnce(failure);
    await expect(keys.forgetAll()).rejects.toBe(failure);
    expect(await credentials.names("")).toEqual([]);
  });
});

describe("a sign-in, before the browser opens (#2865)", () => {
  it.each([
    { kind: "ollama", baseUrl: "http://localhost:11434/v1" },
    { kind: "server", baseUrl: "https://models.example/v1" },
    { kind: "copilot" },
  ] as const)("is refused for a provider that has none: $kind", async (provider) => {
    const { keys, signIn } = await setUp(provider);
    expect(await keys.signIn("browser")).toEqual({ status: "failed" });
    expect(await keys.signIn("code")).toEqual({ status: "failed" });
    expect(signIn.start).not.toHaveBeenCalled();
  });

  /** Keys whose settings are read once `release` is called. */
  async function reading() {
    const { promise: gate, resolve: release } = Promise.withResolvers<void>();
    const read = vi.fn(async () => {
      await gate;
      return emptyFile(new Date(2026, 11, 15));
    });
    const set = await setUp({ kind: "openrouter" }, { read });
    const first = set.keys.signIn("browser");
    await vi.waitFor(() => expect(read).toHaveBeenCalled());
    return { ...set, first, release };
  }

  it("never opens one cancelled while the settings were read", async () => {
    const { keys, signIn, first, release } = await reading();
    await keys.cancelSignIn();
    release();
    expect(await first).toEqual({ status: "cancelled" });
    expect(signIn.start).not.toHaveBeenCalled();
  });

  it("goes on when a key an earlier turn-off left is deleted meanwhile (#2755)", async () => {
    const { keys, signIn, first, release } = await reading();
    signIn.start.mockResolvedValue({ status: "refused" });
    signIn.cancel.mockClear();
    await keys.forgetLeft([OPENROUTER_KEY]);
    expect(signIn.cancel).not.toHaveBeenCalled();
    release();
    expect(await first).toEqual({ status: "refused" });
    expect(signIn.start).toHaveBeenCalledTimes(1);
  });

  it("never opens one when the assistant was turned off meanwhile", async () => {
    const { keys, signIn, first, release } = await reading();
    await keys.forgetAll();
    release();
    expect(await first).toEqual({ status: "cancelled" });
    expect(signIn.start).not.toHaveBeenCalled();
  });

  it("fails, once, when the settings can't be read, and the next is asked as usual", async () => {
    // Nothing else hears it: Vitest fails a run in which a rejection isn't handled.
    const read = vi.fn(async () => emptyFile(new Date(2026, 11, 15)));
    read.mockRejectedValueOnce(new Error("EBUSY"));
    const { keys, signIn } = await setUp({ kind: "openrouter" }, { read });
    signIn.start.mockResolvedValue({ status: "refused" });
    await expect(keys.signIn("browser")).rejects.toThrow("EBUSY");
    expect(await keys.signIn("browser")).toEqual({ status: "refused" });
  });

  it("opens only the second of two", async () => {
    const { keys, signIn, first, release } = await reading();
    signIn.start.mockResolvedValue({ status: "refused" });
    const second = keys.signIn("code");
    release();
    expect(await first).toEqual({ status: "cancelled" });
    expect(await second).toEqual({ status: "refused" });
    expect(signIn.start.mock.calls).toEqual([["code"]]);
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
    expect(remove.mock.calls.map(([name]) => name)).toEqual([
      OPENROUTER_KEY,
      SERVER_KEY,
      COPILOT_KEY,
    ]);
    expect(await credentials.get(SERVER_KEY)).toBeNull();
  });

  it("throws the first it couldn't delete, and logs the others by their codes alone", async () => {
    const lines = loggedLines();
    const { keys, remove } = await setUp({ kind: "openrouter" });
    const first = locked(OPENROUTER_KEY);
    remove.mockImplementation(async (name) => {
      throw name === OPENROUTER_KEY ? first : locked(name);
    });

    await expect(keys.forgetAll()).rejects.toBe(first);
    const other = "Webforge could not delete one of the assistant's keys (code=Error EACCES)";
    expect(lines).toEqual([other, other]);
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
