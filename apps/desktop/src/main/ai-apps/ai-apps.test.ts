import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UNLISTED_APP_ID } from "../../shared/ipc/ai.js";
import {
  createCredentialStore,
  type FileCredentialStore,
  mcpCredentialKey,
} from "../credential-store.js";
import { reversingCipher } from "../credential-store.test-helper.js";
import { createJsonStore } from "../json-store.js";
import { setLogSink } from "../log.js";
import {
  type AiApps,
  type AppKind,
  aiAppsFileSchema,
  cleanAppName,
  createAiApps,
  type NewPairing,
  NO_AI_APPS,
  type PairedApp,
  UNASKED_SITES_MAX,
} from "./ai-apps.js";

const tempDir = tempDirFactory("webforge-ai-apps-");

/** `name` paired as `kind`, as it must be. */
async function pair(
  apps: Pick<AiApps, "add">,
  name: string,
  kind: AppKind = "other",
): Promise<NewPairing> {
  const pairing = await apps.add(name, kind);
  if (pairing.status !== "paired") throw new Error(`not paired: ${pairing.status}`);
  return pairing;
}

/** The apps file and the credential store in a new folder. */
function storesIn(dir: string) {
  return {
    file: createJsonStore(join(dir, "ai-apps.json"), aiAppsFileSchema, {
      empty: NO_AI_APPS,
      onDamaged: "move-aside",
    }),
    credentials: createCredentialStore(join(dir, "credentials.json"), reversingCipher()),
  };
}

/** The paired apps in a new folder, at a time the test moves on. */
function setUp() {
  const dir = tempDir();
  let time = 1_000_000;
  const { file, credentials } = storesIn(dir);
  const apps = createAiApps(file, credentials, () => time);
  return {
    dir,
    file,
    apps,
    credentials,
    later: (ms: number) => {
      time += ms;
    },
  };
}

/** The apps file in `dir`, as it's saved. */
const savedIn = (dir: string) =>
  aiAppsFileSchema.parse(JSON.parse(readFileSync(join(dir, "ai-apps.json"), "utf8")));

describe("paired AI apps (4.9, ADR 0021)", () => {
  it("pairs Claude Desktop with a proof of 256 bits, and no key", async () => {
    const { dir, apps, credentials } = setUp();

    const pairing = await pair(apps, "  Claude\n Desktop ", "claude");

    expect(pairing.app).toMatchObject({ name: "Claude Desktop", claimedAt: null });
    expect(Object.keys(pairing).sort()).toEqual(["app", "proof", "status"]);
    expect(Buffer.from(pairing.proof ?? "", "base64url")).toHaveLength(32);
    expect(JSON.parse((await credentials.get(mcpCredentialKey(pairing.app.id))) ?? "")).toEqual({
      proof: pairing.proof,
    });
    expect(readFileSync(join(dir, "ai-apps.json"), "utf8")).not.toContain(pairing.proof);
    expect(await apps.list()).toEqual([pairing.app]);
    expect(await apps.proofOf(pairing.app.id)).toBe(pairing.proof);
  });

  it("pairs an app that connects directly with no proof, keeping nothing in the credential store", async () => {
    const { apps, credentials } = setUp();

    const { app, proof } = await pair(apps, "Cursor", "other");

    expect(proof).toBeNull();
    expect(await credentials.get(mcpCredentialKey(app.id))).toBeNull();
    expect(await apps.proofOf(app.id)).toBeNull();
  });

  it("finds a paired app by its id, and no other", async () => {
    const { apps } = setUp();
    const claude = await pair(apps, "Claude");
    const cursor = await pair(apps, "Cursor");

    expect(await apps.find(claude.app.id)).toEqual({ id: claude.app.id, name: "Claude" });
    expect(await apps.find(cursor.app.id)).toEqual({ id: cursor.app.id, name: "Cursor" });
    expect(await apps.find(randomUUID())).toBeUndefined();
  });

  it("keeps a pairing that hasn't connected, however long it waits (#2651)", async () => {
    const { apps, later } = setUp();
    const { app } = await pair(apps, "Cursor");

    later(6 * 60_000);
    expect(await apps.list()).toEqual([app]);
    expect(await apps.find(app.id)).toEqual({ id: app.id, name: "Cursor" });

    later(54 * 60_000);
    expect(await apps.list()).toEqual([app]);
    expect(await apps.find(app.id)).toEqual({ id: app.id, name: "Cursor" });
  });

  it("claims a pairing on its first connection, and only then", async () => {
    const { dir, apps, later } = setUp();
    const { app } = await pair(apps, "Cursor");
    const other = await pair(apps, "Claude");

    later(1_000);
    await apps.connected(app.id);
    later(1_000);
    await apps.connected(app.id);

    const claimedAt = (await apps.list()).map((each) => each.claimedAt);
    expect(claimedAt).toEqual([1_001_000, null]);
    expect(savedIn(dir).apps.map((each) => each.claimedAt)).toEqual([1_001_000, null]);
    expect(other.app.claimedAt).toBeNull();
  });

  it("does nothing for a connection of an app that isn't listed", async () => {
    const { apps } = setUp();
    const { app } = await pair(apps, "Cursor");

    await apps.connected(randomUUID());

    expect(await apps.list()).toEqual([app]);
  });

  it("writes nothing for a connection of an app already claimed", async () => {
    const { file, apps } = setUp();
    const update = vi.spyOn(file, "update");
    const { app } = await pair(apps, "Cursor");
    await apps.connected(app.id);
    update.mockClear();

    await apps.connected(app.id);

    expect(update).not.toHaveBeenCalled();
  });

  it("changes nothing for an Unlisted AI app's connection", async () => {
    const { apps, cursor } = await pairedWithKeys();
    await apps.upgrade();
    const before = await apps.list();

    await apps.connected(UNLISTED_APP_ID);

    expect(await apps.list()).toEqual(before);
    expect(before.find((app) => app.id === cursor.id)?.addedWithKey).toBe(true);
  });

  it("cuts off a removed app, its secrets with it", async () => {
    const { apps, credentials } = setUp();
    const { app } = await pair(apps, "Claude", "claude");

    await apps.remove(app.id);

    expect(await apps.find(app.id)).toBeUndefined();
    expect(await apps.list()).toEqual([]);
    expect(await credentials.get(mcpCredentialKey(app.id))).toBeNull();
    expect(await apps.proofOf(app.id)).toBeNull();
  });

  it("gives an app added again a new id, and forgets the old one", async () => {
    const { apps } = setUp();
    const first = await pair(apps, "Cursor");
    await apps.remove(first.app.id);

    const again = await pair(apps, "Cursor");

    expect(again.app.id).not.toBe(first.app.id);
    expect(await apps.find(again.app.id)).toEqual({ id: again.app.id, name: "Cursor" });
    expect(await apps.find(first.app.id)).toBeUndefined();
  });

  it("remembers the port it was given", async () => {
    const { apps } = setUp();
    expect(await apps.port()).toBeNull();

    await apps.setPort(51_234);

    expect(await apps.port()).toBe(51_234);
  });

  it("refuses a name another paired app has, whatever its case, so each app's changes are its own", async () => {
    const { apps } = setUp();
    await pair(apps, "Claude");

    expect(await apps.add(" claude ", "other")).toEqual({ status: "name-taken" });
    expect((await pair(apps, "Claude Code")).app.name).toBe("Claude Code");
    expect((await apps.list()).map((app) => app.name)).toEqual(["Claude", "Claude Code"]);
  });

  it("cleans a name to one line without control characters, and refuses an empty one", async () => {
    expect(cleanAppName("Claude\u0000\u202e Code\r\n")).toBe("Claude Code");
    expect(cleanAppName("x".repeat(200))).toHaveLength(80);
    expect(await setUp().apps.add(" \n ", "other")).toEqual({ status: "name-empty" });
  });
});

/** An app paired before AIA-19, as its build kept it. */
const pairedBefore = (name: string, kind: AppKind): PairedApp => ({
  id: randomUUID(),
  name,
  kind,
  pairedAt: 1_000,
  claimedAt: 2_000,
});

/** What a build before AIA-19 kept of an app in the credential store: its key's hash and its proof. */
const oldSecret = (proof: string) => JSON.stringify({ keyHash: "h".repeat(43), proof });

/**
 * A folder holding what a build before AIA-19 kept: Claude Desktop and Cursor, each with its key's
 * hash, and `credentials` wrapping the store as a test needs.
 */
async function pairedWithKeys(
  wrap: (store: FileCredentialStore) => FileCredentialStore = (s) => s,
) {
  const dir = tempDir();
  const { file, credentials } = storesIn(dir);
  const claude = pairedBefore("Claude", "claude");
  const cursor = pairedBefore("Cursor", "other");
  await file.update((current) => ({ ...current, apps: [claude, cursor] }));
  await credentials.set(mcpCredentialKey(claude.id), oldSecret("p".repeat(43)));
  await credentials.set(mcpCredentialKey(cursor.id), oldSecret("q".repeat(43)));
  const apps = createAiApps(file, wrap(credentials), () => 5_000);
  return { dir, file, credentials, apps, claude, cursor };
}

describe("the pairings made with a key, brought up to date (AIA-19, #2653)", () => {
  it("keeps Claude Desktop's proof without its key's hash", async () => {
    const { apps, credentials, claude } = await pairedWithKeys();

    await apps.upgrade();

    expect(JSON.parse((await credentials.get(mcpCredentialKey(claude.id))) ?? "")).toEqual({
      proof: "p".repeat(43),
    });
    expect(await apps.proofOf(claude.id)).toBe("p".repeat(43));
    expect((await apps.list()).find((app) => app.id === claude.id)?.addedWithKey).toBeUndefined();
  });

  it("keeps nothing of an app that connects directly, and marks it added with a key", async () => {
    const { apps, credentials, cursor } = await pairedWithKeys();

    await apps.upgrade();

    expect(await credentials.get(mcpCredentialKey(cursor.id))).toBeNull();
    expect((await apps.list()).find((app) => app.id === cursor.id)).toEqual({
      ...cursor,
      addedWithKey: true,
    });
  });

  it("drops the mark once the app connects at its own address, keeping its claim (#2665)", async () => {
    const { dir, apps, cursor } = await pairedWithKeys();
    await apps.upgrade();

    await apps.connected(cursor.id);

    expect((await apps.list()).find((app) => app.id === cursor.id)).toEqual(cursor);
    expect(savedIn(dir).apps.find((app) => app.id === cursor.id)).toEqual(cursor);
  });

  it("claims a marked app that never connected and drops its mark in one write (#2665)", async () => {
    const dir = tempDir();
    const { file, credentials } = storesIn(dir);
    const marked = {
      ...pairedBefore("Cursor", "other"),
      claimedAt: null,
      addedWithKey: true as const,
    };
    await file.update((current) => ({ ...current, apps: [marked] }));
    const update = vi.spyOn(file, "update");
    const apps = createAiApps(file, credentials, () => 5_000);

    await apps.connected(marked.id);

    const { addedWithKey: _mark, ...claimed } = marked;
    expect(await apps.list()).toEqual([{ ...claimed, claimedAt: 5_000 }]);
    expect(update).toHaveBeenCalledOnce();
  });

  it("writes nothing back for Claude Desktop removed while its secret is read", async () => {
    let removing: (() => Promise<void>) | undefined;
    const { apps, credentials, claude } = await pairedWithKeys((store) => ({
      ...store,
      get: async (key) => {
        const stored = await store.get(key);
        const remove = removing;
        removing = undefined;
        await remove?.();
        return stored;
      },
    }));
    removing = () => apps.remove(claude.id);

    await apps.upgrade();

    expect((await apps.list()).map((app) => app.id)).not.toContain(claude.id);
    expect(await credentials.has(mcpCredentialKey(claude.id))).toBe(false);
  });

  it("records that no key is left, so a later start reads none", async () => {
    const { dir, file, credentials, apps } = await pairedWithKeys();

    await apps.upgrade();
    expect(savedIn(dir).keyless).toBe(true);

    const touched: string[] = [];
    const watched: FileCredentialStore = {
      get: async (key) => {
        touched.push(`get ${key}`);
        return credentials.get(key);
      },
      has: async (key) => {
        touched.push(`has ${key}`);
        return credentials.has(key);
      },
      names: async (prefix) => {
        touched.push(`names ${prefix}`);
        return credentials.names(prefix);
      },
      set: async (key, secret) => {
        touched.push(`set ${key}`);
        return credentials.set(key, secret);
      },
      delete: async (key) => {
        touched.push(`delete ${key}`);
        return credentials.delete(key);
      },
    };
    await createAiApps(file, watched, () => 6_000).upgrade();

    expect(touched).toEqual([]);
  });

  it("upgrades the others when one can't be rewritten, leaving it and not recording that none is left", async () => {
    const failing = (store: FileCredentialStore): FileCredentialStore => ({
      ...store,
      set: async (key, secret) => {
        if (key.startsWith("mcp/")) throw new Error("The keychain is locked");
        return store.set(key, secret);
      },
    });
    const { dir, credentials, apps, claude, cursor } = await pairedWithKeys(failing);

    await expect(apps.upgrade()).resolves.toBeUndefined();

    // Claude Desktop's rewrite threw: its old secret is left for the next start.
    expect(await credentials.get(mcpCredentialKey(claude.id))).toBe(oldSecret("p".repeat(43)));
    expect(await credentials.get(mcpCredentialKey(cursor.id))).toBeNull();
    expect((await apps.list()).find((app) => app.id === cursor.id)?.addedWithKey).toBe(true);
    expect(savedIn(dir).keyless).toBeUndefined();
  });

  it("waits for the next start for a Claude Desktop secret it can't read, and marks a direct app whose key it can't read", async () => {
    const unread = (store: FileCredentialStore): FileCredentialStore => ({
      ...store,
      get: async () => null,
    });
    const { dir, file, credentials, apps, claude, cursor } = await pairedWithKeys(unread);

    await apps.upgrade();

    // Claude Desktop always has a proof, so an unread one is tried again. The direct app's entry is
    // a key's leftover, read or not: deleted unread, and the app marked added with a key.
    expect(savedIn(dir).keyless).toBeUndefined();
    expect(await credentials.get(mcpCredentialKey(claude.id))).toBe(oldSecret("p".repeat(43)));
    expect(await credentials.has(mcpCredentialKey(cursor.id))).toBe(false);
    expect((await apps.list()).find((app) => app.id === cursor.id)?.addedWithKey).toBe(true);

    await createAiApps(file, credentials, () => 6_000).upgrade();
    expect(savedIn(dir).keyless).toBe(true);
    expect(JSON.parse((await credentials.get(mcpCredentialKey(claude.id))) ?? "")).toEqual({
      proof: "p".repeat(43),
    });
  });

  it("resolves when the apps file can't be read", async () => {
    const dir = tempDir();
    const { credentials } = storesIn(dir);
    const apps = createAiApps(
      {
        read: async () => {
          throw new Error("The disk is gone");
        },
        look: async () => {
          throw new Error("The disk is gone");
        },
        update: async () => {
          throw new Error("The disk is gone");
        },
        idle: async () => undefined,
      },
      credentials,
    );

    await expect(apps.upgrade()).resolves.toBeUndefined();
  });
});

describe("the paired apps under a flood of requests (S28, #794)", () => {
  it("reads the apps file once, keeping it in memory, and writes every change through", async () => {
    const dir = tempDir();
    const { file: store, credentials } = storesIn(dir);
    let reads = 0;
    const counted = {
      ...store,
      look: async () => {
        reads += 1;
        return store.look();
      },
    };
    const apps = createAiApps(counted, credentials, Date.now);
    const { app } = await pair(apps, "Cursor");

    for (let n = 0; n < 50; n++) await apps.find(randomUUID());
    expect(await apps.find(app.id)).toMatchObject({ name: "Cursor" });
    await apps.connected(app.id);

    expect(reads).toBe(1);
    // What's kept is what's written: the claim is in the file.
    expect(savedIn(dir).apps[0]?.claimedAt).not.toBeNull();
  });
});

describe("an app working without asking, by site (UA-9, #2659)", () => {
  const ROSA = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  const MARCO = "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b";
  const sitesOf = async (apps: AiApps, id: string) =>
    (await apps.list()).find((each) => each.id === id)?.unaskedSites;

  it("keeps a tick per app and per site, until it's unticked", async () => {
    const { apps } = setUp();
    const { app } = await pair(apps, "Cursor");
    const other = await pair(apps, "Claude", "claude");

    await apps.setUnasked(app.id, ROSA, true);
    await apps.setUnasked(app.id, MARCO, true);
    await apps.setUnasked(app.id, ROSA, true);
    // Ticked again, it stays where it was.
    expect(await sitesOf(apps, app.id)).toEqual([ROSA, MARCO]);
    expect(await sitesOf(apps, other.app.id)).toBeUndefined();

    await apps.setUnasked(app.id, MARCO, false);
    await apps.setUnasked(app.id, ROSA, false);
    expect(await sitesOf(apps, app.id)).toBeUndefined();
  });

  it("is kept across a restart, and goes with the app", async () => {
    const { dir, apps } = setUp();
    const { app } = await pair(apps, "Cursor");
    await apps.setUnasked(app.id, ROSA, true);

    const { file, credentials } = storesIn(dir);
    const restarted = createAiApps(file, credentials);
    expect(await sitesOf(restarted, app.id)).toEqual([ROSA]);

    await restarted.remove(app.id);
    expect(savedIn(dir).apps).toEqual([]);
  });

  it("does nothing for an app that isn't listed", async () => {
    const { dir, apps } = setUp();
    await pair(apps, "Cursor");

    await apps.setUnasked(randomUUID(), ROSA, true);

    expect(savedIn(dir).apps[0]).not.toHaveProperty("unaskedSites");
  });

  it("keeps a tick and a claim made at the same time, through the one queue", async () => {
    const { dir, apps } = setUp();
    const { app } = await pair(apps, "Cursor");

    await Promise.all([apps.setUnasked(app.id, ROSA, true), apps.connected(app.id)]);

    const [saved] = savedIn(dir).apps;
    expect(saved?.unaskedSites).toEqual([ROSA]);
    expect(saved?.claimedAt).not.toBeNull();
  });

  it("keeps the latest sites ticked, at most UNASKED_SITES_MAX", async () => {
    const { dir, file, apps } = setUp();
    const { app } = await pair(apps, "Cursor");
    const sites = Array.from({ length: UNASKED_SITES_MAX }, () => randomUUID());
    // Filled with one save, not one a site: 201 saves time out on a busy Windows machine (#2789).
    await file.update((current) => ({ ...current, apps: [{ ...app, unaskedSites: sites }] }));

    await apps.setUnasked(app.id, ROSA, true);

    const latest = [...sites.slice(1), ROSA];
    expect(await sitesOf(apps, app.id)).toEqual(latest);
    // A file with more is read as damaged at the next start, and every paired app is lost.
    expect(savedIn(dir).apps[0]?.unaskedSites).toEqual(latest);
  });
});

describe("the paired apps' file, damaged (#3165)", () => {
  const DAMAGED = '{ "version": 1, "enabled": true, "apps": [{ "name": "Rosa secret" ';
  afterEach(() => setLogSink());

  /** A folder whose apps file is damaged, and the apps as each start of Webforge has them. */
  function damagedFile() {
    const dir = tempDir();
    writeFileSync(join(dir, "ai-apps.json"), DAMAGED);
    const logged: string[] = [];
    setLogSink((_level, line) => logged.push(line));
    return {
      logged,
      start: () => {
        const { file, credentials } = storesIn(dir);
        return createAiApps(file, credentials);
      },
      kept: () => readFileSync(join(dir, "ai-apps.json"), "utf8"),
      aside: () => readdirSync(dir).filter((name) => name.startsWith("ai-apps.damaged-")),
    };
  }

  it("is left as it is by each start's tidy-up, and said at each, until it's seen", async () => {
    const { start, kept, aside, logged } = damagedFile();
    for (let time = 0; time < 2; time += 1) {
      const apps = start();
      await apps.upgrade();
      await apps.idle();
      expect(await apps.lost()).toBe(true);
      expect(await apps.list()).toEqual([]);
      expect(await apps.enabled()).toBe(false);
      expect(kept()).toBe(DAMAGED);
    }
    // Once a run, with nothing of the file or where it is.
    expect(logged).toHaveLength(2);
    expect(logged.join()).not.toMatch(/Rosa|ai-apps\.json|webforge-ai-apps/);

    const apps = start();
    // Seen twice, as two statuses can say it before the first is heard of: one file aside.
    await Promise.all([apps.seen("lost"), apps.seen("lost")]);
    expect(await apps.lost()).toBe(false);
    expect(aside()).toHaveLength(1);
    expect(await start().lost()).toBe(false);
  });

  it("isn't taken as seen by the moved notice, nor that by it", async () => {
    const { start, kept } = damagedFile();
    const apps = start();
    await apps.seen("moved");
    expect(await apps.lost()).toBe(true);
    expect(kept()).toBe(DAMAGED);

    await apps.movedTo(50_002);
    await apps.seen("lost");
    expect(await apps.moved()).toBe(true);
  });

  it("is set aside once by turning AI apps on or adding one before it's seen, and the change stays", async () => {
    const { start, aside } = damagedFile();
    const apps = start();
    await apps.setEnabled(true);
    await pair(apps, "Claude", "claude");
    await apps.seen("lost");

    expect(aside()).toHaveLength(1);
    expect(await start().enabled()).toBe(true);
    expect((await start().list()).map((app) => app.name)).toEqual(["Claude"]);
  });

  it("is said again when it couldn't be set aside", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "ai-apps.json"), DAMAGED);
    const { credentials } = storesIn(dir);
    const rename = vi.fn(async () => {
      throw Object.assign(new Error("no room"), { code: "ENOSPC" });
    });
    const file = createJsonStore(join(dir, "ai-apps.json"), aiAppsFileSchema, {
      empty: NO_AI_APPS,
      onDamaged: "move-aside",
      files: { ...fs, rename },
    });
    const apps = createAiApps(file, credentials);

    await expect(apps.seen("lost")).rejects.toThrow("no room");

    expect(await apps.lost()).toBe(true);
    expect(readFileSync(join(dir, "ai-apps.json"), "utf8")).toBe(DAMAGED);
  });

  it("isn't said of a missing or a whole file, and a locked one is an error", async () => {
    const { dir, apps } = setUp();
    expect(await apps.lost()).toBe(false);
    await pair(apps, "Claude", "claude");
    const again = storesIn(dir);
    expect(await createAiApps(again.file, again.credentials).lost()).toBe(false);

    const locked = createJsonStore(join(dir, "ai-apps.json"), aiAppsFileSchema, {
      empty: NO_AI_APPS,
      onDamaged: "move-aside",
      files: {
        ...fs,
        readFile: async () => {
          throw Object.assign(new Error("busy"), { code: "EBUSY" });
        },
      },
    });
    await expect(createAiApps(locked, again.credentials).lost()).rejects.toThrow("busy");
    expect((await createAiApps(storesIn(dir).file, again.credentials).list()).length).toBe(1);
  });
});

describe("a removal's order (#2999)", () => {
  it("leaves the app as it was when the list can't be written, its proof kept", async () => {
    const { file, credentials } = setUp();
    const app = (await pair(createAiApps(file, credentials), "Claude", "claude")).app;
    const apps = createAiApps(
      {
        ...file,
        update: async () => {
          throw new Error("disk");
        },
      },
      credentials,
    );

    await expect(apps.remove(app.id)).rejects.toThrow("disk");

    expect(await apps.proofOf(app.id)).not.toBeNull();
    expect((await apps.list()).map((each) => each.id)).toEqual([app.id]);
  });

  it("stays done when what the credential store kept can't be deleted", async () => {
    const { file, credentials } = setUp();
    const apps = createAiApps(file, {
      ...credentials,
      delete: async () => {
        throw new Error("keychain");
      },
    });
    const { app } = await pair(apps, "Claude", "claude");

    await apps.remove(app.id);

    expect(await apps.find(app.id)).toBeUndefined();
  });
});
