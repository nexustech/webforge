// Finds out what became of the publishes nobody heard the end of (#3178, #3233). Loaded only when
// there is one: opening a site without any reads no keychain and no network.
import { setTimeout as wait } from "node:timers/promises";
import type { PublishDestination } from "@webforge/model";
import {
  type DeployStanding,
  deployStanding,
  netlifyClient,
  PublishError,
} from "@webforge/publish/light";
import type { SettledPublish } from "../../shared/ipc/publish.js";
import { logFailure } from "../log.js";
import type { SessionSite } from "../session-site.js";
import type { SiteStore } from "../site/site-store.js";
import { CALL_LIMIT_MS } from "./netlify-auth.js";
import type { PublishSecrets } from "./publish-secrets.js";
import {
  type UnsettledDeploy,
  type UnsettledKey,
  type UnsettledPublish,
  type UnsettledPublishes,
  unsettledKey,
} from "./unsettled-publishes.js";

/** How long Netlify is asked, and how often. */
const ASK_FOR_MS = 2 * 60_000;
const ASK_EVERY_MS = 5_000;

/** What finding out reaches outside itself. */
export type SettleDeps = {
  readonly site: Pick<SiteStore, "withStore"> & Pick<SessionSite, "staleReason">;
  readonly secrets: Pick<PublishSecrets, "signInFor">;
  readonly unsettled: Pick<UnsettledPublishes, "of" | "drop">;
  /** The keys of the publishes still running, which say how they end themselves. */
  readonly running: ReadonlySet<UnsettledKey>;
  readonly versionsKept: () => number;
  readonly now: () => Date;
  /** Netlify's API, when not Netlify's own (#70). */
  readonly netlifyApi: string | undefined;
  readonly fetch?: typeof fetch | undefined;
  /** Waits between two askings; `ASK_EVERY_MS` unless a test says. Rejects once `signal` aborts. */
  readonly pause?: ((signal: AbortSignal) => Promise<unknown>) | undefined;
};

/** One call to find out. */
type Settling = {
  /** The site has just opened: a web host's are said too. */
  readonly opening: boolean;
  readonly signal: AbortSignal;
  readonly tell: (settled: SettledPublish) => void;
};

/** A deploy to ask about, where it went, and Netlify as its sign-in reaches it. */
type Asked = {
  readonly publish: UnsettledDeploy;
  readonly destination: PublishDestination;
  readonly client: ReturnType<typeof netlifyClient>;
};

/** Says what became of the open site's publishes, as each is found out, and forgets it. */
export async function settlePublishes(deps: SettleDeps, call: Settling): Promise<void> {
  const { site, unsettled, running } = deps;
  const { signal } = call;
  const read = await site.withStore(
    "shared",
    (store) => ({
      projectId: store.info.projectId,
      readOnly: store.info.readOnly,
      destinations: store.readMeta("publishDestinations"),
      versions: new Set(store.listVersions().map(({ id }) => id)),
    }),
    () => undefined,
  );
  if (read === undefined) return;
  const found = (await unsettled.of(read.projectId)).filter(
    (publish) => !running.has(unsettledKey(publish)),
  );
  let asking: Asked[] = [];
  for (const publish of found) {
    if (signal.aborted) return;
    const destination = read.destinations.find(({ id }) => id === publish.destinationId);
    if (!stillThere(publish, destination)) {
      await unsettled.drop(unsettledKey(publish));
    } else if (publish.to === "web-host") {
      if (call.opening) call.tell(cutOff(publish, destination));
    } else if (
      // Nothing is asked that couldn't be recorded: a site only read, or a copy without the version.
      !read.readOnly &&
      (publish.versionId === undefined || read.versions.has(publish.versionId))
    ) {
      const signIn = (await deps.secrets.signInFor(read.projectId, destination))?.signIn;
      if (signIn !== undefined && "token" in signIn) {
        asking.push({ publish, destination, client: clientFor(deps, signIn.token) });
      }
    }
  }

  const until = deps.now().getTime() + ASK_FOR_MS;
  while (asking.length > 0) {
    const left: Asked[] = [];
    for (const one of asking) {
      if (signal.aborted || site.staleReason() !== undefined) return;
      if (await asksAgain(deps, call, one)) left.push(one);
    }
    asking = left;
    if (asking.length === 0 || deps.now().getTime() >= until) return;
    try {
      await (deps.pause ?? ((ends) => wait(ASK_EVERY_MS, undefined, { signal: ends })))(signal);
    } catch {
      return;
    }
  }
}

/** Whether `publish` went to `destination` as it still is: not one removed, or given another site. */
function stillThere(
  publish: UnsettledPublish,
  destination: PublishDestination | undefined,
): destination is PublishDestination {
  if (destination === undefined) return false;
  return publish.to === "netlify"
    ? destination.kind === "netlify" && destination.siteId === publish.siteId
    : destination.kind !== "netlify";
}

function cutOff(
  { sentAt, republished, earlier }: Extract<UnsettledPublish, { to: "web-host" }>,
  destination: PublishDestination,
): SettledPublish {
  return {
    outcome: "cut-off",
    destination,
    sentAt,
    ...(republished === undefined ? {} : { republished }),
    ...(earlier === undefined ? {} : { earlier }),
  };
}

const clientFor = (deps: SettleDeps, token: string) =>
  netlifyClient({
    token,
    timeLimitMs: CALL_LIMIT_MS,
    ...(deps.netlifyApi === undefined ? {} : { apiBase: deps.netlifyApi }),
    ...(deps.fetch === undefined ? {} : { fetch: deps.fetch }),
  });

/** Asks Netlify about one, and records and says what it answers; whether to ask again. */
async function asksAgain(
  deps: SettleDeps,
  { signal, tell }: Settling,
  { publish, destination, client }: Asked,
): Promise<boolean> {
  const sentAt = new Date(publish.sentAt);
  const restored = publish.how === "restore";
  let answer: DeployStanding;
  try {
    const { siteId, deployId } = publish;
    answer = await deployStanding(
      client,
      { siteId, deployId, sentAt, restored },
      { signal, now: deps.now().getTime() },
    );
  } catch (error) {
    // No connection may come back in a moment; a sign-in Netlify refuses won't.
    return !(error instanceof PublishError && error.code === "unauthorized");
  }
  const { standing } = answer;
  if (standing === "working") return true;
  if (!(await recorded(deps, publish, answer, sentAt))) return false;
  // Forgotten first, so it's said once.
  await deps.unsettled.drop(unsettledKey(publish));
  if (standing === "unknown") return false;
  tell({
    outcome: standing === "stopped" ? "not-live" : standing,
    destination,
    sentAt: publish.sentAt,
    ...(publish.how === "publish" ? {} : { republished: true }),
  });
  return false;
}

/**
 * Writes `answer` in the site's file, in one turn: where its version went, or that it went nowhere.
 * Whether it could: if not, the publish stays unsettled, and nothing is said of it.
 */
async function recorded(
  deps: SettleDeps,
  publish: UnsettledDeploy,
  answer: DeployStanding,
  sentAt: Date,
): Promise<boolean> {
  const { versionId, destinationId, deployId, how } = publish;
  // Another publish of the same version, not settled yet, still needs it.
  const shared = (await deps.unsettled.of(publish.projectId)).some(
    (other) =>
      other.to === "netlify" &&
      other.versionId === versionId &&
      unsettledKey(other) !== unsettledKey(publish),
  );
  try {
    return await deps.site.withStore(
      "shared",
      (store) => {
        const version = store.listVersions().find(({ id }) => id === versionId);
        if (versionId !== undefined && version === undefined) return false;
        if (answer.standing === "stopped") {
          if (versionId !== undefined && how === "publish" && !shared) {
            store.withdrawVersion(versionId);
          }
          return true;
        }
        if (answer.standing !== "live" && answer.standing !== "replaced") return true;
        // Never the day it was found out, or it would pass for the newest publish.
        const went = Math.max(sentAt.getTime(), Date.parse(answer.at ?? publish.sentAt));
        const publishedAt = new Date(went).toISOString();
        const live = answer.standing === "live";
        const last = version?.publishedTo?.publishedAt;
        if (versionId !== undefined && (last === undefined || Date.parse(last) < went)) {
          const check = live ? "live" : "different";
          store.recordPublish(versionId, { destinationId, publishedAt, check, deploy: deployId });
          if (how === "publish") store.pruneAutoVersions(deps.versionsKept());
        }
        const lastLive = store.readMeta("lastPublishedAt");
        if (live && (lastLive === undefined || Date.parse(lastLive) < went)) {
          store.writeMeta("lastPublishedAt", publishedAt);
        }
        return true;
      },
      () => false,
    );
  } catch (error) {
    logFailure("Webforge could not record what became of a publish", error);
    return false;
  }
}
