import { join } from "node:path";
import { ProjectStore } from "@webforge/storage";
import { scaledTestTimeout, tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { sampleOf } from "../shared/ipc/contract-kit.test-helper.js";
import { netlifyChannels } from "../shared/ipc/netlify.js";
import { publishChannels } from "../shared/ipc/publish.js";
import type { IpcEntry } from "../shared/ipc-api.js";
import { createCredentialStore } from "./credential-store.js";
import { reversingCipher } from "./credential-store.test-helper.js";
import type { ExportRunner } from "./export/export-worker-client.js";
import { fakeIpc } from "./fake-ipc.test-helper.js";
import { loggedLines, MARKER } from "./log-capture.test-helper.js";
import { netlifyApiFor, ROSAS } from "./publish/netlify.test-helper.js";
import { createNetlifySignIns } from "./publish/netlify-auth.js";
import { netlifyCalls } from "./publish/netlify-calls.js";
import { netlifyFeature } from "./publish/netlify-ipc.js";
import { publishDestinationsFeature } from "./publish/publish-destinations-ipc.js";
import { createKeyFiles, publishCallsFeature } from "./publish/publish-ipc.js";
import { publishRunFeature } from "./publish/publish-run.js";
import { LIVE, publishableSite, unwatchedFollowing } from "./publish/publish-run.test-helper.js";
import { createPublishSecrets } from "./publish/publish-secrets.js";
import type { SiteStore } from "./site/site-store.js";
import { saveVersion } from "./site/site-versions.js";

// Every publish and netlify handler carries a sign-in (#2357, ADR 0018 §1): a password, a key's
// passphrase and the key, a Netlify token. None may reach a log line, an answer or an event. Three
// passes: every call with every dependency throwing the sign-in; every flow over a real site file
// and keychain, each handing the sign-in back; and that again with one dependency at a time
// throwing it, so each handler's own `catch` meets it.

/** Field names that hold a secret, in the requests' schemas. */
const SECRET_FIELDS: ReadonlySet<string> = new Set([
  "password",
  "passphrase",
  "privateKey",
  "token",
  "secret",
  "key",
  "apiKey",
]);

/** Arguments that are secrets themselves, by channel and position. */
const SECRET_ARGUMENTS: Readonly<Record<string, readonly number[]>> = {
  "netlify:sign-in-with-token": [0],
};

/**
 * The calls whose request carries a secret. Each must have one marked: a field renamed so
 * {@link SECRET_FIELDS} no longer finds it fails here, rather than going unmarked.
 */
const CARRY_A_SECRET = [
  "publish:testConnection",
  "publish:saveDestination",
  "netlify:sign-in-with-token",
];

/** Where a call that reaches a server goes: this computer's closed port, so it fails at once. */
const NOWHERE = { host: "127.0.0.1", port: 9 } as const;

const SESSION = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
const OPERATION = "5d6e7f80-1a2b-4c3d-8e4f-5a6b7c8d9e0f";
const SECOND_OPERATION = "6e7f8091-2b3c-4d4e-9f50-6b7c8d9e0f10";
const THIRD_OPERATION = "7f8091a2-3c4d-4e5f-8061-7c8d9e0f1021";

/** An SFTP destination signing in with a password, sent nowhere. */
const SFTP = {
  protocol: "sftp",
  user: "rosa",
  folder: "/www",
  signIn: "password",
  ...NOWHERE,
} as const;

/** The same, signing in with a private key. */
const SFTP_KEY = { ...SFTP, signIn: "key" } as const;

/** The host key the person trusts for {@link SFTP}. */
const TRUST = { hostKey: `SHA256:${"a".repeat(43)}` };

const tempDir = tempDirFactory();
const open: ProjectStore[] = [];
afterEach(() => {
  for (const store of open.splice(0)) store.close();
});

/** `args` with every secret in them the marker, every host sent nowhere, and how many it marked. */
function marked(channel: string, args: readonly unknown[]): { args: unknown[]; count: number } {
  let count = 0;
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (typeof value !== "object" || value === null) return value;
    const fields = Object.entries(value).map(([key, field]) => {
      if (SECRET_FIELDS.has(key) && typeof field === "string") {
        count += 1;
        return [key, MARKER];
      }
      return [key, walk(field)];
    });
    // A host's port is optional, so a sample has none: the protocol's own would be a real one.
    return "host" in value
      ? { ...Object.fromEntries(fields), ...NOWHERE }
      : Object.fromEntries(fields);
  };
  const secret = SECRET_ARGUMENTS[channel] ?? [];
  const sent = args.map((arg, at) => {
    if (secret.includes(at)) {
      count += 1;
      return MARKER;
    }
    // readHostKey's host and port are its arguments.
    if (channel === "publish:readHostKey") return at === 0 ? NOWHERE.host : NOWHERE.port;
    return walk(arg);
  });
  return { args: sent, count };
}

/** What a dependency that fails throws: the marker alone, as a password is one word. */
const failure = () => new Error(MARKER);

/** What any dependency is in the first pass: whatever it's asked, it throws with the marker. */
function throwing(): unknown {
  return new Proxy(() => undefined, {
    // `then` undefined, so `await` takes it as a value and not a promise.
    get: (_target, property) => (property === "then" ? undefined : throwing()),
    apply: () => {
      // In its message only: a code is a fixed token of the library's (`ENOENT`), which the log
      // keeps by design (`errorCode`), never something a sign-in reaches.
      throw failure();
    },
  });
}

/**
 * Dependencies as `stand` makes them, but for `own`'s, which the test gives itself. A spread of a
 * stand-in copies nothing (a Proxy has no keys of its own), so this reads through to it instead.
 */
function dependencies(stand: () => unknown, own: Readonly<Record<string, unknown>> = {}): unknown {
  const rest = stand();
  return new Proxy(own, {
    get: (target, property) =>
      property in target ? Reflect.get(target, property) : Reflect.get(rest as object, property),
  });
}

/**
 * What a call that hasn't answered within 20 seconds leaves: the test fails on it. Windows takes
 * about two to report a connection refused on this computer's own closed port, and a first call
 * loads its package from a cold disk (see the `beforeAll` below).
 */
const WAITING = "still waiting";

/** A call's answer, or what it failed with, within 20 seconds (scaled to the run's load). */
async function settled(call: Promise<unknown>): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(WAITING), scaledTestTimeout(20_000));
  });
  try {
    return await Promise.race([call.catch((error: unknown) => String(error)), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Every publish and netlify call, each dependency throwing: what was logged, answered and sent. */
async function everyCall() {
  const lines = loggedLines();
  const events: unknown[] = [];
  const fake = fakeIpc();
  // Each takes its dependencies as stand-ins; a number or a callback the test needs is its own.
  // The casts are the stand-ins'.
  publishCallsFeature({
    parts: dependencies(throwing, { timeoutMs: 200 }) as never,
    keys: throwing() as never,
  }).register?.(fake.ipc, fake.trustedSender);
  publishDestinationsFeature(throwing() as never).register?.(fake.ipc, fake.trustedSender);
  publishRunFeature(
    dependencies(throwing, { sendProgress: (...sent: unknown[]) => events.push(sent) }) as never,
  ).register?.(fake.ipc, fake.trustedSender);
  netlifyFeature({
    clientId: "client",
    calls: async () => netlifyCalls(dependencies(throwing, { accessTimeoutMs: 200 }) as never),
  }).register?.(fake.ipc, fake.trustedSender);

  const entries: readonly IpcEntry[] = [
    ...Object.values(publishChannels),
    ...Object.values(netlifyChannels),
  ];
  const answers: unknown[] = [];
  const markedIn: string[] = [];
  for (const entry of entries) {
    const sample = sampleOf(entry.request);
    if (!sample.ok || !Array.isArray(sample.value)) throw new Error(`no sample: ${entry.channel}`);
    const { args, count } = marked(entry.channel, sample.value);
    if (count > 0) markedIn.push(entry.channel);
    // invokeRaw: the arguments are the kit's sample, typed `unknown`; the contract checks them.
    answers.push(await settled(fake.invokeRaw(entry, ...args)));
  }
  return { lines, events, answers, markedIn, entries, registered: fake.channels() };
}

/**
 * `target` with a method throwing the marker instead whenever `fault` names it (`<name>.<method>`,
 * asked as it's called), and every throw recorded in `hit`. A method of `wrap`'s gives back an
 * object faulted the same way, under the name `wrap` gives it (`signIns.client` hands out
 * `client`).
 */
function faulted<T extends object>(
  target: T,
  name: string,
  fault: (method: string) => string | undefined,
  hit: string[],
  wrap: Readonly<Record<string, string>> = {},
): T {
  return new Proxy(target, {
    get: (object, property) => {
      const value: unknown = Reflect.get(object, property, object);
      if (typeof value !== "function" || typeof property !== "string") return value;
      const method = `${name}.${property}`;
      const inner = wrap[method];
      return (...args: unknown[]) => {
        const thrown = fault(method);
        if (thrown !== undefined) {
          hit.push(thrown);
          throw failure();
        }
        const result: unknown = Reflect.apply(value, object, args);
        return inner !== undefined && typeof result === "object" && result !== null
          ? faulted(result, inner, fault, hit)
          : result;
      };
    },
  });
}

/**
 * Every publish and netlify flow over a real site file and keychain, with `faults` thrown: Netlify
 * signing in (by its own sign-in and a pasted token), listing, making and checking sites, saving
 * a destination and testing it; a file-transfer destination saved with a password and with a key
 * and its passphrase, listed, tested and removed; and both published, and opened live. Every
 * secret is the marker: the password, the passphrase, the key's text and Netlify's token.
 */
async function everyFlow(faults: ReadonlySet<string> = new Set()) {
  const lines = loggedLines();
  const hit: string[] = [];
  /**
   * The stage the flows are at: a fault named `<stage>/<method>` throws only then, so a call that
   * needs what an earlier one made (a destination to remove) is reached with it.
   */
  let stage = "flows";
  const fault = (method: string): string | undefined =>
    [method, `${stage}/${method}`].find((each) => faults.has(each));
  const events: unknown[] = [];
  const tested: unknown[] = [];
  const published: unknown[] = [];
  const dir = tempDir();
  const path = join(dir, "site.wforge");
  ProjectStore.create(path, { name: "Rosa's Bakery" }).close();
  const store = ProjectStore.open(path);
  open.push(store);
  store.saveSite(publishableSite());
  // A version saved before, which a republish publishes (4.6b): its record is a store write too.
  const versionId = store.saveVersion("Before the menu", "manual").id;
  const stored = faulted(store, "store", fault, hit);
  const site: Pick<SiteStore, "withStore"> = { withStore: async (_kind, work) => work(stored) };
  // The keychain as the app has it, over a stand-in for safeStorage.
  const secrets = faulted(
    createPublishSecrets(createCredentialStore(join(dir, "credentials.json"), reversingCipher())),
    "secrets",
    fault,
    hit,
  );
  // Netlify hands back the marker as its token, as a sign-in and as a pasted token checked.
  const netlify = netlifyApiFor(MARKER);
  const signIns = faulted(
    createNetlifySignIns({
      clientId: "client",
      fetch: netlify,
      openExternal: async () => undefined,
    }),
    "signIns",
    fault,
    hit,
    { "signIns.client": "client", "signIns.clientWith": "client" },
  );
  // A key whose text is the marker, as the person's private key file would be read.
  const keys = createKeyFiles();
  const keyHandle = keys.hold(MARKER);
  const runner: Pick<ExportRunner, "publish" | "checkDrawings"> = {
    checkDrawings: async ({ drawings }) => ({ type: "drawings-checked", drawings }),
    publish: async (job, options) => {
      published.push(job);
      options.onProgress?.({ stage: "uploading", done: 1, total: 12 });
      return LIVE;
    },
  };
  const live = { openExternal: async (_url: string) => undefined };

  const fake = fakeIpc();
  const calls = netlifyCalls({
    signIns,
    site: () => site,
    secrets,
    fetchSite: netlify,
    accessTimeoutMs: 200,
  });
  netlifyFeature({ clientId: "client", calls: async () => calls }).register?.(
    fake.ipc,
    fake.trustedSender,
  );
  publishDestinationsFeature({
    site: () => site,
    secrets,
    keys,
    test: async (...given) => {
      tested.push(given);
      return { ok: false, code: "network" };
    },
  }).register?.(fake.ipc, fake.trustedSender);
  publishCallsFeature({
    parts: { chooseKeyFile: async () => undefined, timeoutMs: 200 },
    keys,
  }).register?.(fake.ipc, fake.trustedSender);
  publishRunFeature({
    ...unwatchedFollowing(),
    netlifyApi: undefined,
    site: () => ({
      ...site,
      staleReason: () => undefined,
      readMedia: async () => undefined,
      saveVersion: (version) => saveVersion(site as SiteStore, version),
    }),
    secrets,
    trusted: async () => () => true,
    fontsOf: async () => ({ fonts: [], families: [] }),
    drawOwn: async () => ({ status: "drawn" }),
    runner: faulted(runner, "runner", fault, hit),
    sendProgress: (...sent: unknown[]) => events.push(sent),
    versionsKept: () => 30,
    flush: async () => "saved",
    holdManifest: () => () => undefined,
    openExternal: faulted(live, "live", fault, hit).openExternal,
  }).register?.(fake.ipc, fake.trustedSender);

  const answers: unknown[] = [];
  /** A call's answer, kept to check; one that fails is kept as what it failed with. */
  const call = async (entry: IpcEntry, ...args: unknown[]): Promise<unknown> => {
    // invokeRaw: the flows' arguments are built here, typed loosely; the contract checks them.
    const answer = await settled(fake.invokeRaw(entry, ...args));
    answers.push(answer);
    return answer;
  };
  /** A field of an answer, or undefined: a fault may have made it fail. */
  const field = (answer: unknown, ...path: string[]): string | undefined => {
    let value: unknown = answer;
    for (const key of path) {
      value = typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
    }
    return typeof value === "string" ? value : undefined;
  };

  // Netlify.
  const handle = field(await call(netlifyChannels.signIn, OPERATION), "handle") ?? OPERATION;
  await call(netlifyChannels.signInWithToken, MARKER);
  await call(netlifyChannels.sites, SESSION, { handle });
  await call(netlifyChannels.createSite, SESSION, { handle }, "rosas-new");
  await call(netlifyChannels.checkAccess, SESSION, { handle }, ROSAS);
  const rosas = { id: ROSAS, name: "rosas-bakery", url: "https://rosas-bakery.netlify.app" };
  const netlifyId = field(
    await call(netlifyChannels.saveDestination, SESSION, { name: "Live", site: rosas }, { handle }),
    "destination",
    "id",
  );
  if (netlifyId !== undefined) {
    await call(netlifyChannels.testSaved, SESSION, netlifyId);
    await call(netlifyChannels.sites, SESSION, { saved: netlifyId });
  }

  // File transfer: with a password, and with a key and its passphrase.
  const withKey = { keyHandle, passphrase: MARKER };
  await call(publishChannels.testConnection, SFTP, { password: MARKER }, TRUST);
  await call(publishChannels.testConnection, SFTP_KEY, withKey, TRUST);
  await call(publishChannels.readHostKey, NOWHERE.host, NOWHERE.port);
  const save = (name: string, settings: typeof SFTP | typeof SFTP_KEY, signIn: object) =>
    call(publishChannels.saveDestination, SESSION, { name, settings }, signIn, TRUST);
  const passwordId = field(await save("Host", SFTP, { password: MARKER }), "destination", "id");
  const keyId = field(await save("Key host", SFTP_KEY, withKey), "destination", "id");
  await call(publishChannels.destinations, SESSION);
  if (passwordId !== undefined) {
    await call(publishChannels.testSavedDestination, SESSION, passwordId, SFTP, TRUST);
  }
  if (keyId !== undefined) {
    await call(publishChannels.testSavedDestination, SESSION, keyId, SFTP_KEY, TRUST);
  }

  // Publishing to each, then opening what went live; then a saved version republished.
  stage = "publishing";
  for (const [id, operation] of [
    [passwordId, OPERATION],
    [netlifyId, SECOND_OPERATION],
  ] as const) {
    if (id === undefined) continue;
    await call(publishChannels.publish, SESSION, id, operation, { replaceOtherSite: false });
    await call(publishChannels.openLive, operation);
  }
  if (passwordId !== undefined) {
    await call(publishChannels.publish, SESSION, passwordId, THIRD_OPERATION, {
      replaceOtherSite: false,
      versionId,
    });
  }
  stage = "removing";
  if (keyId !== undefined) await call(publishChannels.removeDestination, SESSION, keyId);

  return { lines, answers, events, hit, tested, published };
}

/** That nothing in `found` holds the marker, and that every call answered. */
function expectNoSignIn(found: {
  readonly lines: readonly string[];
  readonly answers: readonly unknown[];
  readonly events: readonly unknown[];
}): void {
  expect(found.answers).not.toContain(WAITING);
  expect(found.lines.join("\n")).not.toContain(MARKER);
  expect(JSON.stringify(found.answers)).not.toContain(MARKER);
  expect(JSON.stringify(found.events)).not.toContain(MARKER);
}

/**
 * One dependency's method at a time, thrown with the marker over {@link everyFlow}: what each
 * handler's own `catch` meets. Each must be reached (`hit`), or the run checks nothing.
 */
const FAULTS = [
  "signIns.signIn",
  "signIns.signInWithToken",
  "client.listSites",
  "client.createSite",
  "client.getSite",
  "store.readMeta",
  "store.writeMeta",
  "secrets.state",
  "secrets.signInFor",
  "secrets.save",
  "secrets.remove",
  // Its saves first, so there's a destination to remove.
  "removing/store.writeMeta",
  // Once a publish has gone live: where it's recorded, as live and as a version republished.
  "publishing/store.writeMeta",
  "publishing/store.recordPublish",
  "runner.publish",
  "live.openExternal",
] as const;

// The packages a first publish and a first connection test load, loaded before any call is timed:
// from a cold disk, straight after an install, they took a call past its wait.
// Each names what it loads for, so knip sees what the packages' entries are used for (#1994).
beforeAll(async () => {
  const { publishGate } = await import("@webforge/site-check");
  const { publisherFor } = await import("@webforge/publish");
  expect([publishGate, publisherFor]).toEqual([expect.any(Function), expect.any(Function)]);
}, scaledTestTimeout(60_000));

describe("a sign-in reaches no log, answer or event (#2357)", () => {
  it("from any publish or netlify call, when every dependency throws with it", {
    timeout: scaledTestTimeout(60_000),
  }, async () => {
    const found = await everyCall();

    // Every call of both records has its handler, and each was made.
    expect(
      found.entries
        .map(({ channel }) => channel)
        .filter((channel) => !found.registered.includes(channel)),
    ).toEqual([]);
    // Each request that carries a secret had it marked.
    expect(found.markedIn.sort()).toEqual([...CARRY_A_SECRET].sort());
    expectNoSignIn(found);
  });

  it("from every publish and netlify flow, when the keychain and Netlify hand it back", {
    timeout: scaledTestTimeout(60_000),
  }, async () => {
    const found = await everyFlow();

    // The secrets went where they're meant to: the password, the passphrase and the key to the
    // connection test, the saved sign-ins to the publishes, and progress came back.
    for (const secret of ["password", "passphrase", "privateKey"]) {
      expect(JSON.stringify(found.tested), secret).toContain(`"${secret}":"${MARKER}"`);
    }
    expect(found.published).toHaveLength(3);
    for (const job of found.published) expect(JSON.stringify(job)).toContain(MARKER);
    expect(found.events).toHaveLength(3);
    expectNoSignIn(found);
  });

  it.each(FAULTS)(
    "from every flow, when %s throws with it",
    { timeout: scaledTestTimeout(60_000) },
    async (fault) => {
      const found = await everyFlow(new Set([fault]));

      expect(found.hit).toContain(fault);
      expectNoSignIn(found);
    },
  );
});
