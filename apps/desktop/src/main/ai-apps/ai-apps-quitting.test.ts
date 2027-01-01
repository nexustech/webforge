import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mcpChannels } from "../../shared/ipc/mcp.js";
import { closeThenExit } from "../app-lifecycle.js";
import {
  createCredentialStore,
  type FileCredentialStore,
  mcpCredentialKey,
} from "../credential-store.js";
import { reversingCipher } from "../credential-store.test-helper.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import { createJsonStore } from "../json-store.js";
import { aiAppsFileSchema, createAiApps, NO_AI_APPS } from "./ai-apps.js";
import { aiAppsFeature } from "./ai-apps-feature.js";

const tempDir = tempDirFactory("webforge-ai-apps-quitting-");
const PROJECT = "4b3c2d1e-0f9a-4b8c-8d7e-6f5a4b3c2d1e";

const fileIn = (dir: string) =>
  createJsonStore(join(dir, "ai-apps.json"), aiAppsFileSchema, {
    empty: NO_AI_APPS,
    onDamaged: "move-aside",
  });
const credentialsIn = (dir: string) =>
  createCredentialStore(join(dir, "credentials.json"), reversingCipher());

/** The apps a fresh start lists in `dir`. */
const listedIn = async (dir: string) =>
  (await createAiApps(fileIn(dir), credentialsIn(dir)).list()).map((app) => app.name);

/** AI apps as the app has them, on real files in `dir`, and the app's own quitting. */
function started(
  dir: string,
  wrap: (store: FileCredentialStore) => FileCredentialStore = (store) => store,
) {
  const fake = fakeIpc();
  const feature = aiAppsFeature({
    userData: dir,
    packaged: true,
    bridgeFile: join(dir, "bridge.mjs"),
    info: { name: "Webforge", version: "1.0.0" },
    window: () => undefined,
    site: {
      staleReason: () => undefined,
      current: () => ({ sessionId: "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d" }),
      projectId: () => PROJECT,
    },
    codeSent: () => undefined,
    credentials: wrap(credentialsIn(dir)),
    templates: () => [],
    versions: { saveVersionBefore: async () => ({ status: "skipped" }) },
    shell: () => ({ openPath: vi.fn(), showItemInFolder: vi.fn(), openExternal: vi.fn() }),
  });
  feature.register?.(fake.ipc, trustedSender);
  const exit = vi.fn();
  return {
    invoke: fake.invoke,
    exit,
    quit: () =>
      closeThenExit({
        close: async () => undefined,
        features: [{ name: "aiApps", feature }],
        releaseLock: () => undefined,
        exit,
      }),
  };
}

/** A folder with Claude Desktop paired, and its id. */
async function paired() {
  const dir = tempDir();
  const apps = createAiApps(fileIn(dir), credentialsIn(dir));
  const pairing = await apps.add("Claude", "claude");
  if (pairing.status !== "paired") throw new Error("not paired");
  await apps.upgrade();
  return { dir, id: pairing.app.id };
}

const aMoment = () => new Promise((resolve) => setTimeout(resolve, 50));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("quitting waits for the whole of a change to AI apps (#2999)", () => {
  it("removes an app from the list and the credential store, however slow the second is", async () => {
    const { dir, id } = await paired();
    const held = Promise.withResolvers<void>();
    const deleting = Promise.withResolvers<void>();
    const app = started(dir, (store) => ({
      ...store,
      delete: async (key) => {
        deleting.resolve();
        await held.promise;
        await store.delete(key);
      },
    }));

    const removed = app.invoke(mcpChannels.remove, id);
    const quitting = app.quit();
    await deleting.promise;
    await aMoment();
    expect(app.exit).not.toHaveBeenCalled();
    held.resolve();
    await quitting;

    expect(app.exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(await listedIn(dir)).toEqual([]);
    expect(await credentialsIn(dir).has(mcpCredentialKey(id))).toBe(false);
    await removed;
  });

  it("keeps an app whole when it's added as the app quits: its proof, then its place in the list", async () => {
    const dir = tempDir();
    const held = Promise.withResolvers<void>();
    const setting = Promise.withResolvers<void>();
    const apps = createAiApps(fileIn(dir), {
      ...credentialsIn(dir),
      set: async (key, secret) => {
        setting.resolve();
        await held.promise;
        await credentialsIn(dir).set(key, secret);
      },
    });
    const adding = apps.add("Claude", "claude");
    await setting.promise;
    const idle = vi.fn();
    const waited = apps.idle().then(idle);
    await aMoment();
    expect(idle).not.toHaveBeenCalled();

    held.resolve();
    await waited;

    expect(await listedIn(dir)).toEqual(["Claude"]);
    await adding;
  });

  it("keeps a tick, a first connection and a moved address asked for just before, in one go", async () => {
    const { dir, id } = await paired();
    const apps = createAiApps(fileIn(dir), credentialsIn(dir));
    void apps.setUnasked(id, PROJECT, true);
    void apps.connected(id);
    void apps.movedTo(50_002);

    await apps.idle();

    const saved = aiAppsFileSchema.parse(
      JSON.parse(readFileSync(join(dir, "ai-apps.json"), "utf8")),
    );
    expect(saved).toMatchObject({ port: 50_002, moved: true });
    expect(saved.apps[0]?.claimedAt).not.toBeNull();
    expect(JSON.stringify(saved)).toContain(PROJECT);
  });

  it("isn't held up by the tidy-up waiting for the keychain", async () => {
    const dir = tempDir();
    await fileIn(dir).update((current) => ({
      ...current,
      apps: [
        {
          id: "3f4a5b6c-7d8e-4f9a-8b1c-2d3e4f5a6b7c",
          name: "Claude",
          kind: "claude",
          pairedAt: 1,
          claimedAt: null,
        },
      ],
    }));
    const reading = vi.fn(() => new Promise<never>(() => undefined));
    const app = started(dir, (store) => ({ ...store, get: reading, has: reading }));
    await vi.waitFor(() => expect(reading).toHaveBeenCalled());

    await app.quit();

    expect(app.exit).toHaveBeenCalledOnce();
  });

  it("exits after quitting's own 10 s when a change never ends", async () => {
    const { dir, id } = await paired();
    const deleting = Promise.withResolvers<void>();
    const app = started(dir, (store) => ({
      ...store,
      delete: () => {
        deleting.resolve();
        return new Promise(() => undefined);
      },
    }));
    void app.invoke(mcpChannels.remove, id);
    await deleting.promise;
    vi.useFakeTimers();
    try {
      void app.quit();
      await vi.advanceTimersByTimeAsync(9_900);
      expect(app.exit).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(200);
      expect(app.exit).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
    expect(await listedIn(dir)).toEqual([]);
  });

  it("has nothing to wait for before it's started", async () => {
    const dir = tempDir();
    expect(existsSync(join(dir, "ai-apps.json"))).toBe(false);
    await started(dir).quit();
    expect(existsSync(join(dir, "ai-apps.json"))).toBe(false);
  });
});
