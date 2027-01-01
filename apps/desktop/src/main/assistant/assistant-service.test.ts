import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { scaledTestTimeout, tempDirFactory } from "@webforge/test-utils/vitest";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  ASSISTANT_CONSENT_VERSION,
  type AssistantEvent,
  type DraftRequest,
} from "../../shared/ipc/assistant.js";
import type { JsonStoreFiles } from "../json-store.js";
import type { ToolClient } from "./assistant-calls.js";
import { COPILOT_KEY, OPENROUTER_KEY, SERVER_KEY } from "./assistant-providers.js";
import { serviceWithCopilot } from "./service-with-copilot.test-helper.js";

const SESSION = "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5";
/** The site's next opening. */
const REOPENED = "2d3e4f5a-6b7c-4d8e-9fa0-b1c2d3e4f5a6";
const PROJECT = "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e";
const tempDir = tempDirFactory("webforge-assistant-");

/** Waits for a reply's events, as long as the run's waits last (`WAIT_MS`, #1052). */
const until = (check: () => void) => vi.waitFor(check);

// The service loads the loop and the drafts' module with a site's first reply or draft (#892), and
// with them sanitize-html and postcss: seconds on a busy machine, which the waits above would
// count (#1052). Loaded once here, so each test waits only for what it tests.
beforeAll(async () => {
  await Promise.all([import("./assistant-loop.js"), import("./drafts.js")]);
}, scaledTestTimeout(60_000));

/** OpenRouter's public lists: two tool models, one of them with a ZDR endpoint. */
function openRouter(url: string, init?: RequestInit): Response {
  if (url.endsWith("/models?supported_parameters=tools")) {
    return Response.json({
      data: [
        {
          id: "anthropic/claude-model",
          name: "Anthropic: Claude Model",
          pricing: { prompt: "0.000003", completion: "0.000015" },
        },
        {
          id: "acme/keeps-everything",
          name: "Acme: Keeps Everything",
          pricing: { prompt: "0.0000001", completion: "0.0000002" },
        },
      ],
    });
  }
  if (url.endsWith("/endpoints/zdr")) {
    return Response.json({
      data: [
        { model_id: "anthropic/claude-model", supported_parameters: ["tools"] },
        {
          model_id: "acme/keeps-everything",
          supported_parameters: ["tools"],
          safety_retention: true,
        },
      ],
    });
  }
  if (url.endsWith("/key")) {
    const auth = new Headers(init?.headers).get("authorization");
    return new Response("{}", { status: auth === "Bearer sk-or-v1-good" ? 200 : 401 });
  }
  return new Response("", { status: 404 });
}

/** A service in a fresh folder, with its keys, sign-in and events in memory. */
/**
 * Holds each request `held` picks until `release`, then answers it with `reply`, or as `fetchFn`
 * would have. Every other request is answered at once.
 */
function holdFetch(
  fetchFn: typeof fetch,
  held: (url: string) => boolean = () => true,
  reply?: () => Response,
) {
  const answer = vi.mocked(fetchFn).getMockImplementation();
  const { promise: gate, resolve: release } = Promise.withResolvers<void>();
  const answered = (url: Parameters<typeof fetch>[0], init?: RequestInit) =>
    answer === undefined ? new Response("", { status: 500 }) : answer(url, init);
  vi.mocked(fetchFn).mockImplementation(async (url, init) => {
    if (!held(String(url))) return answered(url, init);
    await gate;
    return reply === undefined ? answered(url, init) : reply();
  });
  return release;
}

function setUp(
  options: {
    project?: string | undefined;
    signIn?: "signed-in" | "cancelled";
    /** Answers a model call: its body and headers. */
    chat?: (body: Record<string, unknown>, headers: Headers) => Response | Promise<Response>;
    /** The tool layer's answer to each tool call by its name (6.9b): a command's runs `before`. */
    tools?: Record<string, (stage: string | undefined) => unknown>;
    /** What saving the safety version comes to: saved, at first. */
    safety?: "saved" | "held" | "failed";
    /** The settings' folder: another service's, as after a restart. */
    dir?: string;
    /** Keys the credential store can't delete now, as with a locked keychain (#2533). */
    undeletable?: ReadonlySet<string>;
    /** Whether the credential store's file can't be opened now: nothing in it is read or deleted. */
    unreadable?: { now: boolean };
    /** The keys kept: another service's, as after a restart. */
    keys?: Map<string, string>;
    /** The settings' disk: a stand-in that holds a write open (#2702). */
    files?: JsonStoreFiles;
    /** Awaited before each key is kept: a keep held part way (#2702). */
    keeping?: () => Promise<void>;
  } = {},
) {
  const dir = options.dir ?? tempDir();
  const keys = options.keys ?? new Map<string, string>();
  const openStore = () => {
    if (options.unreadable?.now === true) throw new Error("The file is busy");
  };
  const events: AssistantEvent[] = [];
  const opened: string[] = [];
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) =>
    String(url).endsWith("/chat/completions") && options.chat !== undefined
      ? options.chat(JSON.parse(String(init?.body)), new Headers(init?.headers))
      : openRouter(String(url), init),
  ) as unknown as typeof fetch;
  let month = new Date(2026, 10, 13);
  const versions: string[] = [];
  const cancelled = { count: 0 };
  /** The site open now, and its opening: another may be opened part way through a reply. */
  let project = options.project;
  let opening = SESSION;
  const connections = { open: 0 };
  const { service } = serviceWithCopilot({
    dir,
    ...(options.files === undefined ? {} : { files: options.files }),
    credentials: {
      get: async (key) => (options.unreadable?.now === true ? null : (keys.get(key) ?? null)),
      has: async (key) => {
        openStore();
        return keys.has(key);
      },
      names: async (prefix) => {
        openStore();
        return [...keys.keys()].filter((key) => key.startsWith(prefix));
      },
      set: async (key, secret) => {
        await options.keeping?.();
        keys.set(key, secret);
      },
      delete: async (key) => {
        openStore();
        if (options.undeletable?.has(key) === true) throw new Error("The keychain is locked");
        keys.delete(key);
      },
    },
    gitHub: { offered: false, clientId: undefined },
    signIn: {
      start: async () =>
        options.signIn === "cancelled"
          ? { status: "cancelled" }
          : { status: "signed-in", key: "sk-or-v1-from-sign-in" },
      finishWithCode: async () => ({ status: "refused" }),
      cancel: () => undefined,
    },
    fetchFn,
    appName: "Webforge",
    projectOf: (session) => (session === opening && project !== undefined ? project : undefined),
    emit: (event) => events.push(event),
    openExternal: async (url) => {
      opened.push(url);
    },
    now: () => month,
    connectTools: async (beforeCommand, { stage }) => {
      connections.open += 1;
      const answers = options.tools ?? {};
      return {
        client: {
          listTools: async () => ({
            tools: Object.keys(answers).map((name) => ({
              name,
              inputSchema: { type: "object" as const },
            })),
          }),
          callTool: (async ({ name }: { name: string }) => {
            // Every tool here but `outline` is a command, which saves the version first.
            if (name !== "outline") await beforeCommand();
            const answer = (await answers[name]?.(stage)) ?? {
              status: "invalid",
              message: "No such tool",
            };
            return { content: [{ type: "text", text: JSON.stringify(answer) }] };
          }) as unknown as ToolClient["callTool"],
        },
        close: async () => {
          connections.open -= 1;
        },
      };
    },
    cancelQuestions: () => {
      cancelled.count += 1;
    },
    saveVersionBefore: async (_session, name) => {
      versions.push(name);
      const status = options.safety ?? "saved";
      return status === "saved" ? { status, versionId: `version-${versions.length}` } : { status };
    },
  });
  return {
    service,
    versions,
    cancelled,
    connections,
    /** Opens another site in the window, as Open Recent does. */
    /** Back to the first site, in the same opening: as if the switch hadn't happened. */
    openBack: () => {
      project = options.project;
    },
    /** Opens the same site again, as a new opening of it (Open Recent, a hand-off). */
    reopen: () => {
      opening = REOPENED;
      project = options.project;
    },
    openOther: () => {
      project = "7d6c5b4a-3f2e-4d1c-8b0a-9f8e7d6c5b4a";
    },
    keys,
    fetchFn,
    events,
    opened,
    dir,
    nextMonth: () => {
      month = new Date(2026, 11, 2);
    },
  };
}

/** A streamed answer: each chunk as an SSE `data:` line, then `[DONE]`. */
function sse(...chunks: unknown[]): Response {
  const lines = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("");
  return new Response(`${lines}data: [DONE]\n\n`, {
    headers: { "content-type": "text/event-stream" },
  });
}

/** A service that may send: turned on, the site's yes, signed in to OpenRouter, a model chosen. */
async function ready(options: Parameters<typeof setUp>[0] = {}) {
  const set = setUp({ project: PROJECT, ...options });
  await set.service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
  await set.service.setSiteConsent(SESSION, true);
  await set.service.signIn("browser");
  await set.service.models();
  await set.service.update({ modelId: "anthropic/claude-model" });
  return set;
}

const REWRITE: DraftRequest = { kind: "rewrite", how: "shorter", text: "We are open 9 to 5." };

const BUSINESS: DraftRequest = {
  kind: "business",
  language: "en-GB",
  business: { name: "Rise Bakery", type: "bakery", about: "Sourdough, baked every morning." },
  texts: [
    { role: "Hero heading", sample: "Fresh coffee, every day" },
    { role: "Hero text", sample: "Come in and stay a while." },
  ],
};

describe("the assistant's service (6.9a, ADR 0026)", () => {
  it("starts off, signed out, with $5 a month and nothing spent", async () => {
    const { service } = setUp();
    expect(await service.status()).toMatchObject({
      enabled: false,
      consentVersion: null,
      provider: { kind: "openrouter", signedIn: false },
      reach: "openrouter",
      model: null,
      month: { spentUsd: 0, limitUsd: 5, warned: false, reached: false },
      reviewBeforeApplying: false,
    });
  });

  it("turns on with the consent shown, signs in, and keeps the key only in the credential store", async () => {
    const { service, keys, events, dir } = setUp();
    expect((await service.setEnabled(true, ASSISTANT_CONSENT_VERSION)).enabled).toBe(true);
    // An older wording isn't consent to the current one.
    expect((await service.setEnabled(true, ASSISTANT_CONSENT_VERSION - 1 || 99)).enabled).toBe(
      false,
    );
    await service.setEnabled(true, ASSISTANT_CONSENT_VERSION);

    expect(await service.signIn("browser")).toEqual({ status: "signed-in" });
    expect(keys.get("assistant/openrouter")).toBe("sk-or-v1-from-sign-in");
    expect((await service.status()).provider).toEqual({ kind: "openrouter", signedIn: true });
    expect(events.at(-1)).toMatchObject({ type: "status" });
    expect(events.at(-1)).not.toHaveProperty("session");
    expect(readFileSync(join(dir, "assistant.json"), "utf8")).not.toContain("sk-or");

    // Turn off deletes the key from this computer.
    const off = await service.setEnabled(false, ASSISTANT_CONSENT_VERSION);
    expect(off).toMatchObject({ enabled: false, provider: { signedIn: false } });
    expect(keys.size).toBe(0);
  });

  it("turns off even when a key can't be deleted: the others go, and the window hears it's off (#2533)", async () => {
    const { service, keys, events } = setUp({
      undeletable: new Set(["assistant/openrouter"]),
    });
    await service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
    await service.signIn("browser");
    keys.set("assistant/server", "sk-for-a-server");

    await expect(service.setEnabled(false, ASSISTANT_CONSENT_VERSION)).rejects.toThrow("locked");
    // Settings takes its state from this event: the call's failure is only logged there.
    expect(events.at(-1)).toMatchObject({ type: "status", status: { enabled: false } });
    expect((await service.status()).enabled).toBe(false);
    expect([...keys.keys()]).toEqual(["assistant/openrouter"]);
  });

  it("stays on a server whose key can't be deleted: the key never goes to another address (#2533)", async () => {
    const { service, keys, events, fetchFn } = setUp({
      undeletable: new Set(["assistant/server"]),
    });
    const first = { kind: "server", baseUrl: "https://ai.example.com/v1" } as const;
    await service.update({ provider: first });
    keys.set("assistant/server", "sk-for-ai-example");
    const told = events.length;

    await expect(
      service.update({ provider: { kind: "server", baseUrl: "https://other.example/v1" } }),
    ).rejects.toThrow("locked");
    // Nothing changed, so the window hears nothing, and the key is still the first server's.
    expect(events).toHaveLength(told);
    expect((await service.status()).provider).toMatchObject({ ...first, hasKey: true });
    await service.models();
    const sent = vi.mocked(fetchFn).mock.calls.map(([url]) => String(url));
    expect(sent.filter((url) => url.startsWith("https://other.example"))).toEqual([]);
  });

  describe("a key turning off couldn't delete (#2755)", () => {
    const OPENROUTER = OPENROUTER_KEY;
    const SERVER = SERVER_KEY;
    const OLLAMA = { kind: "ollama" } as const;
    const OPEN_ROUTER = { kind: "openrouter" } as const;
    type Service = ReturnType<typeof setUp>["service"];
    const off = (service: Service) =>
      expect(service.setEnabled(false, ASSISTANT_CONSENT_VERSION)).rejects.toThrow();
    const said = async (service: Service) => (await service.status()).keyNotDeleted;

    it("is said with the status, still after a restart, until it's deleted", async () => {
      const undeletable = new Set([OPENROUTER]);
      const { service, keys, events, dir } = setUp({ undeletable });
      await service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
      await service.signIn("browser");
      expect(await said(service)).toBe(false);
      await off(service);
      expect(events.at(-1)).toMatchObject({ status: { enabled: false, keyNotDeleted: true } });

      const restarted = setUp({ undeletable, keys, dir }).service;
      expect(await said(restarted)).toBe(true);
      await restarted.update({ provider: OLLAMA });
      expect(await said(restarted)).toBe(true);
      undeletable.clear();
      const deleted = await restarted.setEnabled(false, ASSISTANT_CONSENT_VERSION);
      expect(deleted.keyNotDeleted).toBe(false);
      expect(keys.size).toBe(0);
    });

    it("is said of one only a newer version knows too, until it's deleted (#2865)", async () => {
      const NEWER = "assistant/of-a-newer-version";
      const undeletable = new Set([NEWER]);
      const { service, keys, dir } = setUp({ undeletable });
      keys.set(NEWER, "a-newer-key");
      await off(service);
      const restarted = setUp({ undeletable, keys, dir }).service;
      expect(await said(restarted)).toBe(true);
      undeletable.clear();
      const deleted = await restarted.setEnabled(false, ASSISTANT_CONSENT_VERSION);
      expect(deleted.keyNotDeleted).toBe(false);
      expect(keys.size).toBe(0);
    });

    it("deletes only the key left on Delete Key, not those saved since", async () => {
      const undeletable = new Set([OPENROUTER]);
      const { service, keys, cancelled } = setUp({ undeletable });
      await service.signIn("browser");
      await off(service);
      await service.update({ provider: { kind: "server", baseUrl: "https://a.example/v1" } });
      keys.set(SERVER, "sk-a").set(COPILOT_KEY, "a-pair");
      const ended = cancelled.count;
      await expect(service.deleteKeysLeft()).rejects.toThrow();
      expect(await said(service)).toBe(true);

      undeletable.clear();
      expect((await service.deleteKeysLeft()).keyNotDeleted).toBe(false);
      expect([...keys.keys()]).toEqual([SERVER, COPILOT_KEY]);
      // Nor does it end a sign-in under way.
      expect(cancelled.count).toBe(ended);
    });

    it("tries one only a newer version knows on Delete Key, when it couldn't be listed (#2865)", async () => {
      const NEWER = "assistant/of-a-newer-version";
      const unreadable = { now: true };
      const { service, keys } = setUp({ unreadable });
      keys.set(NEWER, "a-newer-key");
      await off(service);
      await expect(service.deleteKeysLeft()).rejects.toThrow();
      unreadable.now = false;
      keys.set(SERVER, "sk-saved-since");
      await service.deleteKeysLeft();
      expect(keys.has(NEWER)).toBe(false);
    });

    it("is still said of another provider's once the assistant is on again", async () => {
      const undeletable = new Set([OPENROUTER]);
      const { service } = setUp({ undeletable });
      await service.signIn("browser");
      await off(service);
      await service.update({ provider: OLLAMA });
      const on = await service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
      expect(on).toMatchObject({ enabled: true, keyNotDeleted: true });
    });

    it("keeps saying so of one it couldn't list as it was tried again (#2865)", async () => {
      const NEWER = "assistant/of-a-newer-version";
      const undeletable = new Set([NEWER]);
      const unreadable = { now: false };
      const { service, keys } = setUp({ undeletable, unreadable });
      keys.set(NEWER, "a-newer-key");
      await off(service);
      unreadable.now = true;
      await off(service);
      unreadable.now = false;
      expect(await said(service)).toBe(true);
    });

    it("isn't said once the assistant is on again, nor after it's turned off as it should", async () => {
      const undeletable = new Set([OPENROUTER]);
      const { service } = setUp({ undeletable });
      await service.signIn("browser");
      await off(service);
      expect((await service.setEnabled(true, ASSISTANT_CONSENT_VERSION)).keyNotDeleted).toBe(false);
      undeletable.clear();
      const now = await service.setEnabled(false, ASSISTANT_CONSENT_VERSION);
      expect(now.keyNotDeleted).toBe(false);
    });

    it("is said while another is left, when one is replaced by a new key", async () => {
      const undeletable = new Set([OPENROUTER, SERVER]);
      const { service, keys } = setUp({ undeletable });
      keys.set(OPENROUTER, "sk-or-old").set(SERVER, "sk-server-old");
      await off(service);
      await service.signIn("browser");
      expect(await said(service)).toBe(true);
      // The server's goes elsewhere: the one just signed in with isn't one that was left.
      keys.delete(SERVER);
      expect(await said(service)).toBe(false);
    });

    it("stops being said when a change of server deletes the key left", async () => {
      const undeletable = new Set([SERVER]);
      const { service, keys } = setUp({ undeletable });
      await service.update({ provider: { kind: "server", baseUrl: "https://a.example/v1" } });
      keys.set(SERVER, "sk-a");
      await off(service);
      expect(await said(service)).toBe(true);
      undeletable.clear();
      await service.update({ provider: OPEN_ROUTER });
      expect(await said(service)).toBe(false);
    });

    it("isn't said of someone who only ever used Ollama, with a store that can't be read", async () => {
      const unreadable = { now: true };
      const { service } = setUp({ unreadable });
      await service.update({ provider: OLLAMA });
      await service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
      // Every delete fails, though there was no key under either name.
      await off(service);
      expect(await said(service)).toBe(false);
      unreadable.now = false;
      expect(await said(service)).toBe(false);
    });

    it("is said of an earlier provider's key once the store can be read again", async () => {
      const unreadable = { now: false };
      const { service } = setUp({ unreadable });
      await service.signIn("browser");
      await service.update({ provider: OLLAMA });
      await service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
      unreadable.now = true;
      await off(service);
      expect(await said(service)).toBe(false);
      unreadable.now = false;
      expect(await said(service)).toBe(true);
    });

    it("is said of OpenRouter's while it's chosen, the store read or not", async () => {
      const unreadable = { now: false };
      const { service } = setUp({ unreadable });
      await service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
      await service.signIn("browser");
      unreadable.now = true;
      await off(service);
      expect(await said(service)).toBe(true);
      unreadable.now = false;
      expect(await said(service)).toBe(true);
    });
  });

  describe("a key checked while what it's for changes (#2702)", () => {
    const a = { kind: "server", baseUrl: "https://a.example/v1" } as const;
    const b = { kind: "server", baseUrl: "https://b.example/v1" } as const;

    /**
     * Holds `a`'s key check open until `release`, then takes the key: a key refused after that is
     * refused for what changed, not by the server.
     */
    const holdCheck = (fetchFn: typeof fetch) =>
      holdFetch(
        fetchFn,
        (url) => url === `${a.baseUrl}/models`,
        () => Response.json({ data: [] }),
      );

    /** The key, if any, that each request to `base` carried. */
    const keysSentTo = (fetchFn: typeof fetch, base: string) =>
      vi
        .mocked(fetchFn)
        .mock.calls.filter(([url]) => String(url).startsWith(base))
        .map(([, init]) => new Headers(init?.headers).get("authorization"));

    it("keeps no key whose check ends after the address changed, and sends it nowhere new", async () => {
      const { service, keys, fetchFn } = setUp();
      await service.update({ provider: a });
      const release = holdCheck(fetchFn);
      const setting = service.setKey("sk-for-a", a);
      await until(() =>
        expect(fetchFn).toHaveBeenCalledWith(`${a.baseUrl}/models`, expect.anything()),
      );

      await service.update({ provider: b });
      release();
      expect(await setting).toEqual({ status: "provider-changed" });
      expect(keys.has("assistant/server")).toBe(false);
      expect((await service.status()).provider).toMatchObject({ ...b, hasKey: false });
      await service.models();
      const sent = keysSentTo(fetchFn, b.baseUrl);
      expect(sent.length).toBeGreaterThan(0);
      expect(sent.filter((authorization) => authorization !== null)).toEqual([]);
    });

    it("keeps none whose check ends while the new address is written: it reads the file as written", async () => {
      // The settings' write to `b` is held open: the old key has gone, and the file still says `a`.
      // The key's check, read through the settings' own store, waits for the write and sees `b`.
      const { promise: writing, resolve: write } = Promise.withResolvers<void>();
      let holding = false;
      const renamed = Promise.withResolvers<void>();
      const files: JsonStoreFiles = {
        ...fs,
        rename: async (from, to) => {
          if (holding) {
            renamed.resolve();
            await writing;
          }
          await fs.rename(from, to);
        },
      };
      const { service, keys, fetchFn } = setUp({ files });
      await service.update({ provider: a });
      const release = holdCheck(fetchFn);
      const setting = service.setKey("sk-for-a", a);
      await until(() =>
        expect(fetchFn).toHaveBeenCalledWith(`${a.baseUrl}/models`, expect.anything()),
      );
      holding = true;
      const changing = service.update({ provider: b });
      await renamed.promise;

      release();
      holding = false;
      write();
      await changing;
      expect(await setting).toEqual({ status: "provider-changed" });
      expect(keys.has("assistant/server")).toBe(false);
    });

    it("changes the address only once a key being kept is in: it goes with the old address", async () => {
      // The key is checked and found still for `a`; the change to `b` is asked while it's being
      // kept. Without the keys' turn, `b` is written and the key lands after, under the name `b`'s
      // requests read.
      const { promise: kept, resolve: keep } = Promise.withResolvers<void>();
      const keeping = Promise.withResolvers<void>();
      let holding = false;
      const wroteB = Promise.withResolvers<void>();
      const files: JsonStoreFiles = {
        ...fs,
        rename: async (from, to) => {
          await fs.rename(from, to);
          if (holding) wroteB.resolve();
        },
      };
      const { service, keys, fetchFn } = setUp({
        files,
        keeping: async () => {
          keeping.resolve();
          await kept;
        },
      });
      await service.update({ provider: a });
      holdCheck(fetchFn)();
      const setting = service.setKey("sk-for-a", a);
      await keeping.promise;

      holding = true;
      const changing = service.update({ provider: b });
      // In turn, `b` waits for the key: the pause only ends the wait for a write that won't come.
      await Promise.race([wroteB.promise, new Promise((resolve) => setTimeout(resolve, 250))]);
      keep();
      expect(await setting).toEqual({ status: "signed-in" });
      await changing;
      expect(keys.has("assistant/server")).toBe(false);
      expect((await service.status()).provider).toMatchObject({ ...b, hasKey: false });
      await service.models();
      expect(keysSentTo(fetchFn, b.baseUrl).filter((key) => key !== null)).toEqual([]);
    });

    it("keeps none whose check ends after the assistant was turned off, even if on again", async () => {
      const { service, keys, fetchFn } = setUp();
      await service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
      await service.update({ provider: a });
      const release = holdCheck(fetchFn);
      const setting = service.setKey("sk-for-a", a);
      await until(() =>
        expect(fetchFn).toHaveBeenCalledWith(`${a.baseUrl}/models`, expect.anything()),
      );

      await service.setEnabled(false, ASSISTANT_CONSENT_VERSION);
      await service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
      release();
      expect(await setting).toEqual({ status: "failed" });
      expect(keys.size).toBe(0);
    });
  });

  it("checks a pasted key before keeping it", async () => {
    const { service, keys } = setUp();
    expect(await service.setKey("sk-or-v1-bad", { kind: "openrouter" })).toEqual({
      status: "refused",
    });
    expect(keys.size).toBe(0);
    expect(await service.setKey("sk-or-v1-good", { kind: "openrouter" })).toEqual({
      status: "signed-in",
    });
    expect(keys.get("assistant/openrouter")).toBe("sk-or-v1-good");
  });

  it("lists OpenRouter's tool models with ZDR endpoints, with a cost per typical reply", async () => {
    const { service } = setUp();
    const listed = await service.models();
    expect(listed).toEqual({
      status: "ok",
      models: [
        {
          id: "anthropic/claude-model",
          name: "Claude Model",
          maker: "Anthropic",
          tested: false,
          zdr: true,
          // 80k tokens in at $3/M, 3k out at $15/M.
          perReplyUsd: 0.285,
          pricey: false,
          pricesUsd: { prompt: 0.000_003, completion: 0.000_015 },
        },
      ],
    });
    // Advanced allows models that may keep requests too, marked so.
    await service.update({ allowRetainingModels: true });
    const all = await service.models();
    expect(all.status === "ok" && all.models.map((model) => [model.id, model.zdr])).toEqual([
      ["acme/keeps-everything", false],
      ["anthropic/claude-model", true],
    ]);
  });

  it("gives a cut call's estimate the chosen model's prices, as listed or kept (#2670)", async () => {
    const pricesUsd = { prompt: 0.000_003, completion: 0.000_015 };
    const priced = { status: "ok", endpoint: { pricesUsd } };
    const first = await ready();
    expect(await first.service.endpoint()).toMatchObject(priced);
    // Kept with the chosen model: there after a restart, before any list.
    const kept = setUp({ project: PROJECT, dir: first.dir });
    await kept.service.signIn("browser");
    expect(await kept.service.endpoint()).toMatchObject(priced);

    // A model chosen before they were kept has none until its list is read again, then the list's,
    // without being chosen again.
    const file = join(first.dir, "assistant.json");
    const before = JSON.parse(readFileSync(file, "utf8"));
    delete before.model.pricesUsd;
    writeFileSync(file, JSON.stringify(before));
    const old = setUp({ project: PROJECT, dir: first.dir });
    await old.service.signIn("browser");
    const unpriced = await old.service.endpoint();
    expect("endpoint" in unpriced && unpriced.endpoint).not.toHaveProperty("pricesUsd");
    await old.service.models();
    expect(await old.service.endpoint()).toMatchObject(priced);
  });

  it("keeps no list, and no prices, from one that comes after the provider changed (#2532)", async () => {
    const { service, fetchFn } = setUp();
    const release = holdFetch(fetchFn);
    // OpenRouter's list is slow; meanwhile the person picks LM Studio.
    const late = service.models();
    await until(() => expect(fetchFn).toHaveBeenCalled());
    expect((await service.update({ provider: { kind: "lmstudio" } })).model).toBeNull();
    release();
    expect(await late).toMatchObject({ status: "ok" });

    // Nothing of it was chosen, and a model of the same id has none of OpenRouter's details,
    // so no call to LM Studio is priced at OpenRouter's rates.
    expect((await service.status()).model).toBeNull();
    const chosen = await service.update({ modelId: "anthropic/claude-model" });
    expect(chosen.model).toMatchObject({ name: "anthropic/claude-model", maker: null });
    const found = await service.endpoint();
    expect("endpoint" in found && found.endpoint).not.toHaveProperty("pricesUsd");
  });

  it("lets the old provider's list go on a change: no details, prices or ZDR from it (#2532)", async () => {
    const { service } = setUp();
    await service.update({ allowRetainingModels: true });
    await service.models();
    await service.update({ provider: { kind: "lmstudio" } });
    const chosen = await service.update({ modelId: "anthropic/claude-model" });
    expect(chosen.model).toMatchObject({ name: "anthropic/claude-model", maker: null });
    const found = await service.endpoint();
    expect("endpoint" in found && found.endpoint).not.toHaveProperty("pricesUsd");

    // Back on OpenRouter before its list is read again: no list says the model keeps nothing, so
    // turning off models that may keep requests leaves none chosen (AIA-7).
    await service.update({ provider: { kind: "openrouter" } });
    await service.update({ modelId: "anthropic/claude-model" });
    expect((await service.update({ allowRetainingModels: false })).model).toBeNull();
  });

  it("turning off models that may keep requests clears one that may (AIA-7)", async () => {
    const { service } = setUp();
    await service.update({ allowRetainingModels: true });
    await service.models();
    await service.update({ modelId: "acme/keeps-everything" });
    // Off: the chosen model may keep requests, so none is chosen; nothing tested is ZDR yet.
    expect((await service.update({ allowRetainingModels: false })).model).toBeNull();

    // A ZDR model stays chosen.
    await service.update({ allowRetainingModels: true });
    await service.update({ modelId: "anthropic/claude-model" });
    expect((await service.update({ allowRetainingModels: false })).model?.id).toBe(
      "anthropic/claude-model",
    );

    // One the last list didn't hold counts as one that may keep requests.
    await service.update({ allowRetainingModels: true });
    await service.update({ modelId: "unlisted/model" });
    expect((await service.update({ allowRetainingModels: false })).model).toBeNull();

    // A model on this computer keeps nothing elsewhere, and stays chosen.
    await service.update({ provider: { kind: "ollama" }, modelId: "llama3" });
    expect((await service.update({ allowRetainingModels: false })).model?.id).toBe("llama3");
  });

  it("asks each site once unless the model is on this computer, and remembers by project", async () => {
    const { service } = setUp({ project: PROJECT });
    expect(await service.siteConsent(SESSION)).toEqual({ asked: false, allowed: false });
    await service.setSiteConsent(SESSION, true);
    expect(await service.siteConsent(SESSION)).toEqual({ asked: true, allowed: true });
    await service.setSiteConsent(SESSION, false);
    expect(await service.siteConsent(SESSION)).toEqual({ asked: true, allowed: false });

    await service.update({ provider: { kind: "ollama" } });
    expect(await service.status()).toMatchObject({
      provider: { kind: "ollama", baseUrl: "http://localhost:11434/v1" },
      reach: "this-computer",
    });
    expect(await service.siteConsent(SESSION)).toEqual({ asked: true, allowed: true });
    await service.update({ provider: { kind: "server", baseUrl: "https://ai.example.com/v1/" } });
    expect(await service.status()).toMatchObject({
      provider: { kind: "server", baseUrl: "https://ai.example.com/v1", hasKey: false },
      reach: "server",
    });
  });

  it("refuses to send without the app's and the site's yes, a sign-in, a model or budget", async () => {
    const { service } = setUp({ project: PROJECT });
    const send = () => service.send(SESSION, "Hello", {});
    expect(await service.send("9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a", "Hello", {})).toEqual({
      status: "no-site",
    });
    expect(await send()).toEqual({ status: "consent-needed" });
    await service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
    expect(await send()).toEqual({ status: "consent-needed" });
    await service.setSiteConsent(SESSION, true);
    expect(await send()).toEqual({ status: "not-signed-in" });
    await service.signIn("browser");
    expect(await send()).toEqual({ status: "no-model" });
    await service.models();
    await service.update({ modelId: "anthropic/claude-model" });
    expect((await service.status()).model?.maker).toBe("Anthropic");
    await service.update({ monthlyLimitUsd: 1 });
    await service.addCost(1.2);
    expect(await send()).toEqual({ status: "limit-reached" });
  });

  it("drafts only after the same checks as a message (#873)", async () => {
    const chat = vi.fn(() => sse({ choices: [{ delta: { content: "Hi" } }] }));
    const { service } = setUp({ project: PROJECT, chat });
    expect(
      await service.draft("9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a", REWRITE, randomUUID()),
    ).toEqual({
      status: "no-site",
    });
    expect(await service.draft(SESSION, REWRITE, randomUUID())).toEqual({
      status: "consent-needed",
    });
    await service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
    expect(await service.draft(SESSION, REWRITE, randomUUID())).toEqual({
      status: "consent-needed",
    });
    await service.setSiteConsent(SESSION, true);
    expect(await service.draft(SESSION, REWRITE, randomUUID())).toEqual({
      status: "not-signed-in",
    });
    await service.signIn("browser");
    expect(await service.draft(SESSION, REWRITE, randomUUID())).toEqual({ status: "no-model" });
    await service.models();
    await service.update({ modelId: "anthropic/claude-model", monthlyLimitUsd: 1 });
    await service.addCost(1.2);
    expect(await service.draft(SESSION, REWRITE, randomUUID())).toEqual({
      status: "limit-reached",
    });
    expect(chat).not.toHaveBeenCalled();
  });

  it("drafts with one model call: no tools, OpenRouter's privacy, the cost counted (#873)", async () => {
    const asked: { body: Record<string, unknown>; headers: Headers }[] = [];
    const { service } = await ready({
      chat: (body, headers) => {
        asked.push({ body, headers });
        return sse(
          { choices: [{ delta: { content: '"Warm sourdough, ' } }] },
          { choices: [{ delta: { content: 'baked every morning."' }, finish_reason: "stop" }] },
          { choices: [], usage: { prompt_tokens: 90, completion_tokens: 12, cost: 0.002 } },
        );
      },
    });

    expect(await service.draft(SESSION, REWRITE, randomUUID())).toEqual({
      status: "ok",
      texts: ["Warm sourdough, baked every morning."],
      costUsd: 0.002,
    });
    expect(asked).toHaveLength(1);
    const [{ body, headers }] = asked as [(typeof asked)[0]];
    expect(body.tools).toBeUndefined();
    expect(body).toMatchObject({
      model: "anthropic/claude-model",
      provider: { zdr: true, data_collection: "deny" },
    });
    expect(headers.get("authorization")).toBe("Bearer sk-or-v1-from-sign-in");
    expect(headers.get("x-openrouter-title")).toBe("Webforge");
    expect((await service.status()).month.spentUsd).toBeCloseTo(0.002);
  });

  it("says an answer it can't use, and counts what the provider billed for it (#873)", async () => {
    const { service } = await ready({
      chat: () =>
        sse(
          { choices: [{ delta: { content: '["Only one text"]' } }] },
          { choices: [], usage: { cost: 0.01 } },
        ),
    });
    expect(await service.draft(SESSION, BUSINESS, randomUUID())).toEqual({
      status: "provider-error",
    });
    expect((await service.status()).month.spentUsd).toBeCloseTo(0.01);
  });

  it("passes on the provider's refusal, as its code (#873)", async () => {
    const { service } = await ready({ chat: () => new Response("", { status: 402 }) });
    expect(await service.draft(SESSION, REWRITE, randomUUID())).toEqual({ status: "no-credit" });
  });

  it("drafts one at a time for a site (#873)", async () => {
    const waiting: ((response: Response) => void)[] = [];
    const { service } = await ready({
      chat: () => new Promise<Response>((resolve) => waiting.push(resolve)),
    });
    const answer = async (text: string) => {
      await until(() => expect(waiting).toHaveLength(1));
      waiting.pop()?.(sse({ choices: [{ delta: { content: text } }] }));
    };
    const first = service.draft(SESSION, REWRITE, randomUUID());
    await until(() => expect(waiting).toHaveLength(1));
    expect(await service.draft(SESSION, REWRITE, randomUUID())).toEqual({ status: "busy" });
    await answer("Open daily.");
    expect(await first).toMatchObject({ status: "ok", texts: ["Open daily."] });
    // The first has answered: the next may go.
    const next = service.draft(SESSION, REWRITE, randomUUID());
    await answer("Open every day.");
    expect(await next).toMatchObject({ status: "ok", texts: ["Open every day."] });
  });

  it("adds each reply's cost to the month, says 80% and the limit once, and starts afresh", async () => {
    const { service, events, nextMonth } = setUp();
    await service.addCost(2);
    expect(events.filter((event) => event.type === "limit")).toEqual([]);
    expect((await service.addCost(2.1)).warned).toBe(true);
    await service.addCost(0.1);
    const limits = () => events.flatMap((event) => (event.type === "limit" ? [event.level] : []));
    expect(limits()).toEqual(["warning"]);
    expect((await service.addCost(1)).reached).toBe(true);
    expect(limits()).toEqual(["warning", "reached"]);

    nextMonth();
    expect((await service.status()).month).toEqual({
      spentUsd: 0,
      limitUsd: 5,
      warned: false,
      reached: false,
    });
  });

  it("says a sign-in that didn't finish, and keeps nothing", async () => {
    const { service, keys } = setUp({ signIn: "cancelled" });
    expect(await service.signIn("code")).toEqual({ status: "cancelled" });
    expect(keys.size).toBe(0);
  });

  it("asks for consent again when requests would go somewhere it wasn't given for (#992)", async () => {
    const { service } = setUp({ project: PROJECT });
    await service.update({ provider: { kind: "ollama" } });
    expect(await service.setEnabled(true, ASSISTANT_CONSENT_VERSION)).toMatchObject({
      enabled: true,
      consentReach: { reach: "this-computer" },
    });

    // A consent that said nothing leaves the computer isn't one for OpenRouter.
    await service.update({ provider: { kind: "openrouter" } });
    await service.signIn("browser");
    await service.setSiteConsent(SESSION, true);
    expect(await service.status()).toMatchObject({
      enabled: false,
      consentVersion: ASSISTANT_CONSENT_VERSION,
      consentReach: { reach: "this-computer" },
      reach: "openrouter",
    });
    expect(await service.send(SESSION, "Hello", {})).toEqual({ status: "consent-needed" });

    // Agreed for OpenRouter: it covers OpenRouter, and a model on this computer, but not a server.
    await service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
    expect((await service.status()).consentReach).toEqual({ reach: "openrouter" });
    await service.update({ provider: { kind: "lmstudio" } });
    expect((await service.status()).enabled).toBe(true);
    await service.update({ provider: { kind: "server", baseUrl: "https://ai.example.com/v1" } });
    expect((await service.status()).enabled).toBe(false);

    // A server's consent is for its host.
    await service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
    expect((await service.status()).consentReach).toEqual({
      reach: "server",
      host: "ai.example.com",
    });
    await service.update({ provider: { kind: "server", baseUrl: "https://other.example.com/v1" } });
    expect((await service.status()).enabled).toBe(false);
  });

  it("asks once more a person who agreed before a component's code was sent (#2171)", async () => {
    const before = setUp({ project: PROJECT });
    await before.service.signIn("browser");
    await before.service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
    await before.service.setSiteConsent(SESSION, true);
    const path = join(before.dir, "assistant.json");
    const file = { ...JSON.parse(await fs.readFile(path, "utf8")), consentVersion: 1 };
    await fs.writeFile(path, JSON.stringify(file));

    const { service, fetchFn } = setUp({ project: PROJECT, dir: before.dir });
    expect(await service.status()).toMatchObject({ enabled: false, consentVersion: 1 });
    expect(await service.send(SESSION, "Hello", {})).toEqual({ status: "consent-needed" });
    expect(fetchFn).not.toHaveBeenCalled();

    // A yes to the new words is enough: the site's own answer is kept.
    expect(await service.setEnabled(true, ASSISTANT_CONSENT_VERSION)).toMatchObject({
      enabled: true,
    });
    expect(await service.siteConsent(SESSION)).toEqual({ asked: true, allowed: true });
  });

  it("is off, asks nothing and sends nothing with a provider only a newer version knows (6.37a)", async () => {
    // Turned on and allowed on the site, then another provider chosen in a newer version.
    const before = setUp({ project: PROJECT });
    await before.service.signIn("browser");
    await before.service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
    await before.service.setSiteConsent(SESSION, true);
    const path = join(before.dir, "assistant.json");
    const file = {
      ...JSON.parse(await fs.readFile(path, "utf8")),
      provider: { kind: "copilot" },
      consentReach: { reach: "copilot" },
    };
    await fs.writeFile(path, JSON.stringify(file));

    const { service, fetchFn } = setUp({ project: PROJECT, dir: before.dir });
    const newer = {
      enabled: false,
      provider: { kind: "newer-version" },
      reach: "newer-version",
      consentReach: { reach: "newer-version" },
    };
    expect(await service.status()).toMatchObject(newer);
    // Main never takes the window's word that it may be turned on.
    expect(await service.setEnabled(true, ASSISTANT_CONSENT_VERSION)).toMatchObject(newer);
    expect(await service.send(SESSION, "Hello", {})).toEqual({ status: "consent-needed" });
    expect(await service.models()).toEqual({ status: "consent-needed" });
    expect(await service.setKey("a-key", { kind: "openrouter" })).toEqual({
      status: "provider-changed",
    });
    expect(fetchFn).not.toHaveBeenCalled();

    // Another chosen here: asked for its consent, with the site's answer still kept.
    expect(await service.update({ provider: { kind: "openrouter" } })).toMatchObject({
      enabled: false,
      provider: { kind: "openrouter" },
    });
    await service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
    expect(await service.siteConsent(SESSION)).toEqual({ asked: true, allowed: true });
  });

  it("opens only a web address the reply holds, from main's own conversation", async () => {
    const { service, opened } = setUp({ project: PROJECT });
    const REPLY = "2d3e4f5a-6b7c-4d8e-9fa0-b1c2d3e4f5a6";
    service.conversations.set(PROJECT, [
      {
        replyId: REPLY,
        message: "Where do I check my listing?",
        reply:
          "See [your listing](https://business.example.com/bakery), or https://maps.example.com.",
        state: "done",
        costUsd: 0.01,
        steps: [],
        links: [{ host: "shop.example.com", href: "https://shop.example.com/pay" }],
      },
    ]);
    const open = (href: string, reply = REPLY, session = SESSION) =>
      service.openLink(session, reply, href);

    // Each as the reply wrote it (the panel's Markdown token's href), opened as the panel shows it.
    expect(await open("https://business.example.com/bakery")).toEqual({ status: "opened" });
    expect(await open("https://maps.example.com")).toEqual({ status: "opened" });
    expect(await open("https://shop.example.com/pay")).toEqual({ status: "opened" });
    expect(opened).toEqual([
      "https://business.example.com/bakery",
      "https://maps.example.com/",
      "https://shop.example.com/pay",
    ]);

    // Not in the reply; not on the web; an unknown reply; a session that isn't the open site's.
    expect(await open("https://evil.example/steal")).toEqual({ status: "refused" });
    expect(await open("javascript:alert(1)")).toEqual({ status: "refused" });
    expect(await open("file:///C:/Windows/System32/calc.exe")).toEqual({ status: "refused" });
    expect(
      await open("https://business.example.com/bakery", "9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a"),
    ).toEqual({
      status: "refused",
    });
    expect(
      await open(
        "https://business.example.com/bakery",
        REPLY,
        "9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a",
      ),
    ).toEqual({ status: "refused" });
    expect(opened).toHaveLength(3);

    // The conversation goes with New conversation, and so do its links.
    await service.newConversation(SESSION);
    expect(await service.conversation(SESSION)).toEqual([]);
    expect(await open("https://business.example.com/bakery")).toEqual({ status: "refused" });
  });

  it("never keeps a key for a server over plain http that isn't on this computer (#976)", async () => {
    const { service, keys } = setUp();
    const plain = { kind: "server", baseUrl: "http://ai.example.com/v1" } as const;
    await service.update({ provider: plain });
    expect(await service.setKey("sk-secret", plain)).toEqual({ status: "insecure-server" });
    expect(keys.size).toBe(0);
  });

  it("never sends a server's key to another address (#870's review)", async () => {
    const { service, keys, fetchFn } = setUp();
    await service.update({ provider: { kind: "server", baseUrl: "https://ai.example.com/v1" } });
    keys.set("assistant/server", "sk-for-ai-example");
    expect((await service.status()).provider).toMatchObject({ hasKey: true });

    // Another address forgets the key: it was given for the first server.
    await service.update({ provider: { kind: "server", baseUrl: "https://other.example/v1" } });
    expect(keys.has("assistant/server")).toBe(false);
    expect((await service.status()).provider).toMatchObject({ hasKey: false });

    // And a key at a plain http address on another computer is never sent with the model list.
    await service.update({ provider: { kind: "server", baseUrl: "http://ai.example.com/v1" } });
    keys.set("assistant/server", "sk-planted");
    expect(await service.models()).toEqual({ status: "insecure-server" });
    expect(vi.mocked(fetchFn).mock.calls.map(([url]) => String(url))).not.toContain(
      "http://ai.example.com/v1/models",
    );
  });
  it("runs a reply: its steps, the conversation's safety version once, and how it ended (6.9b)", async () => {
    let calls = 0;
    const { service, events, versions, connections } = await ready({
      chat: () => {
        calls += 1;
        return calls % 2 === 1
          ? sse(toolCall("editText", { nodeId: "hero" }), finished("tool_calls"))
          : sse({ choices: [{ delta: { content: "Done." } }] }, finished("stop"));
      },
      tools: {
        editText: () => ({
          status: "done",
          label: "AI (Assistant): Edited Hero text",
          entryId: `h${calls}`,
          target: { pageId: "home", nodeId: "hero" },
        }),
      },
    });

    // One reply at a time for a site, even for two messages sent at once.
    const [sent, second] = await Promise.all([
      service.send(SESSION, "Say Fresh bread", { pageId: "home" }),
      service.send(SESSION, "And another", {}),
    ]);
    if (sent.status !== "sending") throw new Error(`not sent: ${sent.status}`);
    expect(second).toEqual({ status: "busy" });
    await until(() => expect(events.at(-1)?.type).toBe("reply-done"));
    const replied = events.filter((event) => "replyId" in event && event.replyId === sent.replyId);
    expect(replied.map((event) => event.type)).toEqual([
      "reply-started",
      "tool",
      "safety-version",
      "tool",
      "text",
      "reply-done",
    ]);
    expect(events.at(-1)).toMatchObject({
      stop: "end",
      steps: [{ entryId: "h1", label: "AI (Assistant): Edited Hero text" }],
    });
    expect(versions).toEqual(["Before the assistant's changes"]);
    expect(connections.open).toBe(0);
    const [turn] = await service.conversation(SESSION);
    expect(turn).toMatchObject({
      message: "Say Fresh bread",
      reply: "Done.",
      state: "done",
      stop: "end",
      safetyVersion: { versionId: "version-1", label: "Before the assistant's changes" },
    });

    // The same conversation's next change saves no other version; a new conversation's does.
    await service.send(SESSION, "Again", {});
    await until(() =>
      expect(events.filter((event) => event.type === "reply-done")).toHaveLength(2),
    );
    expect(versions).toHaveLength(1);
    await service.newConversation(SESSION);
    await service.send(SESSION, "Once more", {});
    await until(() =>
      expect(events.filter((event) => event.type === "reply-done")).toHaveLength(3),
    );
    expect(versions).toHaveLength(2);
  });

  it("makes no change to a site opened part way through a reply (#1046's review)", async () => {
    let calls = 0;
    const commands: string[] = [];
    const set = await ready({
      chat: () => {
        calls += 1;
        // The person opens another site while the model is thinking.
        set.openOther();
        return sse(toolCall("editText", { nodeId: "hero" }), finished("tool_calls"));
      },
      tools: {
        editText: () => {
          commands.push("editText");
          return { status: "done", label: "AI (Assistant): Edited text", entryId: "h1" };
        },
      },
    });
    const sent = await set.service.send(SESSION, "Change the hero", {});
    expect(sent.status).toBe("sending");
    await until(() => expect(set.events.at(-1)?.type).toBe("reply-failed"));
    expect(set.events.at(-1)).toMatchObject({ error: "no-site", steps: [] });
    expect(calls).toBe(1);
    expect(commands).toEqual([]);
    expect(set.versions).toEqual([]);
  });

  it("keeps a recent version as the conversation's safety version, saving no other (#1046's review)", async () => {
    let n = 0;
    const { service, events, versions } = await ready({
      safety: "held",
      chat: () => {
        n += 1;
        return n % 2 === 1
          ? sse(toolCall("editText", {}), finished("tool_calls"))
          : sse({ choices: [{ delta: { content: "Done." } }] }, finished("stop"));
      },
      tools: {
        editText: () => ({
          status: "done",
          label: "AI (Assistant): Edited text",
          entryId: `h${n}`,
        }),
      },
    });
    await service.send(SESSION, "One", {});
    await until(() =>
      expect(events.filter((event) => event.type === "reply-done")).toHaveLength(1),
    );
    await service.send(SESSION, "Two", {});
    await until(() =>
      expect(events.filter((event) => event.type === "reply-done")).toHaveLength(2),
    );
    expect(versions).toHaveLength(1);
    expect(events.some((event) => event.type === "safety-version")).toBe(false);
    expect((await service.conversation(SESSION))[0]).not.toHaveProperty("safetyVersion");
  });

  it("stops a reply on Stop, before its next call", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { service, events, fetchFn, cancelled } = await ready({
      chat: () => sse(toolCall("outline", {}), finished("tool_calls")),
      tools: { outline: () => held.then(() => ({ status: "done", data: {} })) },
    });
    const sent = await service.send(SESSION, "Look around", {});
    if (sent.status !== "sending") throw new Error("not sent");
    await until(() => expect(events.some((event) => event.type === "tool")).toBe(true));
    await service.stop(sent.replyId);
    // A question the window asks for the reply's command closes (D7), declined.
    expect(cancelled.count).toBe(1);
    release();
    await until(() => expect(events.at(-1)?.type).toBe("reply-done"));
    expect(events.at(-1)).toMatchObject({ stop: "stopped" });
    // One model call: none after Stop.
    const chats = vi
      .mocked(fetchFn)
      .mock.calls.filter(([url]) => String(url).endsWith("/chat/completions"));
    expect(chats).toHaveLength(1);
  });
});

/** A streamed tool call, its arguments whole. */
function toolCall(name: string, args: unknown) {
  return {
    choices: [
      {
        delta: {
          tool_calls: [
            { index: 0, id: "call-1", function: { name, arguments: JSON.stringify(args) } },
          ],
        },
      },
    ],
  };
}

/** A model call's end, with its cost. */
function finished(reason: string) {
  return { choices: [{ delta: {}, finish_reason: reason }], usage: { cost: 0.001 } };
}

describe("Review before applying (6.9e)", () => {
  /** A reply that edits the hero once, then says so; its answer a draft's while staged. */
  const editing = () => {
    let calls = 0;
    let entry = 0;
    return {
      chat: () => {
        calls += 1;
        return calls % 2 === 1
          ? sse(toolCall("editText", { nodeId: "hero" }), finished("tool_calls"))
          : sse({ choices: [{ delta: { content: "Done." } }] }, finished("stop"));
      },
      tools: {
        editText: (stage: string | undefined) => {
          if (stage !== undefined) {
            return {
              status: "done",
              label: "AI (Assistant): Edited Hero text",
              target: { pageId: "home" },
            };
          }
          entry += 1;
          return {
            status: "done",
            label: "AI (Assistant): Edited Hero text",
            entryId: `h${entry}`,
            target: { pageId: "home" },
          };
        },
      },
    };
  };

  it("holds a reply's changes until they're applied, each then a step, the version saved first", async () => {
    const { service, events, versions } = await ready(editing());
    expect((await service.update({ reviewBeforeApplying: true })).reviewBeforeApplying).toBe(true);
    const sent = await service.send(SESSION, "Change the hero", {});
    if (sent.status !== "sending") throw new Error("not sent");
    await until(() => expect(events.at(-1)?.type).toBe("reply-done"));
    expect(events.at(-1)).toMatchObject({
      steps: [],
      held: [{ label: "AI (Assistant): Edited Hero text", target: { pageId: "home" } }],
    });
    // Nothing changed yet: no version, and the turn holds the change.
    expect(versions).toEqual([]);
    expect((await service.conversation(SESSION))[0]?.held).toHaveLength(1);

    expect(await service.applyHeld(SESSION, sent.replyId)).toEqual({ status: "applied" });
    expect(events.at(-1)).toMatchObject({
      type: "held",
      replyId: sent.replyId,
      state: "applied",
      steps: [{ entryId: "h1", label: "AI (Assistant): Edited Hero text" }],
      refused: [],
    });
    expect(versions).toEqual(["Before the assistant's changes"]);
    const [turn] = await service.conversation(SESSION);
    expect(turn?.steps).toMatchObject([{ entryId: "h1" }]);
    expect(turn).not.toHaveProperty("held");
    expect(await service.applyHeld(SESSION, sent.replyId)).toEqual({ status: "nothing-held" });
  });

  it("keeps held changes waiting through a reload, for the reloaded panel to apply (#2671)", async () => {
    const { service, events } = await ready(editing());
    await service.update({ reviewBeforeApplying: true });
    const sent = await service.send(SESSION, "Change the hero", {});
    if (sent.status !== "sending") throw new Error("not sent");
    await until(() => expect(events.at(-1)?.type).toBe("reply-done"));
    // The window reloads: the same opening, its page new.
    service.endAll();
    expect((await service.conversation(SESSION))[0]?.held).toHaveLength(1);
    expect(await service.applyHeld(SESSION, sent.replyId)).toEqual({ status: "applied" });
  });

  it("never keeps held changes past a site switch or another opening of the site", async () => {
    // The person opens another site while the reply works: nothing is held.
    let calls = 0;
    const switching = await ready({
      chat: () => {
        calls += 1;
        if (calls === 2) switching.openOther();
        return sse(toolCall("editText", { nodeId: "hero" }), finished("tool_calls"));
      },
      tools: {
        editText: () => ({ status: "done", label: "AI (Assistant): Edited Hero text" }),
      },
    });
    await switching.service.update({ reviewBeforeApplying: true });
    const sent = await switching.service.send(SESSION, "Change the hero", {});
    if (sent.status !== "sending") throw new Error("not sent");
    await until(() => expect(switching.events.at(-1)?.type).toBe("reply-failed"));
    switching.openBack();
    expect(await switching.service.applyHeld(SESSION, sent.replyId)).toEqual({
      status: "nothing-held",
    });

    // Held, then the site opened again: its draft went with the window, so they go too.
    const reopened = await ready(editing());
    await reopened.service.update({ reviewBeforeApplying: true });
    const held = await reopened.service.send(SESSION, "Change the hero", {});
    if (held.status !== "sending") throw new Error("not sent");
    await until(() => expect(reopened.events.at(-1)?.type).toBe("reply-done"));
    reopened.reopen();
    // The reopened panel loads the conversation first: it never shows them, and its card is told.
    expect((await reopened.service.conversation(REOPENED))[0]).not.toHaveProperty("held");
    expect(reopened.events.at(-1)).toMatchObject({
      session: REOPENED,
      type: "held",
      replyId: held.replyId,
      state: "discarded",
    });
    expect(await reopened.service.applyHeld(REOPENED, held.replyId)).toEqual({
      status: "nothing-held",
    });
    expect(reopened.versions).toEqual([]);
  });

  it("discards held changes, changing nothing, and holds only the last reply's", async () => {
    const { service, events, versions } = await ready(editing());
    await service.update({ reviewBeforeApplying: true });
    const first = await service.send(SESSION, "Change the hero", {});
    if (first.status !== "sending") throw new Error("not sent");
    await until(() => expect(events.filter((each) => each.type === "reply-done")).toHaveLength(1));
    const second = await service.send(SESSION, "And again", {});
    if (second.status !== "sending") throw new Error("not sent");
    await until(() => expect(events.filter((each) => each.type === "reply-done")).toHaveLength(2));
    // The window's draft is the last reply's: the first's changes are dropped, and its card is
    // told (#1059's review).
    expect(
      events.find((each) => each.type === "held" && each.replyId === first.replyId),
    ).toMatchObject({ state: "discarded", steps: [], refused: [] });
    expect((await service.conversation(SESSION))[0]).not.toHaveProperty("held");
    expect((await service.conversation(SESSION))[1]?.held).toHaveLength(1);
    expect(await service.applyHeld(SESSION, first.replyId)).toEqual({ status: "nothing-held" });

    await service.discardHeld(SESSION, second.replyId);
    expect(events.at(-1)).toMatchObject({
      type: "held",
      state: "discarded",
      steps: [],
      refused: [],
    });
    expect(versions).toEqual([]);
    expect(await service.applyHeld(SESSION, second.replyId)).toEqual({ status: "nothing-held" });
  });
});

describe("a question for the person (5.16, OL-1)", () => {
  const QUESTION = {
    topic: "style",
    question: "Which look would you like?",
    answers: ["Calm and modern", "Bold"],
  };
  /** A reply that asks first, then answers: the bodies of its model calls. */
  const asking = () => {
    const bodies: Record<string, unknown>[] = [];
    const chat = (body: Record<string, unknown>) => {
      bodies.push(body);
      return bodies.length === 1
        ? sse(toolCall("askPerson", QUESTION), finished("tool_calls"))
        : sse({ choices: [{ delta: { content: "Done." } }] }, finished("stop"));
    };
    return { bodies, chat };
  };

  it("tells the panel, waits for the answer, keeps both in the turn, and goes on", async () => {
    const { bodies, chat } = asking();
    const { service, events, versions } = await ready({ chat });
    const sent = await service.send(SESSION, "Make it look more professional", {});
    if (sent.status !== "sending") throw new Error("not sent");
    const { replyId } = sent;

    await until(() => expect(events.at(-1)?.type).toBe("question"));
    expect(events.at(-1)).toEqual({
      session: SESSION,
      type: "question",
      replyId,
      callId: "call-1",
      question: "Which look would you like?",
      answers: ["Calm and modern", "Bold"],
    });
    expect(bodies).toHaveLength(1);
    // Nothing in the site changes while it waits: no command, so no safety version either.
    expect(versions).toEqual([]);
    expect(events.filter((event) => event.type === "tool")).toEqual([]);
    // Only the question it waits on, from the site it's for.
    const chosen = { answer: "Calm and modern", note: "Keep the logo" };
    expect(await service.answer(SESSION, replyId, "call-2", chosen)).toEqual({
      status: "not-asked",
    });
    expect(await service.answer(REOPENED, replyId, "call-1", chosen)).toEqual({
      status: "not-asked",
    });

    expect(await service.answer(SESSION, replyId, "call-1", chosen)).toEqual({
      status: "answered",
    });
    await until(() => expect(events.at(-1)?.type).toBe("reply-done"));
    expect(events.at(-1)).toMatchObject({ stop: "end" });
    const sentBack = ((bodies[1]?.messages ?? []) as { role: string; content: string }[]).at(-1);
    expect(sentBack).toMatchObject({ role: "tool" });
    expect(JSON.parse(sentBack?.content ?? "")).toEqual({ status: "done", ...chosen });
    const [turn] = await service.conversation(SESSION);
    expect(turn?.questions).toEqual([
      {
        callId: "call-1",
        question: "Which look would you like?",
        answers: ["Calm and modern", "Bold"],
        answer: chosen,
      },
    ]);
    expect(await service.answer(SESSION, replyId, "call-1", chosen)).toEqual({
      status: "not-asked",
    });
  });

  it("ends the wait on Stop: the reply stops, and the question can't be answered after", async () => {
    const { bodies, chat } = asking();
    const { service, events } = await ready({ chat });
    const sent = await service.send(SESSION, "Make it look more professional", {});
    if (sent.status !== "sending") throw new Error("not sent");

    await until(() => expect(events.at(-1)?.type).toBe("question"));
    await service.stop(sent.replyId);
    await until(() => expect(events.at(-1)?.type).toBe("reply-done"));
    expect(events.at(-1)).toMatchObject({ stop: "stopped" });
    expect(bodies).toHaveLength(1);
    expect(await service.answer(SESSION, sent.replyId, "call-1", { answer: "Bold" })).toEqual({
      status: "not-asked",
    });
  });

  it("ends the wait as the page goes, and the reloaded page's own question waits (#2671)", async () => {
    // Each reply asks first: a model call that ends with the person's message.
    const chat = (body: Record<string, unknown>) =>
      (body.messages as { role: string }[]).at(-1)?.role === "user"
        ? sse(toolCall("askPerson", QUESTION), finished("tool_calls"))
        : sse({ choices: [{ delta: { content: "Done." } }] }, finished("stop"));
    const { service, events, cancelled } = await ready({ chat });
    const ended = await service.send(SESSION, "Make it look more professional", {});
    if (ended.status !== "sending") throw new Error("not sent");
    await until(() => expect(events.at(-1)?.type).toBe("question"));
    // The window reloads, with the question still asked.
    service.endAll();
    expect(cancelled.count).toBe(1);
    await until(() => expect(events.at(-1)).toMatchObject({ type: "reply-done", stop: "stopped" }));
    expect((await service.conversation(SESSION))[0]).toMatchObject({
      state: "done",
      stop: "stopped",
    });

    const asked = await service.send(SESSION, "Make it look more professional", {});
    if (asked.status !== "sending") throw new Error("not sent");
    await until(() =>
      expect(events.at(-1)).toMatchObject({ type: "question", replyId: asked.replyId }),
    );
    expect(await service.answer(SESSION, ended.replyId, "call-1", { answer: "Bold" })).toEqual({
      status: "not-asked",
    });
    expect(await service.answer(SESSION, asked.replyId, "call-1", { answer: "Bold" })).toEqual({
      status: "answered",
    });
    await until(() => expect(events.at(-1)).toMatchObject({ type: "reply-done", stop: "end" }));
  });
});

describe("what to ask next (5.17, OL-2)", () => {
  it("sends a changing reply's suggestions with its end, and keeps them in the turn", async () => {
    const NEXT = ["Add our opening hours", "Make the welcome friendlier"];
    let calls = 0;
    const { service, events } = await ready({
      chat: () => {
        calls += 1;
        return calls === 1
          ? sse(toolCall("editText", { nodeId: "hero" }), finished("tool_calls"))
          : sse(
              { choices: [{ delta: { content: "Done." } }] },
              toolCall("suggestNext", { suggestions: NEXT }),
              finished("tool_calls"),
            );
      },
      tools: {
        editText: () => ({
          status: "done",
          label: "AI (Assistant): Edited Hero text",
          entryId: "h1",
          target: { pageId: "home", nodeId: "hero" },
        }),
      },
    });

    const sent = await service.send(SESSION, "Say Fresh bread", {});
    if (sent.status !== "sending") throw new Error("not sent");
    await until(() => expect(events.at(-1)?.type).toBe("reply-done"));
    expect(events.at(-1)).toMatchObject({ stop: "end", suggestions: NEXT });
    expect(calls).toBe(2);
    const [turn] = await service.conversation(SESSION);
    expect(turn).toMatchObject({ reply: "Done.", suggestions: NEXT });
  });

  it("sends none with a reply that changed nothing", async () => {
    const { service, events } = await ready({
      chat: () =>
        sse(
          { choices: [{ delta: { content: "It already says that." } }] },
          toolCall("suggestNext", { suggestions: ["One", "Two"] }),
          finished("tool_calls"),
        ),
    });
    await service.send(SESSION, "Say Fresh bread", {});
    await until(() => expect(events.at(-1)?.type).toBe("reply-done"));
    expect(events.at(-1)).not.toHaveProperty("suggestions");
    const [turn] = await service.conversation(SESSION);
    expect(turn).not.toHaveProperty("suggestions");
  });
});
