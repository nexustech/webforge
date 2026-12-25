import { join } from "node:path";
import { runEachAsync } from "@webforge/errors";
import { sameJson } from "@webforge/model";
import { z } from "zod";
import {
  type AssistantEvent,
  type AssistantModel,
  type AssistantStatus,
  MONTHLY_LIMIT_DEFAULT_USD,
  modelPricesSchema,
} from "../../shared/ipc/assistant.js";
import { localDay } from "../../shared/local-day.js";
import type { AssistantService } from "../assistant-ipc.js";
import { createJsonStore, type JsonStoreFiles } from "../json-store.js";
import { logFailure, logFailures } from "../log.js";
import {
  type ConsentReach,
  keptProviderSchema,
  type ProviderOf,
  settingsOf,
} from "./assistant-providers.js";
import { preselected, unpriced } from "./models.js";

/**
 * The assistant's settings (#2004), kept in `assistant.json` in the app's user data with no
 * content: the provider and model, the limit, the month's spend, the app's consent and where it
 * was given for, and each site's yes by its project id (never in the site file). Never a key: those
 * are kept by `assistant-keys.ts`.
 */

/** The chosen model, with what Settings shows of it. */
const modelSchema = z.strictObject({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(200),
  maker: z.string().min(1).max(100).nullable(),
  tested: z.boolean(),
  zdr: z.boolean(),
  perReplyUsd: z.number().nonnegative().nullable(),
  pricey: z.boolean(),
  /** Kept since #2670: a file from before has none. */
  pricesUsd: modelPricesSchema.exactOptional(),
});

/** The reaches a consent can be given for in this version (§4). */
const REACHES = ["this-computer", "openrouter", "server"] as const;

/** `reach`, if it's one this version knows. */
const knownReach = (reach: string) => REACHES.find((each) => each === reach);

/** How many names `keysLeft` holds at most: far more than there are keys. */
const MAX_KEYS_LEFT = 20;
const keyLeftSchema = z.string().min(1).max(100);

/**
 * A provider or a consent's reach that only a newer version knows (6.37a) is kept as that version
 * wrote it, whatever else is written, so the file isn't reset for it: the limit, the month's spend
 * and the sites' answers stay. The assistant is off meanwhile ({@link covers}).
 */
const fileSchema = z.strictObject({
  version: z.literal(1),
  /** The app consent's wording the person agreed to; null before, or after *Turn off*. */
  consentVersion: z.int().positive().nullable(),
  /** Where it was given for: the wording names who receives what (§4). */
  consentReach: z
    .union([
      z.strictObject({ reach: z.enum(REACHES), host: z.string().min(1).max(300).optional() }),
      z
        .looseObject({ reach: z.string().min(1).max(100) })
        .refine(({ reach }) => knownReach(reach) === undefined),
    ])
    .nullable(),
  provider: keptProviderSchema,
  model: modelSchema.nullable(),
  limitUsd: z.number().min(1).max(1000),
  allowRetainingModels: z.boolean(),
  /** AIA-5's _Review before applying_ (6.9e): a reply's changes are held until applied. */
  reviewBeforeApplying: z.boolean().default(false),
  /** The spend of `month` (`2026-11`, in this computer's time zone), and whether 80% was said. */
  month: z.strictObject({
    key: z.string().regex(/^\d{4}-\d{2}$/),
    spentUsd: z.number().nonnegative(),
    warned: z.boolean(),
  }),
  /** Each site's yes or no, by its project id. */
  sites: z.record(z.uuid(), z.boolean()),
  /**
   * The names of the keys *Turn off* couldn't delete (#2755), never a key: Settings says so until
   * they're gone. Any name, as a newer version may leave one this one doesn't know. Left out when
   * there are none: a version from before it reads the file as damaged.
   */
  keysLeft: z.array(keyLeftSchema).max(MAX_KEYS_LEFT).exactOptional(),
});

export type AssistantFile = z.infer<typeof fileSchema>;

type KeptReach = AssistantFile["consentReach"];

/** Where the consent was given for, as the status gives it: a newer version's only as that. */
export const givenFor = (kept: KeptReach): AssistantStatus["consentReach"] => {
  if (kept === null) return null;
  const known = knownReach(kept.reach);
  if (known === undefined) return { reach: "newer-version" };
  return { reach: known, ...(typeof kept.host === "string" ? { host: kept.host } : {}) };
};

/**
 * Whether consent given for `given` covers requests going to `now` (§4): the same reach, and for
 * a named server the same host. Nothing leaves this computer for a local model, so any consent
 * covers that; a consent for a local model covers nothing that leaves it. One given in a newer
 * version for somewhere this one doesn't know covers nothing, and nothing covers such a place.
 */
export const covers = (given: KeptReach, now: ConsentReach) =>
  given !== null &&
  knownReach(given.reach) !== undefined &&
  knownReach(now.reach) !== undefined &&
  (now.reach === "this-computer" ||
    (given.reach === now.reach && (now.reach !== "server" || given.host === now.host)));

/** The keys *Turn off* couldn't delete, one only a newer version knows among them (#2865). */
export const keysLeftOf = (file: AssistantFile): readonly string[] => file.keysLeft ?? [];

/**
 * `file` with `names` as the keys left, the field left out when there are none. The credential
 * store may hold any name: one the schema wouldn't read back is left out, as it would have the
 * whole file taken for damaged.
 */
const withKeysLeft = (file: AssistantFile, names: readonly string[]): AssistantFile => {
  const { keysLeft: _before, ...rest } = file;
  const keysLeft = names
    .filter((name) => keyLeftSchema.safeParse(name).success)
    .slice(0, MAX_KEYS_LEFT);
  return keysLeft.length === 0 ? rest : { ...rest, keysLeft };
};

/** A calendar month's key in this computer's time zone: `2026-11`. */
const monthKey = (date: Date) => localDay(date).slice(0, 7);

/** The month's spend and limit, as the status gives them. */
export const monthOf = (file: AssistantFile): AssistantStatus["month"] => ({
  spentUsd: file.month.spentUsd,
  limitUsd: file.limitUsd,
  warned: file.month.warned,
  reached: file.month.spentUsd >= file.limitUsd,
});

/** A new file, in `date`'s month: OpenRouter, no model, no consent. */
export const emptyFile = (date: Date): AssistantFile => ({
  version: 1,
  consentVersion: null,
  consentReach: null,
  provider: { kind: "openrouter" },
  model: null,
  limitUsd: MONTHLY_LIMIT_DEFAULT_USD,
  allowRetainingModels: false,
  reviewBeforeApplying: false,
  month: { key: monthKey(date), spentUsd: 0, warned: false },
  sites: {},
});

/**
 * What a model list is for (#2532): the provider's whole settings, its kind and a local app's or
 * server's address (`baseUrl`: LM Studio on another port lists other models), and *Allow models
 * that may keep requests*, which decides which of OpenRouter's are listed. A list asked for one
 * is kept, and preselects, only while the settings are still for the same.
 */
export type ListFor = Pick<AssistantFile, "provider" | "allowRetainingModels">;

/** What a list asked now would be for. */
export const listFor = ({ provider, allowRetainingModels }: AssistantFile): ListFor => ({
  provider,
  allowRetainingModels,
});

/** What the settings ask of the keys: the models last listed, and letting keys go. */
export type KeysForSettings = {
  /**
   * The models last listed for the provider chosen now, for `update({ modelId })` to keep the
   * chosen one's details.
   */
  listed(): readonly AssistantModel[];
  /**
   * Runs `work` in the keys' turn: no key is kept while it runs (#2702). A change of provider and
   * turning off run in it, from reading the file to writing it, so a key checked meanwhile is kept
   * for what it was given for or not at all. Nothing in `work` awaits a call that takes the turn
   * (`setKey`, `signIn`, `update`, `setEnabled`): it would wait on itself (`in-turn.ts`).
   * Telling the window is done after it.
   */
  turn<T>(work: () => Promise<T>): Promise<T>;
  /**
   * The provider is about to change from `from` to `to`, in the turn: a key given for either's
   * address alone is deleted first, so it never goes to another address (#2533, #2702). Rejects
   * when the store can't delete it.
   */
  forgetKeysOf(from: AssistantFile["provider"], to: AssistantFile["provider"]): Promise<void>;
  /** The provider has just changed: the old one's list goes, at once (#2532). */
  leaving(): void;
  /**
   * *Turn off*, in the turn: ends any sign-in, then tries every kind's key and rejects with the
   * first failure. A key asked for before it is never kept after it (#2702).
   */
  forgetAll(): Promise<void>;
  /**
   * Delete Key, in the turn: tries `names` again, those *Turn off* left, and no key kept since;
   * rejects with the first failure (#2755). A sign-in under way goes on.
   */
  forgetLeft(names: readonly string[]): Promise<void>;
  /** The names the last {@link forgetAll} or {@link forgetLeft} couldn't delete, in the same turn. */
  undeleted(): readonly string[];
};

export type AssistantSettingsOptions = {
  readonly dir: string;
  readonly now: () => Date;
  readonly files?: JsonStoreFiles;
  readonly keys: KeysForSettings;
  /** The provider a kept setting names, Copilot's where it's offered. */
  readonly providerOf: ProviderOf;
  /** The open site's project id for a session, or undefined if it isn't the open one. */
  readonly projectOf: (session: string) => string | undefined;
  readonly emit: (event: AssistantEvent) => void;
  /** Tells the window the status after a change, and gives it. */
  readonly changed: () => Promise<AssistantStatus>;
};

/** The settings and the calls that change them. */
export type AssistantSettings = Pick<
  AssistantService,
  "setEnabled" | "deleteKeysLeft" | "update" | "siteConsent" | "setSiteConsent"
> & {
  /** Adds a reply's cost to the month's (§5), saying so at 80% and at the limit. */
  addCost(usd: number): Promise<AssistantStatus["month"]>;
  /** The file, with last month's spend let go. */
  read(): Promise<AssistantFile>;
  /**
   * Chooses `model` where none is chosen yet and the settings are still for what its list was
   * (`asked`): a first list's tested default (§2). Whether it was chosen.
   */
  preselect(model: AssistantModel, asked: ListFor): Promise<boolean>;
  /**
   * A new key was kept under `name`, in the keys' turn: it's no longer one *Turn off* left (#2755).
   * Never rejects, as the key is kept: a write that fails is logged, and the next that works, of
   * any setting, does it.
   */
  keyKept(name: string): Promise<void>;
};

/** The assistant's settings, in `options.dir`'s `assistant.json`. */
export function createAssistantSettings(options: AssistantSettingsOptions): AssistantSettings {
  const { now, providerOf } = options;
  /** Where requests go now: this computer, OpenRouter, or a named server by its host. */
  const reachOf = (file: AssistantFile): ConsentReach => providerOf(file.provider).reach;
  const store = createJsonStore(join(options.dir, "assistant.json"), fileSchema, {
    empty: emptyFile(now()),
    onDamaged: "reset",
    ...(options.files === undefined ? {} : { files: options.files }),
  });
  /** Keys kept anew since the last turning off: no longer left ({@link AssistantSettings.keyKept}). */
  const keptAnew = new Set<string>();
  /** `file`, with last month's spend and the names of keys kept anew let go. */
  const current = (file: AssistantFile): AssistantFile => {
    const key = monthKey(now());
    const month = file.month.key === key ? file.month : { key, spentUsd: 0, warned: false };
    const left = file.keysLeft?.filter((name) => !keptAnew.has(name)) ?? [];
    return { ...withKeysLeft(file, left), month };
  };
  /** The file, as this month sees it. */
  const read = async (): Promise<AssistantFile> => current(await store.read());
  const write = (change: (file: AssistantFile) => AssistantFile) =>
    store.update((file) => change(current(file)));
  /**
   * Tells the window the status that stands, and gives it; with `failed`, throws the first after
   * telling (#2533), the rest, and a telling that fails after them, logged under `event`.
   */
  const changedAfter = async (
    failed: readonly unknown[],
    event: string,
  ): Promise<AssistantStatus> => {
    if (failed.length === 0) return options.changed();
    const errors = [...failed];
    await options.changed().catch((error: unknown) => {
      errors.push(error);
    });
    // `throwAfter`'s rule, written out: its `void` wouldn't tell TypeScript that it threw.
    const [first, ...rest] = errors;
    logFailures(event)(rest);
    throw first;
  };
  /** Whether the models last listed say `id` keeps no requests: unknown counts as no. */
  const isZdr = (id: string): boolean =>
    options.keys.listed().find((each) => each.id === id)?.zdr === true;

  return {
    read,
    preselect: async (model, asked) => {
      let chosen = false;
      // Checked as it's written: settings changed since the list was asked keep their own choice.
      await write((file) => {
        chosen = file.model === null && sameJson(listFor(file), asked);
        return chosen ? { ...file, model } : file;
      });
      return chosen;
    },
    setEnabled: async (enabled, version) => {
      if (enabled) {
        // The consent covers where requests go now: the wording the person saw named it. Written in
        // the keys' turn, so a turn-off asked just before can't clear it after (#2702).
        await options.keys.turn(() =>
          write((file) => {
            const now = reachOf(file);
            // No wording names somewhere only a newer version knows: it stays off.
            return now.reach === "newer-version"
              ? file
              : // The chosen provider's key is wanted again; another's is still left (#2755).
                withKeysLeft(
                  { ...file, consentVersion: version, consentReach: now },
                  keysLeftOf(file).filter((name) => name !== providerOf(file.provider).key?.name),
                );
          }),
        );
      } else {
        // Turn off: the keys go from this computer; the sites' answers name no secret, and stay. A
        // key the store can't delete doesn't keep the assistant on (#2533): the consent is cleared
        // and the window hears it's off before the failure is reported. The same write keeps the
        // names of those keys, for Settings to say (#2755). Both run in the keys' turn, so a key
        // checked meanwhile isn't kept after them (#2702).
        const errors = await options.keys.turn(() =>
          runEachAsync(
            [
              () => options.keys.forgetAll(),
              () => {
                // What's kept anew is counted from here: one left now is left again.
                keptAnew.clear();
                return write((file) =>
                  withKeysLeft(
                    { ...file, consentVersion: null, consentReach: null },
                    options.keys.undeleted(),
                  ),
                );
              },
            ],
            (step) => step(),
          ),
        );
        return changedAfter(errors, "Webforge could not finish turning the assistant off");
      }
      return options.changed();
    },
    deleteKeysLeft: async () => {
      const errors = await options.keys.turn(async () => {
        const left = keysLeftOf(await read());
        return runEachAsync(
          [
            () => options.keys.forgetLeft(left),
            () => write((file) => withKeysLeft(file, options.keys.undeleted())),
          ],
          (step) => step(),
        );
      });
      return changedAfter(errors, "Webforge could not delete the assistant's keys left");
    },
    keyKept: async (name) => {
      keptAnew.add(name);
      try {
        // The file itself: `read` already leaves the name out.
        if ((await store.read()).keysLeft?.includes(name) === true) await write((file) => file);
      } catch (error) {
        logFailure("Webforge could not forget that a key of the assistant's was left", error);
      }
    },
    update: async (settings) => {
      const model =
        settings.modelId === undefined
          ? undefined
          : (options.keys.listed().find((each) => each.id === settings.modelId) ??
            unpriced({ id: settings.modelId, name: settings.modelId, maker: null }));
      // A key given for a server's address alone is deleted before the provider changes from it,
      // so it never goes to another address (#2533). The provider is read, the key deleted and the
      // file written in the keys' turn, so no key being checked is kept in between (#2702).
      const asked = settings.provider === undefined ? undefined : settingsOf(settings.provider);
      /** The provider changing to, once the keys that mustn't follow it have gone. */
      let moving: AssistantFile["provider"] | undefined;
      try {
        await options.keys.turn(async () => {
          const from = asked === undefined ? undefined : (await read()).provider;
          if (asked !== undefined && from !== undefined && !sameJson(asked, from)) {
            await options.keys.forgetKeysOf(from, asked);
            moving = asked;
          }
          await write((file) => {
            let next = { ...file };
            // Another provider's models aren't this one's: the choice starts again.
            if (moving !== undefined) next = { ...next, provider: moving, model: null };
            if (model !== undefined) next = { ...next, model };
            if (settings.monthlyLimitUsd !== undefined)
              next = { ...next, limitUsd: settings.monthlyLimitUsd };
            if (settings.reviewBeforeApplying !== undefined) {
              next = { ...next, reviewBeforeApplying: settings.reviewBeforeApplying };
            }
            if (settings.allowRetainingModels !== undefined) {
              next = { ...next, allowRetainingModels: settings.allowRetainingModels };
            }
            // Off, no request goes to a model that may keep it (AIA-7): an OpenRouter model not
            // listed as ZDR, or not listed at all, gives way to the tested default if that's ZDR,
            // or to none.
            if (
              settings.allowRetainingModels === false &&
              providerOf(next.provider).listsZdr &&
              next.model !== null &&
              !isZdr(next.model.id)
            ) {
              const first = preselected(options.keys.listed());
              next = { ...next, model: first?.zdr === true ? first : null };
            }
            return next;
          });
          // The old provider's list goes straight after the write, with nothing awaited between
          // (#2532).
          if (moving !== undefined) options.keys.leaving();
          if (from !== undefined && moving !== undefined) {
            providerOf(from).chosen?.(false);
            providerOf(moving).chosen?.(true);
          }
        });
      } catch (error) {
        // A key the store can't delete leaves everything as it was, and the call fails: the window
        // has nothing to hear. Once the keys have gone, a write that fails leaves the provider as
        // it was, without its key: the window hears so (#2702).
        if (moving === undefined) throw error;
        return changedAfter([error], "Webforge could not finish changing the assistant's provider");
      }
      return options.changed();
    },
    siteConsent: async (session) => {
      const file = await read();
      if (reachOf(file).reach === "this-computer") return { asked: true, allowed: true };
      const project = options.projectOf(session);
      if (project === undefined) return { asked: false, allowed: false };
      const answer = file.sites[project];
      return { asked: answer !== undefined, allowed: answer === true };
    },
    setSiteConsent: async (session, allowed) => {
      const project = options.projectOf(session);
      if (project === undefined) return;
      await write((file) => ({ ...file, sites: { ...file.sites, [project]: allowed } }));
    },
    addCost: async (usd) => {
      let crossed: "warning" | "reached" | undefined;
      await write((file) => {
        const spentUsd = file.month.spentUsd + usd;
        const before = file.month.spentUsd;
        if (before < file.limitUsd && spentUsd >= file.limitUsd) crossed = "reached";
        else if (!file.month.warned && spentUsd >= file.limitUsd * 0.8) crossed = "warning";
        return {
          ...file,
          month: { ...file.month, spentUsd, warned: file.month.warned || crossed !== undefined },
        };
      });
      const month = monthOf(await read());
      const counted = { spentUsd: month.spentUsd, limitUsd: month.limitUsd };
      if (crossed !== undefined) {
        options.emit({ type: "limit", level: crossed, month: counted });
      }
      return month;
    },
  };
}
