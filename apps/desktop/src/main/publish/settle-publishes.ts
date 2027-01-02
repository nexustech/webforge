// Finds out what became of the publishes nobody heard the end of (#3178, #3233). Loaded only when
// there is one: opening a site without any reads no keychain and no network.
import type { PublishDestination } from "@webforge/model";
import {
  type DeployStanding,
  deployStanding,
  type netlifyClient,
  PublishError,
} from "@webforge/publish/light";
import type { VersionInfo } from "@webforge/storage";
import type { SettledPublish } from "../../shared/ipc/publish.js";
import { pause } from "../pause.js";
import type { SessionSite } from "../session-site.js";
import type { SiteStore } from "../site/site-store.js";
import { netlifyWith } from "./netlify-auth.js";
import { inFile } from "./publish-record.js";
import type { PublishSecrets } from "./publish-secrets.js";
import {
  type UnsettledDeploy,
  type UnsettledKey,
  type UnsettledPublish,
  type UnsettledPublishes,
  unsettledKey,
  websiteHash,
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
  /** Waits between two askings; `ASK_EVERY_MS`, or less if `signal` aborts, unless a test says. */
  readonly pause?: ((signal: AbortSignal) => Promise<void>) | undefined;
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

/**
 * What asking came to: `done`, or nothing more to ask now; or to be asked again, as it's `working` or
 * Netlify couldn't be reached, its answer says nothing yet (`unknown`), or it stopped while another
 * publish of the same version is still out (`waits`), which decides what becomes of that version.
 */
type Heard = "done" | "working" | "unknown" | "waits";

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
      versions: store.listVersions(),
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
    if (publish.to === "web-host") {
      // Where it went is no longer this file's. That forgets nothing: a backup or an older copy of the
      // site says so too, and nothing in the record tells which file is the site's own.
      if (!stillThere(publish, destination)) continue;
      if (publishedSince(read.versions, publish)) {
        await unsettled.drop(unsettledKey(publish));
      } else if (call.opening) {
        const earlier = read.versions.some(
          ({ publishedTo }) => publishedTo?.destinationId === destination.id,
        );
        call.tell({
          outcome: "cut-off",
          destination,
          sentAt: publish.sentAt,
          ...(publish.republished === undefined ? {} : { republished: true }),
          ...(earlier ? { earlier: true } : {}),
        });
      }
    } else {
      const { versionId } = publish;
      // A site only read, or a copy without the version: nothing could be recorded, or is known of it.
      if (read.readOnly) continue;
      if (versionId !== undefined && !read.versions.some(({ id }) => id === versionId)) continue;
      if (!stillThere(publish, destination)) {
        if (versionId !== undefined) await unsettled.drop(unsettledKey(publish));
        continue;
      }
      const signIn = (await deps.secrets.signInFor(read.projectId, destination))?.signIn;
      if (signIn !== undefined && "token" in signIn) {
        asking.push({
          publish,
          destination,
          client: netlifyWith(signIn.token, { apiBase: deps.netlifyApi, fetch: deps.fetch }),
        });
      }
    }
  }

  const until = deps.now().getTime() + ASK_FOR_MS;
  while (asking.length > 0) {
    const left: (Asked & { readonly heard: Heard })[] = [];
    for (const one of asking) {
      if (signal.aborted || site.staleReason() !== undefined) return;
      const heard = await ask(deps, call, one);
      if (heard !== "done") left.push({ ...one, heard });
    }
    asking = left;
    if (asking.length === 0) return;
    if (deps.now().getTime() >= until) {
      // Netlify won't say, so its version stays, and no other publish of that version takes it back.
      const unsaid = left.filter(({ heard }) => heard === "unknown").map(({ publish }) => publish);
      const theirs = new Set(unsaid.map(({ versionId }) => versionId));
      for (const { publish, heard } of left) {
        if (heard === "unknown" || (heard === "waits" && theirs.has(publish.versionId))) {
          await unsettled.drop(unsettledKey(publish));
        }
      }
      return;
    }
    await (deps.pause ?? ((ends) => pause(ASK_EVERY_MS, ends)))(signal);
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
    : destination.kind !== "netlify" && websiteHash(destination) === publish.website;
}

/**
 * Whether a version sent where `publish` went, and later than it, has been live: a later publish's.
 * One found out late is recorded as of when it was sent, never when Netlify finished it, or it would
 * pass for later than one sent before then.
 */
const publishedSince = (versions: readonly VersionInfo[], publish: UnsettledPublish): boolean =>
  versions.some(
    ({ publishedTo }) =>
      publishedTo?.destinationId === publish.destinationId &&
      Date.parse(publishedTo.publishedAt) > Date.parse(publish.sentAt),
  );

/** Asks Netlify about one, and records and says what it answers. */
async function ask(
  deps: SettleDeps,
  { signal, tell }: Settling,
  { publish, destination, client }: Asked,
): Promise<Heard> {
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
    return error instanceof PublishError && error.code === "unauthorized" ? "done" : "working";
  }
  const { standing } = answer;
  // Ready, and not yet said to be live, say: the next asking may hear more.
  if (standing === "working" || standing === "unknown") return standing;
  const wrote = await record(deps, publish, { ...answer, standing }, sentAt);
  if (wrote === "waits") return "waits";
  if (wrote === "failed") return "done";
  // Forgotten first, so it's said once.
  await deps.unsettled.drop(unsettledKey(publish));
  tell({
    // What's live is the later publish's: that an older one stopped would send them to publish again.
    outcome: wrote === "overtaken" ? "overtaken" : standing === "stopped" ? "not-live" : standing,
    destination,
    sentAt: publish.sentAt,
    ...(publish.how === "publish" ? {} : { republished: true }),
  });
  return "done";
}

/**
 * Writes `answer` in the site's file, in one turn: where its version went, or that it went nowhere.
 * `failed` when it couldn't, and the publish stays unsettled, with nothing said of it; `waits` when
 * another publish of its version is still out; `overtaken` when a later one there has gone live,
 * unless this is the one the website shows all the same.
 */
async function record(
  deps: SettleDeps,
  publish: UnsettledDeploy,
  answer: DeployStanding & { readonly standing: "live" | "replaced" | "stopped" },
  sentAt: Date,
): Promise<"recorded" | "overtaken" | "waits" | "failed"> {
  const { versionId, destinationId, deployId, how } = publish;
  // Another publish of the same version, not settled yet, still needs it.
  const shared = (await deps.unsettled.of(publish.projectId)).some(
    (other) =>
      other.to === "netlify" &&
      other.versionId === versionId &&
      unsettledKey(other) !== unsettledKey(publish),
  );
  return inFile(deps.site, "record what became of a publish", "failed", (store) => {
    const versions = store.listVersions();
    const version = versions.find(({ id }) => id === versionId);
    if (versionId !== undefined && version === undefined) return "failed";
    const wrote = publishedSince(versions, publish) ? "overtaken" : "recorded";
    if (answer.standing === "stopped") {
      if (versionId === undefined || how !== "publish") return wrote;
      if (shared) return "waits";
      store.withdrawVersion(versionId);
      return wrote;
    }
    const publishedAt = publish.sentAt;
    const sent = sentAt.getTime();
    const live = answer.standing === "live";
    const last = version?.publishedTo?.publishedAt;
    if (versionId !== undefined && (last === undefined || Date.parse(last) < sent)) {
      const check = live ? "live" : "different";
      store.recordPublish(versionId, { destinationId, publishedAt, check, deploy: deployId });
      if (how === "publish") store.pruneAutoVersions(deps.versionsKept());
    }
    const lastLive = store.readMeta("lastPublishedAt");
    if (live && (lastLive === undefined || Date.parse(lastLive) < sent)) {
      store.writeMeta("lastPublishedAt", publishedAt);
    }
    return live ? "recorded" : wrote;
  });
}
