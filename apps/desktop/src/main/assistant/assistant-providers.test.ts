import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  COPILOT_KEY,
  OPENROUTER_BASE_URL,
  OPENROUTER_KEY,
  providersWith,
  SERVER_KEY,
  settingsOf,
} from "./assistant-providers.js";

/** The providers as they are while Copilot isn't offered. */
const providerOf = providersWith(undefined);

/** A credential store holding `keys`. */
const store = (keys: Record<string, string> = {}) => ({
  get: async (key: string) => keys[key] ?? null,
});

/** A server's model list, as `/models` answers. */
const listing = () =>
  vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ data: [{ id: "a-model" }] })));

describe("the assistant's providers, by kind (#2004, ADR 0026 §2)", () => {
  it("gives each kind its key, its reach and its status", () => {
    const openRouter = providerOf({ kind: "openrouter" });
    expect(openRouter.key).toEqual({
      name: OPENROUTER_KEY,
      checkUrl: `${OPENROUTER_BASE_URL}/key`,
      forAddress: false,
      // Nothing goes to OpenRouter before signing in: a server may take no key.
      required: true,
    });
    expect(openRouter.reach).toEqual({ reach: "openrouter" });
    expect(openRouter.status(true)).toEqual({ kind: "openrouter", signedIn: true });
    expect(openRouter.listsZdr).toBe(true);

    for (const kind of ["ollama", "lmstudio"] as const) {
      const local = providerOf({ kind, baseUrl: "http://localhost:1234/v1" });
      expect(local.key).toBeNull();
      expect(local.reach).toEqual({ reach: "this-computer" });
      expect(local.status(false)).toEqual({
        kind,
        baseUrl: "http://localhost:1234/v1",
        onLocalNetwork: true,
      });
      expect(local.listsZdr).toBe(false);
    }

    const server = providerOf({ kind: "server", baseUrl: "https://ai.example.com/v1" });
    expect(server.key).toEqual({
      name: SERVER_KEY,
      checkUrl: "https://ai.example.com/v1/models",
      forAddress: true,
      required: false,
    });
    expect(server.keySafe).toBe(true);
    expect(server.reach).toEqual({ reach: "server", host: "ai.example.com" });
    expect(server.status(true)).toEqual({
      kind: "server",
      baseUrl: "https://ai.example.com/v1",
      hasKey: true,
      onLocalNetwork: false,
    });
    expect(server.listsZdr).toBe(false);
    // Plain http to another computer: no key goes there (#976).
    expect(providerOf({ kind: "server", baseUrl: "http://10.0.0.5:8080/v1" }).keySafe).toBe(false);
  });

  it("says whether the server is on this computer or the local network, by its address (#2652)", () => {
    const at = (settings: Parameters<typeof providerOf>[0]) => providerOf(settings).status(false);
    const local = { onLocalNetwork: true };
    expect(at({ kind: "lmstudio", baseUrl: "http://192.168.1.101:1234/v1" })).toMatchObject(local);
    expect(at({ kind: "server", baseUrl: "http://macbook.local:1234/v1" })).toMatchObject(local);
    expect(at({ kind: "ollama", baseUrl: "http://localhost:11434/v1" })).toMatchObject(local);
    // The address decides, not the kind: LM Studio on the internet is on the internet.
    const internet = { onLocalNetwork: false };
    expect(at({ kind: "lmstudio", baseUrl: "https://lm.example.com/v1" })).toMatchObject(internet);
    expect(at({ kind: "server", baseUrl: "https://ai.example.com/v1" })).toMatchObject(internet);
  });

  it("keeps Settings' choice, with a local server's default address where it gives none", () => {
    expect(settingsOf({ kind: "openrouter" })).toEqual({ kind: "openrouter" });
    expect(settingsOf({ kind: "ollama" })).toEqual({
      kind: "ollama",
      baseUrl: "http://localhost:11434/v1",
    });
    expect(settingsOf({ kind: "lmstudio" })).toEqual({
      kind: "lmstudio",
      baseUrl: "http://localhost:1234/v1",
    });
    expect(settingsOf({ kind: "server", baseUrl: "https://ai.example.com/v1//" })).toEqual({
      kind: "server",
      baseUrl: "https://ai.example.com/v1",
    });
  });

  it("lists a server's models with its key, and never sends the key over plain http", async () => {
    const safe = listing();
    const server = providerOf({ kind: "server", baseUrl: "https://ai.example.com/v1" });
    expect(await server.models(safe, false, store({ [SERVER_KEY]: "server-key" }))).toMatchObject({
      status: "ok",
      models: [{ id: "a-model" }],
    });
    expect(safe).toHaveBeenCalledWith("https://ai.example.com/v1/models", {
      headers: { authorization: "Bearer server-key" },
    });

    const unsafe = listing();
    const plain = providerOf({ kind: "server", baseUrl: "http://10.0.0.5:8080/v1" });
    expect(await plain.models(unsafe, false, store({ [SERVER_KEY]: "server-key" }))).toEqual({
      status: "insecure-server",
    });
    expect(unsafe).not.toHaveBeenCalled();

    // A local server takes no key, even with one kept for another server.
    const local = listing();
    const ollama = providerOf({ kind: "ollama", baseUrl: "http://localhost:11434/v1" });
    await ollama.models(local, false, store({ [SERVER_KEY]: "server-key" }));
    expect(local).toHaveBeenCalledWith("http://localhost:11434/v1/models", { headers: {} });
  });

  it("asks OpenRouter itself for its models", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => Response.json({ data: [] }));
    await providerOf({ kind: "openrouter" }).models(fetchFn, false, store());
    const asked = fetchFn.mock.calls.map(([url]) => String(url));
    expect(asked).toHaveLength(2);
    // Written out, not OPENROUTER_BASE_URL: a wrong constant would pass a test that used it.
    for (const url of asked) expect(url.startsWith("https://openrouter.ai/api/v1/")).toBe(true);
  });

  it("asks nothing of a provider only a newer version knows, and gives it no key (6.37a)", async () => {
    const provider = providerOf({ kind: "copilot", account: 1 });
    expect(provider).toMatchObject({
      key: null,
      keySafe: false,
      reach: { reach: "newer-version" },
    });
    expect(provider.status(true)).toEqual({ kind: "newer-version" });
    const fetchFn = vi.fn<typeof fetch>();
    const credentials = { get: vi.fn(async () => "a-key") };
    expect(await provider.models(fetchFn, false, credentials)).toEqual({
      status: "consent-needed",
    });
    const call = { model: "a/model", allowRetaining: false, title: "Webforge" };
    expect(await provider.endpoint(credentials, call)).toEqual({ status: "consent-needed" });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(credentials.get).not.toHaveBeenCalled();
  });

  it("is the one module of the assistant that tells providers apart by kind", () => {
    // Elsewhere, `provider.kind` is a difference by kind that belongs in this module's entries.
    // It finds the kind read as `provider.kind` (or `provider?.kind`), as all 21 reads were: a
    // destructured `{ kind }` would pass it, so a review still looks for those.
    const folder = new URL("./", import.meta.url);
    const readers = readdirSync(folder)
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
      .filter((name) => name !== "assistant-providers.ts")
      .filter((name) => /\bprovider\??\.kind\b/.test(readFileSync(new URL(name, folder), "utf8")));
    expect(readers).toEqual([]);
  });
});

describe("Copilot among the providers (6.37c)", () => {
  it("is there where it's offered, needing GitHub's sign-in and a yes to GitHub", async () => {
    const engine = { runReply: vi.fn(), runDraft: vi.fn() };
    const use = {
      models: async () => ({ status: "offline" }) as const,
      engine: vi.fn(() => engine),
      chosen: vi.fn(),
    };
    const copilot = providersWith(use)({ kind: "copilot" });
    // Checked by the runtime's own list, never by an address with the key.
    expect(copilot.key).toMatchObject({ name: COPILOT_KEY, checkUrl: null, required: true });
    expect(copilot.reach).toEqual({ reach: "server", host: "github.com" });
    expect(copilot.models).toBe(use.models);
    expect(copilot.chosen).toBe(use.chosen);
    const call = { model: "model-a", allowRetaining: false, title: "" };
    // Its own engine, never an endpoint: no key or price goes with it.
    expect(await copilot.endpoint({ get: vi.fn() }, call)).toEqual({
      ...{ status: "ok", engine, model: "model-a" },
    });
    expect(use.engine).toHaveBeenCalledWith("model-a");
    expect(providersWith(use)({ kind: "openrouter" })).toBe(providerOf({ kind: "openrouter" }));
  });

  it("is a provider only a newer version knows, where it isn't", () => {
    const { reach, key } = providersWith(undefined)({ kind: "copilot" });
    expect(reach).toEqual({ reach: "newer-version" });
    expect(key).toBeNull();
  });
});
