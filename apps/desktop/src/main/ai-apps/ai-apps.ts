import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { AI_CLIENT_IDS, type AiClientId, clientOf } from "../../shared/ai-clients/index.js";
import { type FileCredentialStore, mcpCredentialKey } from "../credential-store.js";
import type { JsonStore } from "../json-store.js";
import type { McpApp } from "./mcp-server.js";

/** The longest app name, as the AI contract takes it ("AI (‹app›): …"). */
const NAME_MAX = 80;

/** The most sites one app works without asking on; the longest ticked go first. */
export const UNASKED_SITES_MAX = 200;

/**
 * Which kind of app it is (`AI_CLIENTS`, #980), and so how it reaches Webforge: through a bridge
 * that checks it's Webforge before it sends anything, or directly, to whatever answers at the
 * address (ADR 0021).
 */
export type AppKind = AiClientId;

/** A paired AI app, as AI apps lists it. No app has a key (AIA-19, ADR 0021's amendment). */
export type PairedApp = {
  readonly id: string;
  /** The name the person gave it, cleaned. */
  readonly name: string;
  /** How it connects; left out by builds before #794, and then taken as `other`. */
  readonly kind?: AppKind;
  readonly pairedAt: number;
  /** When it first connected; `null` until then. A pairing waits for it as long as it's listed. */
  readonly claimedAt: number | null;
  /**
   * An app that connects directly, paired with a key before AIA-19 (#2653): its setup still sends
   * to the address without its id, so its requests come as *Unlisted AI app*, and its row says to
   * set it up with its own address. Set by {@link AiApps.upgrade}; dropped once it connects at its
   * own address (#2665), which only its row and its setup show.
   */
  readonly addedWithKey?: true;
  /**
   * The sites it works without asking on (UA-9, #2659), by project id, the latest ticked last: on
   * until the person unticks it. Kept here, never in the site's file, so a file can't let an app in
   * by itself, and a site's package or ZIP, which opens with an id of its own, never brings it.
   */
  readonly unaskedSites?: string[];
};

const pairedAppSchema = z.strictObject({
  id: z.uuid(),
  name: z.string().min(1).max(NAME_MAX),
  kind: z.enum(AI_CLIENT_IDS).exactOptional(),
  pairedAt: z.number().int().nonnegative(),
  claimedAt: z.number().int().nonnegative().nullable(),
  addedWithKey: z.literal(true).exactOptional(),
  unaskedSites: z.array(z.uuid()).max(UNASKED_SITES_MAX).exactOptional(),
});

/** The paired apps (`<userData>/ai-apps.json`), and the port they reach Webforge on. */
export const aiAppsFileSchema = z.strictObject({
  version: z.literal(1),
  apps: z.array(pairedAppSchema).max(50),
  /** Whether *AI apps* is on in Preferences: off by default, and then nothing listens. */
  enabled: z.boolean(),
  /** Drawn once, the first time AI apps is turned on (ADR 0021); `null` until then. */
  port: z.int().min(1024).max(65535).nullable(),
  /**
   * The remembered port was taken, and Webforge listens on another (S27, #794): kept until the
   * person has seen it in AI apps, so a warning shown once at start isn't lost.
   */
  moved: z.boolean().exactOptional(),
  /**
   * Every key kept from before AIA-19 is gone (#2653): set once {@link AiApps.upgrade} has
   * rewritten them all, so later starts don't read the keychain for them again.
   */
  keyless: z.literal(true).exactOptional(),
});

/** See {@link aiAppsFileSchema}. */
export type AiAppsFile = z.infer<typeof aiAppsFileSchema>;

/** An empty {@link AiAppsFile}. */
export const NO_AI_APPS: AiAppsFile = { version: 1, apps: [], enabled: false, port: null };

/**
 * What the credential store keeps of an app: the server proof its bridge checks Webforge by, for
 * an app whose kind checks it. A key's hash, kept before AIA-19, is read only to be removed.
 */
const secretSchema = z.strictObject({ proof: z.string(), keyHash: z.string().exactOptional() });
type Secret = z.infer<typeof secretSchema>;

/** The secret `stored` holds, or `null` if there's none or it isn't one. */
function secretFrom(stored: string | null): Secret | null {
  if (stored === null) return null;
  try {
    return secretSchema.parse(JSON.parse(stored));
  } catch {
    return null;
  }
}

/** A new pairing: the app, and the proof its bridge checks Webforge by, for a kind that has one. */
export type NewPairing = {
  readonly app: PairedApp;
  readonly proof: string | null;
};

/**
 * What pairing an app came to: paired, or refused for a name that's empty once cleaned, or one
 * another paired app has (compared without case). Each app's name is its own: its changes are
 * named by it in Undo History, and its limits go by it as the bridge keeps them (#744 review).
 */
export type Pairing =
  | ({ readonly status: "paired" } & NewPairing)
  | { readonly status: "name-empty" | "name-taken" };

/** The paired AI apps (4.9, ADR 0021 and its amendment, AIA-19). */
export type AiApps = {
  /** The paired apps. None lapses: a pairing waits until the person removes it (#2651). */
  list(): Promise<readonly PairedApp[]>;
  /** The paired app with id `id`, as the server names its requests; undefined if none is. */
  find(id: string): Promise<McpApp | undefined>;
  /**
   * Pairs an app named `name` (the person's name for it, cleaned), with a new id, and a new proof
   * for a kind whose bridge checks the server, unless the name is empty or another app's.
   */
  add(name: string, kind: AppKind): Promise<Pairing>;
  remove(id: string): Promise<void>;
  /**
   * App `id` has connected: its first connection claims its pairing, once. One added with a key
   * (`addedWithKey`) has been set up with its own address again, so it loses the mark (#2665).
   */
  connected(id: string): Promise<void>;
  /**
   * Lets app `id` work without asking on the site `projectId`, until this is called again with
   * `false` or the app is removed (UA-9, #2659). Nothing for an app that isn't listed. Rejects if
   * it couldn't be written: the setting is as it was.
   */
  setUnasked(id: string, projectId: string, on: boolean): Promise<void>;
  /**
   * Removes the apps that connect directly, and records that the port moved (S27): their address
   * is stale, so they have to be added again. Claude Desktop's bridge checked the server before it
   * sent anything, so it stays. Resolves to the ids removed.
   */
  movedFrom(): Promise<readonly string[]>;
  /** Whether the port moved since the person last saw AI apps. */
  moved(): Promise<boolean>;
  /** The person has seen that the port moved. */
  seenMoved(): Promise<void>;
  /**
   * Removes every key kept from before AIA-19 (#2653), once: a proof is kept without its key's
   * hash, and an app that connects directly keeps nothing, and is marked `addedWithKey`. An entry
   * that can't be read or rewritten is left for the next start. Never rejects: AI apps starts
   * whatever came of it.
   */
  upgrade(): Promise<void>;
  /** The server proof of app `id`, which its bridge checks (ADR 0021); `null` if none. */
  proofOf(id: string): Promise<string | null>;
  /** Whether *AI apps* is on. */
  enabled(): Promise<boolean>;
  setEnabled(enabled: boolean): Promise<void>;
  /** The remembered port, or `null` before the first time AI apps is on. */
  port(): Promise<number | null>;
  setPort(port: number): Promise<void>;
};

/** `name` as an app's name: one line, no control characters, trimmed, at most {@link NAME_MAX}. */
export function cleanAppName(name: string): string {
  return name
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, NAME_MAX)
    .trim();
}

/** 256 random bits, base64url: a proof. */
const secret = () => randomBytes(32).toString("base64url");

/**
 * `store`, read once and then kept in memory (S28, #794): every request and challenge looks up its
 * app, and a flood of them shouldn't queue behind the disk. Every change goes through here, so
 * what's kept is what's written.
 */
function cached(store: JsonStore<AiAppsFile>): JsonStore<AiAppsFile> {
  let kept: AiAppsFile | undefined;
  return {
    async read() {
      kept ??= await store.read();
      return kept;
    },
    async update(change) {
      try {
        await store.update((current) => {
          const next = change(current);
          kept = next ?? current;
          return next;
        });
      } catch (error) {
        // Not written: the next read goes to the file again.
        kept = undefined;
        throw error;
      }
    },
    idle: () => store.idle(),
  };
}

/** The paired apps in `store`, their proofs in `credentials`. */
export function createAiApps(
  store: JsonStore<AiAppsFile>,
  credentials: FileCredentialStore,
  now: () => number = Date.now,
): AiApps {
  const file = cached(store);
  /** Each app's secret, read once: the store decrypts on every read. */
  const secrets = new Map<string, Secret | null>();
  const secretOf = async (id: string) => {
    if (!secrets.has(id)) secrets.set(id, secretFrom(await credentials.get(mcpCredentialKey(id))));
    return secrets.get(id) ?? null;
  };

  const list = async () => (await file.read()).apps;

  const remove = async (id: string) => {
    secrets.delete(id);
    await credentials.delete(mcpCredentialKey(id));
    await file.update((current) =>
      current.apps.some((app) => app.id === id)
        ? { ...current, apps: current.apps.filter((app) => app.id !== id) }
        : undefined,
    );
  };

  /** Changes app `id` as `change` says, if it's still listed. */
  const change = (id: string, edit: (app: PairedApp) => PairedApp | undefined) =>
    file.update((current) => {
      let changed = false;
      const apps = current.apps.map((app) => {
        if (app.id !== id) return app;
        const next = edit(app);
        if (next === undefined) return app;
        changed = true;
        return next;
      });
      return changed ? { ...current, apps } : undefined;
    });

  /** One app's key removed (#2653): its proof kept without it, or nothing kept for a direct app. */
  const upgradeOne = async (app: PairedApp) => {
    const key = mcpCredentialKey(app.id);
    if (!clientOf(app.kind).verifiesServer) {
      // Only a build before AIA-19 kept anything for an app that connects directly: its key's
      // hash. Whether it can be read or not, the app was added with a key.
      if (!(await credentials.has(key))) return;
      await credentials.delete(key);
      secrets.delete(app.id);
      await change(app.id, (each) => ({ ...each, addedWithKey: true }));
      return;
    }
    const stored = await credentials.get(key);
    // `get` says the same for a secret it can't read now as for none. Claude Desktop always has its
    // proof, so one not read waits for the next start.
    if (stored === null) throw new Error("unread");
    const parsed = secretFrom(stored);
    // Not one this build can read, or already without a key: left as it is.
    if (parsed?.keyHash === undefined) return;
    const kept = { proof: parsed.proof };
    // Removed while its secret was read: nothing is written back for it.
    if (!(await list()).some((each) => each.id === app.id)) return;
    await credentials.set(key, JSON.stringify(kept));
    secrets.set(app.id, kept);
  };

  return {
    list,
    async find(id) {
      const app = (await list()).find((each) => each.id === id);
      return app === undefined ? undefined : { id: app.id, name: app.name };
    },
    async add(name, kind) {
      const cleaned = cleanAppName(name);
      if (cleaned === "") return { status: "name-empty" };
      const same = cleaned.toLocaleLowerCase();
      if ((await list()).some((app) => app.name.toLocaleLowerCase() === same)) {
        return { status: "name-taken" };
      }
      const app: PairedApp = {
        id: randomUUID(),
        name: cleaned,
        kind,
        pairedAt: now(),
        claimedAt: null,
      };
      // Only a bridge that checks the server has a proof to check it by.
      const proof = clientOf(kind).verifiesServer ? secret() : null;
      if (proof !== null) {
        await credentials.set(mcpCredentialKey(app.id), JSON.stringify({ proof }));
        secrets.set(app.id, { proof });
      }
      await file.update((current) => ({ ...current, apps: [...current.apps, app] }));
      return { status: "paired", app, proof };
    },
    remove,
    async connected(id) {
      // Looked up in memory first: an update goes to the disk, and every new session calls this.
      // Unclaimed, or marked as added with a key: only its own address names a direct app, the
      // one kind ever marked, so it has been set up with that address (#2665).
      const due = (each: PairedApp) => each.claimedAt === null || each.addedWithKey === true;
      const app = (await list()).find((each) => each.id === id);
      if (app === undefined || !due(app)) return;
      const at = now();
      // Claimed and unmarked in one write: the key is left out, as the schema refuses `undefined`.
      await change(id, (each) => {
        if (!due(each)) return undefined;
        const { addedWithKey: _mark, ...rest } = each;
        return { ...rest, claimedAt: each.claimedAt ?? at };
      });
    },
    async setUnasked(id, projectId, on) {
      // Through the one queue every change takes, as a claim or a removal does (#2653).
      await change(id, (app) => {
        const sites = app.unaskedSites ?? [];
        if (sites.includes(projectId) === on) return undefined;
        const others = sites.filter((each) => each !== projectId);
        const next = on ? [...others, projectId].slice(-UNASKED_SITES_MAX) : others;
        const { unaskedSites: _old, ...rest } = app;
        return next.length === 0 ? rest : { ...rest, unaskedSites: next };
      });
    },
    async movedFrom() {
      const direct = (await list()).filter((app) => !clientOf(app.kind).verifiesServer);
      for (const app of direct) await remove(app.id);
      await file.update((current) =>
        current.moved === true ? undefined : { ...current, moved: true },
      );
      return direct.map((app) => app.id);
    },
    async moved() {
      return (await file.read()).moved === true;
    },
    async seenMoved() {
      await file.update((current) => {
        if (current.moved !== true) return undefined;
        const { moved: _seen, ...rest } = current;
        return rest;
      });
    },
    async upgrade() {
      try {
        const current = await file.read();
        if (current.keyless === true) return;
        let left = false;
        for (const app of current.apps) {
          try {
            await upgradeOne(app);
          } catch {
            // The keychain couldn't be read or written: this one waits for the next start. Nothing
            // of it is logged.
            left = true;
          }
        }
        if (!left) {
          await file.update((latest) =>
            latest.keyless === true ? undefined : { ...latest, keyless: true },
          );
        }
      } catch {
        // The apps file couldn't be read or written: the next start tries again.
      }
    },
    async proofOf(id) {
      return (await secretOf(id))?.proof ?? null;
    },
    async enabled() {
      return (await file.read()).enabled;
    },
    async setEnabled(enabled) {
      await file.update((current) =>
        current.enabled === enabled ? undefined : { ...current, enabled },
      );
    },
    async port() {
      return (await file.read()).port;
    },
    async setPort(port) {
      await file.update((current) => (current.port === port ? undefined : { ...current, port }));
    },
  };
}
