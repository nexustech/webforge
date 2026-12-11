import { join } from "node:path";
import { ProjectStore } from "@webforge/storage";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { sampleOf } from "../shared/ipc/contract-kit.test-helper.js";
import { netlifyChannels } from "../shared/ipc/netlify.js";
import { publishChannels } from "../shared/ipc/publish.js";
import type { IpcEntry } from "../shared/ipc-api.js";
import { createCredentialStore } from "./credential-store.js";
import { reversingCipher } from "./credential-store.test-helper.js";
import { fakeIpc } from "./fake-ipc.test-helper.js";
import { loggedLines, MARKER } from "./log-capture.test-helper.js";
import { netlifyApiFor, ROSAS } from "./netlify.test-helper.js";
import { createNetlifySignIns } from "./netlify-auth.js";
import { registerNetlifyHandlers } from "./netlify-ipc.js";
import { registerDestinationHandlers } from "./publish-destinations-ipc.js";
import { registerPublishHandlers } from "./publish-ipc.js";
import { registerPublishRun } from "./publish-run.js";
import { createPublishSecrets } from "./publish-secrets.js";
import type { SiteStore } from "./site-store.js";

// Every publish and netlify handler carries a sign-in (#2357, ADR 0018 §1): a password, a key's
// passphrase, a Netlify token. None may reach a log line, an answer or an event: not when what it
// calls throws with the sign-in in its message, nor when what it calls hands the sign-in back.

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

/** The calls that reach a server: sent to this computer's closed port, so they fail at once. */
const NOWHERE = { host: "127.0.0.1", port: 9 };

const SESSION = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
const OPERATION = "5d6e7f80-1a2b-4c3d-8e4f-5a6b7c8d9e0f";

/** A file-transfer destination's settings, signing in with a password. */
const SFTP = {
  protocol: "sftp",
  host: "ftp.example.com",
  user: "rosa",
  folder: "/www",
  signIn: "password",
} as const;

/** The host key the person trusts for {@link SFTP}. */
const TRUST = { hostKey: `SHA256:${"a".repeat(43)}` };

const tempDir = tempDirFactory();
const open: ProjectStore[] = [];
afterEach(() => {
  for (const store of open.splice(0)) store.close();
});

/** `value` with every secret in it the marker, and how many it marked. */
function marked(channel: string, args: readonly unknown[]): { args: unknown[]; count: number } {
  let count = 0;
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, field]) => {
        if (key === "host") return [key, NOWHERE.host];
        if (key === "port") return [key, NOWHERE.port];
        if (SECRET_FIELDS.has(key) && typeof field === "string") {
          count += 1;
          return [key, MARKER];
        }
        return [key, walk(field)];
      }),
    );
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

/** What any dependency is in the failure pass: whatever it's asked, it throws with the marker. */
function throwing(): unknown {
  return new Proxy(() => undefined, {
    // `then` undefined, so `await` takes it as a value and not a promise.
    get: (_target, property) => (property === "then" ? undefined : throwing()),
    apply: () => {
      // The marker alone, as a password is one word: the log redacts a sentence, not a token. In
      // its message only: a code is a fixed token of the library's (`ENOENT`), which the log
      // keeps by design (`errorCode`), never something a sign-in reaches.
      throw new Error(MARKER);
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

/** A call's answer, or what it failed with, within a second; a call that waits is left. */
async function settled(call: Promise<unknown>): Promise<unknown> {
  const timeout = new Promise((resolve) => setTimeout(() => resolve("still waiting"), 1_000));
  return Promise.race([call.catch((error: unknown) => String(error)), timeout]);
}

/**
 * Every publish and netlify call, made with `stand`'s dependencies: what was logged, answered and
 * sent.
 */
async function everyCall(stand: () => unknown) {
  const lines = loggedLines();
  const events: unknown[] = [];
  const fake = fakeIpc();
  // Each takes its dependencies as `stand` makes them; a number or a callback the test needs is
  // its own. The casts are the stand-ins'.
  registerPublishHandlers(
    fake.ipc,
    fake.trustedSender,
    dependencies(stand, { timeoutMs: 200 }) as never,
    stand() as never,
  );
  registerDestinationHandlers(fake.ipc, fake.trustedSender, stand() as never);
  registerPublishRun(
    fake.ipc,
    fake.trustedSender,
    dependencies(stand, { sendProgress: (...sent: unknown[]) => events.push(sent) }) as never,
  );
  registerNetlifyHandlers(
    fake.ipc,
    fake.trustedSender,
    dependencies(stand, { accessTimeoutMs: 200 }) as never,
  );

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

describe("a sign-in reaches no log, answer or event (#2357)", () => {
  it("from any publish or netlify call, when what it calls throws with it", {
    timeout: 60_000,
  }, async () => {
    const { lines, events, answers, markedIn, entries, registered } = await everyCall(throwing);

    // Every call of both records has its handler, and each was made.
    expect(
      entries.map(({ channel }) => channel).filter((channel) => !registered.includes(channel)),
    ).toEqual([]);
    // Each request that carries a secret had it marked.
    expect(markedIn.sort()).toEqual([...CARRY_A_SECRET].sort());
    expect(lines.join("\n")).not.toContain(MARKER);
    expect(JSON.stringify(answers)).not.toContain(MARKER);
    expect(JSON.stringify(events)).not.toContain(MARKER);
  });

  it("from the keychain's reads and Netlify's sign-ins, when they hand it back", {
    timeout: 60_000,
  }, async () => {
    const lines = loggedLines();
    const dir = tempDir();
    const path = join(dir, "site.wforge");
    ProjectStore.create(path, { name: "Rosa's Bakery" }).close();
    const store = ProjectStore.open(path);
    open.push(store);
    // The keychain as the app has it, over a stand-in for safeStorage.
    const secrets = createPublishSecrets(
      createCredentialStore(join(dir, "credentials.json"), reversingCipher()),
    );
    const site: Pick<SiteStore, "withStore"> = { withStore: async (_kind, work) => work(store) };
    // Netlify hands back the marker as its token, as a sign-in and as a pasted token checked.
    const netlify = netlifyApiFor(MARKER);
    const tested: unknown[] = [];
    const fake = fakeIpc();
    registerNetlifyHandlers(fake.ipc, fake.trustedSender, {
      signIns: createNetlifySignIns({
        clientId: "client",
        fetch: netlify,
        openExternal: async () => undefined,
      }),
      site: () => site,
      secrets,
      fetchSite: netlify,
      accessTimeoutMs: 200,
    });
    registerDestinationHandlers(fake.ipc, fake.trustedSender, {
      site: () => site,
      secrets,
      keys: { get: () => undefined },
      test: async (...given) => {
        tested.push(given);
        return { ok: false, code: "network" };
      },
    });
    registerPublishHandlers(fake.ipc, fake.trustedSender, {
      chooseKeyFile: async () => undefined,
      timeoutMs: 200,
    });
    const { invoke } = fake;
    const answers: unknown[] = [];
    const answered = async <T>(answer: Promise<T>): Promise<T> => {
      const value = await answer;
      answers.push(value);
      return value;
    };

    // Netlify: a sign-in, a pasted token, a destination saved with it, then read back.
    const signedIn = await answered(invoke(netlifyChannels.signIn, OPERATION));
    if (signedIn.status !== "signed-in") throw new Error(`not signed in: ${signedIn.status}`);
    const pasted = await answered(invoke(netlifyChannels.signInWithToken, MARKER));
    expect(pasted.status).toBe("signed-in");
    const rosas = { id: ROSAS, name: "rosas-bakery", url: "https://rosas-bakery.netlify.app" };
    await answered(invoke(netlifyChannels.sites, SESSION, { handle: signedIn.handle }));
    await answered(
      invoke(netlifyChannels.checkAccess, SESSION, { handle: signedIn.handle }, ROSAS),
    );
    const savedNetlify = await answered(
      invoke(
        netlifyChannels.saveDestination,
        SESSION,
        { name: "Live", site: rosas },
        {
          handle: signedIn.handle,
        },
      ),
    );
    if (savedNetlify.status !== "saved") throw new Error(`not saved: ${savedNetlify.status}`);
    // The keychain read: its token reaches Netlify, and nothing else.
    expect(
      await answered(invoke(netlifyChannels.testSaved, SESSION, savedNetlify.destination.id)),
    ).toEqual({ ok: true });
    await answered(invoke(netlifyChannels.sites, SESSION, { saved: savedNetlify.destination.id }));

    // A file-transfer destination: saved with its password, listed, then tested with it.
    const settings = { ...SFTP, host: NOWHERE.host };
    const savedFtp = await answered(
      invoke(
        publishChannels.saveDestination,
        SESSION,
        { name: "Host", settings },
        {
          password: MARKER,
        },
        TRUST,
      ),
    );
    if (savedFtp.status !== "saved") throw new Error(`not saved: ${savedFtp.status}`);
    await answered(invoke(publishChannels.destinations, SESSION));
    await answered(
      invoke(
        publishChannels.testSavedDestination,
        SESSION,
        savedFtp.destination.id,
        settings,
        TRUST,
      ),
    );
    // The keychain read: the password reached the test, where it's meant to go.
    expect(JSON.stringify(tested)).toContain(MARKER);
    await answered(invoke(publishChannels.testConnection, settings, { password: MARKER }, TRUST));

    expect(lines.join("\n")).not.toContain(MARKER);
    expect(JSON.stringify(answers)).not.toContain(MARKER);
  });
});
