import { join } from "node:path";
import { type PublishDestination, sha256HexSchema, websiteOf } from "@webforge/model";
import { sha256 } from "@webforge/storage/hash";
import { z } from "zod";
import { createJsonStore, type JsonStoreFiles } from "../json-store.js";
import { logFailure } from "../log.js";

/**
 * The publishes this computer started and never heard the end of (#3178, #3233), in the app's user
 * data and never in the site's file, which travels to computers that couldn't ask. Ids, times and a
 * web host's website as a hash only: no name, address, content or sign-in. Each is written just before the website may change, and
 * goes once it's known what became of it.
 */

/** How long one is kept: a sign-in that's gone may come back, but not for ever. */
const KEPT_MS = 30 * 24 * 60 * 60_000;

/** The most kept, the oldest going first. */
const MAX_KEPT = 100;

const where = {
  projectId: z.uuid(),
  destinationId: z.uuid(),
  sentAt: z.iso.datetime(),
};

const unsettledSchema = z.discriminatedUnion("to", [
  /**
   * Netlify may make `deployId` live by itself. `how`: `publish` saved the version `versionId` as it
   * was sent, a `republish` sent a version saved before, and a `restore` sent nothing, as Netlify
   * still had the deploy.
   */
  z.strictObject({
    to: z.literal("netlify"),
    ...where,
    siteId: z.string().min(1).max(200),
    deployId: z.string().min(1).max(200),
    how: z.enum(["publish", "republish", "restore"]),
    versionId: z.uuid().optional(),
  }),
  /** A web host's files were changing. `website`: which ({@link websiteHash}). */
  z.strictObject({
    to: z.literal("web-host"),
    ...where,
    website: sha256HexSchema,
    republished: z.literal(true).optional(),
  }),
]);

/** A publish nobody has heard the end of. */
export type UnsettledPublish = z.infer<typeof unsettledSchema>;

/** One to Netlify, which can be asked about. */
export type UnsettledDeploy = Extract<UnsettledPublish, { to: "netlify" }>;

const fileSchema = z.strictObject({ version: z.literal(1), publishes: z.array(unsettledSchema) });

/** What tells one from another: each Netlify deploy, and the last publish to each web host. */
export type UnsettledKey = string;

/** See {@link UnsettledKey}. */
export const unsettledKey = (publish: UnsettledPublish): UnsettledKey =>
  publish.to === "netlify"
    ? `${publish.projectId}/${publish.destinationId}/${publish.deployId}`
    : webHostKey(publish.projectId, publish.destinationId);

/** The key of a web host's: a newer publish there takes the older one's place. */
export const webHostKey = (projectId: string, destinationId: string): UnsettledKey =>
  `${projectId}/${destinationId}`;

/**
 * Which website `destination` is, as a SHA-256: a destination edited since to go elsewhere is another
 * website, and the record says nothing of either by itself.
 */
export const websiteHash = (destination: PublishDestination): string =>
  sha256(websiteOf(destination));

/** What {@link createUnsettledPublishes} gives. */
export type UnsettledPublishes = {
  /** Whether there is none for any site, or they can't be read. */
  isEmpty(): Promise<boolean>;
  /** Those of the site `projectId`, oldest first; none when they can't be read. */
  of(projectId: string): Promise<readonly UnsettledPublish[]>;
  /** Keeps `publish`, in place of one with its key. */
  add(publish: UnsettledPublish): Promise<void>;
  /** Forgets the one with `key`, if there is one. */
  drop(key: UnsettledKey): Promise<void>;
  /** Resolves once every write asked so far is done: before the app exits. */
  idle(): Promise<void>;
};

/**
 * The record, in `unsettled-publishes.json` in `dir`. A damaged file is read as empty. A failure to
 * read or write it is logged, never thrown: the publish goes on without it.
 */
export function createUnsettledPublishes(options: {
  readonly dir: string;
  readonly now?: () => Date;
  readonly files?: JsonStoreFiles;
}): UnsettledPublishes {
  const now = options.now ?? (() => new Date());
  const store = createJsonStore(join(options.dir, "unsettled-publishes.json"), fileSchema, {
    empty: { version: 1, publishes: [] },
    onDamaged: "reset",
    ...(options.files === undefined ? {} : { files: options.files }),
  });
  const current = (publishes: readonly UnsettledPublish[]) =>
    publishes.filter(({ sentAt }) => now().getTime() - Date.parse(sentAt) < KEPT_MS);

  const change = async (to: (publishes: readonly UnsettledPublish[]) => UnsettledPublish[]) => {
    try {
      await store.update((file) => {
        const next = to(current(file.publishes)).slice(-MAX_KEPT);
        const same =
          next.length === file.publishes.length &&
          next.every((one, at) => one === file.publishes[at]);
        return same ? undefined : { version: 1, publishes: next };
      });
    } catch (error) {
      logFailure("Webforge could not write which publishes are unsettled", error);
    }
  };

  const read = async () => {
    try {
      return current((await store.read()).publishes);
    } catch (error) {
      logFailure("Webforge could not read which publishes are unsettled", error);
      return [];
    }
  };

  return {
    isEmpty: async () => (await read()).length === 0,
    of: async (projectId) => (await read()).filter((publish) => publish.projectId === projectId),
    add: (publish) => {
      const key = unsettledKey(publish);
      return change((all) => [...all.filter((one) => unsettledKey(one) !== key), publish]);
    },
    drop: (key) => change((all) => all.filter((one) => unsettledKey(one) !== key)),
    idle: () => store.idle(),
  };
}
