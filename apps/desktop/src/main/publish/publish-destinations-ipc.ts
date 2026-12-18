import { randomUUID } from "node:crypto";
import {
  type FileTransferDestination,
  type FileTransferSignIn,
  type FileTransferTrust,
  PUBLISH_DESTINATIONS_MAX,
  type PublishDestination,
  sameJson,
} from "@webforge/model";
import type { PublishSignIn } from "@webforge/publish";
import type { ProjectStore } from "@webforge/storage";
import type { StaleReason } from "../../shared/ipc/project.js";
import type {
  ConnectionResult,
  DestinationsResult,
  RemoveDestinationResult,
  SaveDestinationResult,
} from "../../shared/ipc/publish.js";
import { publishChannels } from "../../shared/ipc/publish.js";
import type { AppFeature } from "../app-feature.js";
import { CredentialError } from "../credential-store.js";
import { registerDomain } from "../ipc.js";
import { logFailure } from "../log.js";
import { type SiteStore, storeFailure } from "../site/site-store.js";
import { type KeyFiles, signInOf } from "./publish-ipc.js";
import type { PublishSecrets } from "./publish-secrets.js";

/** What the destinations' calls are made with; fakes in tests. */
export type DestinationsDeps = {
  /** The open site as opening `sessionId` reaches it (A13). */
  readonly site: (sessionId: string) => Pick<SiteStore, "withStore">;
  readonly secrets: PublishSecrets;
  /** The key files the person chose, by handle: the same ones Test connection reads. */
  readonly keys: Pick<KeyFiles, "get">;
  /** Test connection with a sign-in main holds (4.3's, `publish-ipc.ts`). */
  readonly test: (
    destination: FileTransferDestination,
    signIn: FileTransferSignIn,
    trust: FileTransferTrust,
  ) => Promise<ConnectionResult>;
};

/**
 * The id of the destination the site was last published to: the newest publish any version
 * records (4.6b), the site's own or a republish. None before its first publish.
 */
function lastPublishedTo(store: Pick<ProjectStore, "listVersions">): string | undefined {
  let last: { readonly at: string; readonly id: string } | undefined;
  for (const { publishedTo } of store.listVersions()) {
    if (publishedTo === undefined) continue;
    if (last === undefined || publishedTo.publishedAt > last.at) {
      last = { at: publishedTo.publishedAt, id: publishedTo.destinationId };
    }
  }
  return last?.id;
}

/** Why nothing was done for an opening that no longer has its site. */
const gone = (reason: StaleReason) => ({ status: "failed", reason }) as const;

/** A failure, logged as `event` by its code only, never with a secret or the site's content. */
function failure(error: unknown, event: string) {
  if (error instanceof CredentialError && error.code === "encryption-unavailable") {
    return { status: "failed", reason: "no-keychain" } as const;
  }
  return storeFailure(error, event);
}

/**
 * The calls about the open site's publish destinations as a feature (4.4a, A12, #2003, ADR 0018
 * §2): the list in the site file's `meta`, each one's sign-in and trust in this computer's keychain
 * under the site's project id (S2). Only for the site open now (R6), as each call names its
 * opening.
 */
export function publishDestinationsFeature(deps: DestinationsDeps): AppFeature {
  return {
    register(ipc, isTrustedSender) {
      const { secrets } = deps;

      registerDomain(
        ipc,
        isTrustedSender,
        {
          destinations: publishChannels.destinations,
          saveDestination: publishChannels.saveDestination,
          removeDestination: publishChannels.removeDestination,
          testSavedDestination: publishChannels.testSavedDestination,
        },
        {
          destinations: (sessionId) =>
            deps.site(sessionId).withStore<DestinationsResult>(
              "shared",
              async (store) => {
                const { projectId } = store.info;
                // Its Publish is the dialog's one primary (#1744).
                const last = lastPublishedTo(store);
                const listed = store.readMeta("publishDestinations").map(async (destination) => ({
                  destination,
                  ...(await secrets.state(projectId, destination)),
                  ...(destination.id === last ? { lastPublished: true as const } : {}),
                }));
                return { status: "listed", destinations: await Promise.all(listed) } as const;
              },
              gone,
            ),
          saveDestination: (sessionId, draft, ref, trust) =>
            deps.site(sessionId).withStore<SaveDestinationResult>(
              "shared",
              (store) =>
                saveDestination(
                  store,
                  secrets,
                  draft.id,
                  (id) => ({
                    id,
                    name: draft.name,
                    kind: "file-transfer",
                    settings: draft.settings,
                  }),
                  async (destination, existing) => {
                    // Kept only for the destination it was typed for, as it still is (S2).
                    const signIn =
                      "keep" in ref
                        ? existing
                          ? (await secrets.signInFor(store.info.projectId, destination, trust))
                              ?.signIn
                          : undefined
                        : signInOf(ref, deps.keys);
                    if (signIn !== undefined) return signIn;
                    return "keep" in ref
                      ? ({ status: "sign-in-needed" } as const)
                      : ({ status: "failed", reason: "bad-key" } as const);
                  },
                  trust,
                ),
              gone,
            ),
          removeDestination: (sessionId, id) =>
            deps.site(sessionId).withStore<RemoveDestinationResult>(
              "shared",
              async (store) => {
                const before = store.readMeta("publishDestinations");
                try {
                  store.writeMeta(
                    "publishDestinations",
                    before.filter((each) => each.id !== id),
                  );
                } catch (error) {
                  return failure(error, "Webforge could not remove a publish destination");
                }
                try {
                  await secrets.remove(store.info.projectId, id);
                } catch (error) {
                  // The destination has gone: its sign-in can't be given to anything now.
                  logFailure("Webforge could not forget a publish destination's sign-in", error);
                }
                return { status: "removed" } as const;
              },
              gone,
            ),
          testSavedDestination: async (sessionId, id, settings, trust) => {
            // Read with the site, and tested once the gate is free: a test may take a while.
            const found = await deps
              .site(sessionId)
              .withStore<PublishSignIn | ReturnType<typeof gone> | undefined>(
                "shared",
                async (store) => {
                  const existing = store
                    .readMeta("publishDestinations")
                    .find((each) => each.id === id);
                  if (existing === undefined) return undefined;
                  const destination: PublishDestination = {
                    ...existing,
                    kind: "file-transfer",
                    settings,
                  };
                  return (await secrets.signInFor(store.info.projectId, destination, trust))
                    ?.signIn;
                },
                gone,
              );
            if (found !== undefined && "status" in found) return found;
            if (found === undefined || "token" in found) return { ok: false, code: "unauthorized" };
            return deps.test(settings, found, trust);
          },
        },
      );
    },
  };
}

/** What a destination's save reads and writes of the open site's file. */
type DestinationsStore = Pick<ProjectStore, "info" | "readMeta" | "writeMeta">;

/**
 * Saves the destination `make` gives for its id (`id` for one already in the list, a new one
 * without) in the open site's list, with the sign-in `signInFor` gives for it as it will be saved,
 * in this computer's keychain (4.4a, S2): a file-transfer destination's
 * (`publishChannels.saveDestination`) and a Netlify one's (`netlifyChannels.saveDestination`,
 * 4.2). `signInFor` answers what to tell the renderer instead when there's no sign-in to save;
 * `existing`: whether it's in the list already.
 * The list first, so a read-only site leaves the saved sign-in as it was; the sign-in next, and
 * the list back as it was if that fails.
 *
 * The list is read again once the sign-in is known, and checked and written with nothing awaited
 * between (#2522): a save that ran meanwhile (a second Save, another window) keeps its row. A new
 * destination the same as one listed in all but its id is refused as `duplicate`, before anything
 * is written or its sign-in stored.
 */
export async function saveDestination(
  store: DestinationsStore,
  secrets: PublishSecrets,
  id: string | undefined,
  make: (id: string) => PublishDestination,
  signInFor: (
    destination: PublishDestination,
    existing: boolean,
  ) => Promise<PublishSignIn | Exclude<SaveDestinationResult, { status: "saved" }>>,
  trust: FileTransferTrust,
): Promise<SaveDestinationResult> {
  const before = store.readMeta("publishDestinations");
  const existing = before.find((each) => each.id === id);
  if (id !== undefined && existing === undefined) {
    // Removed meanwhile, in another window of this site's or by a hand-off.
    return { status: "failed", reason: "unknown" };
  }
  if (existing === undefined && before.length >= PUBLISH_DESTINATIONS_MAX) {
    return { status: "failed", reason: "full" };
  }
  const destination = make(existing?.id ?? randomUUID());
  const signIn = await signInFor(destination, existing !== undefined);
  if ("status" in signIn) return signIn;
  // From here to the write, nothing is awaited: the list checked is the list written.
  const now = store.readMeta("publishDestinations");
  if (existing !== undefined && !now.some((each) => each.id === destination.id)) {
    return { status: "failed", reason: "unknown" };
  }
  if (existing === undefined) {
    if (now.length >= PUBLISH_DESTINATIONS_MAX) return { status: "failed", reason: "full" };
    if (now.some((each) => sameJson({ ...each, id: destination.id }, destination))) {
      return { status: "failed", reason: "duplicate" };
    }
  }
  const after =
    existing === undefined
      ? [...now, destination]
      : now.map((each) => (each.id === destination.id ? destination : each));
  try {
    store.writeMeta("publishDestinations", after);
  } catch (error) {
    return failure(error, "Webforge could not save a publish destination");
  }
  try {
    await secrets.save(store.info.projectId, destination, signIn, trust);
  } catch (error) {
    // Only this save's row put back as it was, read afresh: another save's made meanwhile stays.
    const was = now.find((each) => each.id === destination.id);
    try {
      store.writeMeta(
        "publishDestinations",
        store
          .readMeta("publishDestinations")
          .flatMap((each) =>
            each.id !== destination.id ? [each] : was === undefined ? [] : [was],
          ),
      );
    } catch (undo) {
      logFailure("Webforge could not put the publish destinations back", undo);
    }
    return failure(error, "Webforge could not save a publish destination's sign-in");
  }
  return { status: "saved", destination };
}
