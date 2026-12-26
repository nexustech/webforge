import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ASSISTANT_CONSENT_VERSION } from "../../shared/ipc/assistant.js";
import { createCredentialStore } from "../credential-store.js";
import { reversingCipher } from "../credential-store.test-helper.js";
import { fakeTime } from "../fake-time.test-helper.js";
import { loggedLines, MARKER } from "../log-capture.test-helper.js";
import { COPILOT_KEY } from "./assistant-providers.js";
import {
  fakeGitHub,
  gitHubService,
  noNetwork,
  pairAnswer,
  refusal,
} from "./fake-github.test-helper.js";

vi.mock("../pause.js", async () => (await import("../fake-time.test-helper.js")).fakePause);

const tempDir = tempDirFactory("webforge-github-");

/** The service over `gitHub` and a real store in `dir`: another on the same one is a restart. */
function serviceIn(
  dir: string,
  gitHub: ReturnType<typeof fakeGitHub>,
  given?: Parameters<typeof gitHubService>[3],
) {
  const credentials = createCredentialStore(join(dir, "credentials.json"), reversingCipher());
  return { credentials, ...gitHubService(dir, credentials, gitHub, given) };
}
const MINUTE = 60_000;
/** A token's 8 hours. */
const WHOLE = 480 * MINUTE;

beforeEach(fakeTime);
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Signs in to `service`'s GitHub. */
async function signIn({ service }: ReturnType<typeof serviceIn>, gitHub: Fake) {
  await service.gitHubCode();
  const ended = service.gitHubSignedIn();
  gitHub.approve();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(await ended).toEqual({ status: "signed-in" });
}
type Fake = ReturnType<typeof fakeGitHub>;

/** Signed in, the token with `left` ms to go. */
async function signedIn(left: number) {
  const gitHub = fakeGitHub();
  const dir = tempDir();
  const set = serviceIn(dir, gitHub);
  await signIn(set, gitHub);
  vi.setSystemTime(Date.now() + WHOLE - left);
  gitHub.asked.length = 0;
  const kept = () => set.credentials.get(COPILOT_KEY);
  return { ...set, gitHub, dir, kept };
}

const token = (n: number, minutes: number) => ({
  status: "ok",
  token: `${MARKER}-access-${n}`,
  secondsLeft: minutes * 60,
});

describe("the GitHub token to use (6.37b)", () => {
  it("is the kept one while it has more than 75 minutes left, and GitHub isn't asked", async () => {
    const { service, gitHub } = await signedIn(76 * MINUTE);
    expect(await service.freshGitHubToken()).toEqual(token(1, 76));
    expect(gitHub.asked).toEqual([]);
  });

  it("is a new one at 75, with one refresh for all who ask, and the window told nothing", async () => {
    const { service, gitHub, kept, events } = await signedIn(75 * MINUTE);
    const told = events.length;
    const both = await Promise.all([service.freshGitHubToken(), service.freshGitHubToken()]);
    expect(both).toEqual([token(2, 480), token(2, 480)]);
    expect(gitHub.asked).toEqual(["refresh"]);
    expect(await kept()).toContain(`${MARKER}-refresh-2`);
    // The next is asked with the new pair's own refresh token.
    vi.setSystemTime(Date.now() + WHOLE);
    expect(await service.freshGitHubToken()).toEqual(token(3, 480));
    // A refresh isn't a sign-in.
    expect(events).toHaveLength(told);
  });

  it("is a new one once the clock is put back, when the kept one's end can't be told", async () => {
    const { service, gitHub } = await signedIn(WHOLE);
    expect(await service.freshGitHubToken()).toEqual(token(1, 480));
    // A day fast as the person signed in, and right again an hour after the token ended.
    vi.setSystemTime(Date.now() + 9 * 60 * MINUTE - 24 * 60 * MINUTE);
    expect(await service.freshGitHubToken()).toEqual(token(2, 480));
    expect(gitHub.asked).toEqual(["refresh"]);
  });

  it("is given out only once it's kept", async () => {
    const { service, credentials } = await signedIn(MINUTE);
    const { promise: gate, resolve: release } = Promise.withResolvers<void>();
    const { set } = credentials;
    const keeping = vi.spyOn(credentials, "set").mockImplementationOnce(async (name, entry) => {
      await gate;
      await set(name, entry);
    });
    const answered = vi.fn();
    const asking = service.freshGitHubToken().then(answered);
    await vi.waitFor(() => expect(keeping).toHaveBeenCalled());
    expect(answered).not.toHaveBeenCalled();
    release();
    await asking;
    expect(answered).toHaveBeenCalledWith(
      expect.objectContaining({ status: "ok", token: `${MARKER}-access-2` }),
    );
  });

  it("is never one that couldn't be kept: the old pair has ended too, so the entry goes", async () => {
    loggedLines();
    const { service, credentials } = await signedIn(MINUTE);
    vi.spyOn(credentials, "set").mockRejectedValueOnce(new Error(MARKER));
    expect(await service.freshGitHubToken()).toEqual({ status: "keychain-unavailable" });
    expect(await credentials.has(COPILOT_KEY)).toBe(false);
  });

  it("signs out when GitHub refuses the refresh, as when the permission was removed there", async () => {
    const { service, gitHub, credentials } = await signedIn(MINUTE);
    gitHub.revoke();
    expect(await service.freshGitHubToken()).toEqual({ status: "not-signed-in" });
    expect(await credentials.has(COPILOT_KEY)).toBe(false);
  });

  it.each([
    ["no network", noNetwork, "offline"],
    ["GitHub in trouble", () => new Response("", { status: 503 }), "failed"],
    ["another refusal", refusal("incorrect_client_credentials"), "failed"],
  ])("keeps the pair through %s, and the next asks again", async (_what, reply, status) => {
    loggedLines();
    const { service, gitHub, kept } = await signedIn(MINUTE);
    const before = await kept();
    gitHub.once(reply);
    expect(await service.freshGitHubToken()).toEqual({ status });
    expect(await kept()).toBe(before);
    expect(await service.freshGitHubToken()).toEqual(token(2, 480));
  });

  it("says a kept pair that can't be read now, which isn't signed out", async () => {
    const { service, credentials, gitHub } = await signedIn(76 * MINUTE);
    vi.spyOn(credentials, "get").mockResolvedValue(null);
    expect(await service.freshGitHubToken()).toEqual({ status: "keychain-unavailable" });
    vi.spyOn(credentials, "has").mockRejectedValue(new Error("locked by another program"));
    expect(await service.freshGitHubToken()).toEqual({ status: "keychain-unavailable" });
    expect(gitHub.asked).toEqual([]);
  });

  it.each(["not JSON", '{"accessToken":""}'])(
    "takes an entry that isn't a pair as signed out (%s)",
    async (entry) => {
      const { service, credentials } = await signedIn(MINUTE);
      await credentials.set(COPILOT_KEY, entry);
      expect(await service.freshGitHubToken()).toEqual({ status: "not-signed-in" });
    },
  );

  it("mends itself after the app stopped between GitHub's answer and the keeping", async () => {
    const before = await signedIn(MINUTE);
    const { gitHub, dir } = before;
    // GitHub's answer came, and the app stopped before it was kept.
    const set = vi
      .spyOn(before.credentials, "set")
      .mockImplementation(() => new Promise(() => undefined));
    void before.service.freshGitHubToken();
    await vi.waitFor(() => expect(set).toHaveBeenCalled());

    const after = serviceIn(dir, gitHub);
    expect(await after.service.freshGitHubToken()).toEqual({ status: "not-signed-in" });
    expect(await after.credentials.has(COPILOT_KEY)).toBe(false);
    await signIn(after, gitHub);
    expect(await after.service.freshGitHubToken()).toMatchObject({ status: "ok" });
  });
});

describe("a token GitHub refuses with time left (6.37c)", () => {
  const used = `${MARKER}-access-1`;

  it("is replaced on the model's 401, for the next message, and nothing else is asked", async () => {
    const { service, gitHub } = await signedIn(WHOLE);
    gitHub.endAccess();
    expect(await service.gitHubTokenRefused(used, "unauthorized")).toBe("provider-error");
    expect(gitHub.asked).toEqual(["refresh"]);
    expect(await service.freshGitHubToken()).toEqual(token(2, 480));
  });

  it("is asked about first after any other failure, and kept while GitHub still takes it", async () => {
    const { service, gitHub, kept } = await signedIn(WHOLE);
    const before = await kept();
    // Copilot down with a good token: three messages, and the pair is never replaced.
    for (const _message of [1, 2, 3]) {
      expect(await service.gitHubTokenRefused(used, "other")).toBe("provider-error");
    }
    expect(gitHub.asked).toEqual(["limits", "limits", "limits"]);
    expect(await kept()).toBe(before);
  });

  it.each([
    ["a 403", () => new Response("", { status: 403 }), "provider-error"],
    ["GitHub in trouble", () => new Response("", { status: 503 }), "provider-error"],
    ["no network", noNetwork, "offline"],
  ])("changes nothing on %s", async (_what, reply, answer) => {
    const { service, gitHub, kept } = await signedIn(WHOLE);
    const before = await kept();
    gitHub.once(reply);
    expect(await service.gitHubTokenRefused(used, "other")).toBe(answer);
    expect(gitHub.asked).toEqual(["limits"]);
    expect(await kept()).toBe(before);
  });

  it("is replaced when GitHub says it's refused", async () => {
    const { service, gitHub } = await signedIn(WHOLE);
    gitHub.endAccess();
    expect(await service.gitHubTokenRefused(used, "other")).toBe("provider-error");
    expect(gitHub.asked).toEqual(["limits", "refresh"]);
    expect(await service.freshGitHubToken()).toEqual(token(2, 480));
  });

  it("takes the sign-in with it once the permission is removed at GitHub", async () => {
    const { service, gitHub, kept } = await signedIn(WHOLE);
    gitHub.revoke();
    expect(await service.gitHubTokenRefused(used, "unauthorized")).toBe("not-signed-in");
    expect(await kept()).toBeNull();
    expect(await service.gitHubTokenRefused(used, "unauthorized")).toBe("not-signed-in");
    expect(gitHub.asked).toEqual(["refresh"]);
  });

  it("keeps the sign-in when the refresh finds no network", async () => {
    const { service, gitHub, kept } = await signedIn(WHOLE);
    const before = await kept();
    gitHub.once(noNetwork);
    expect(await service.gitHubTokenRefused(used, "unauthorized")).toBe("offline");
    expect(await kept()).toBe(before);
  });

  it("replaces a pair once: the new token refused too is for the person to sign in again", async () => {
    const set = await signedIn(WHOLE);
    const { service, gitHub, kept } = set;
    await service.gitHubTokenRefused(used, "unauthorized");
    const second = `${MARKER}-access-2`;
    const before = await kept();
    gitHub.asked.length = 0;
    expect(await service.gitHubTokenRefused(second, "unauthorized")).toBe("unauthorized");
    expect(gitHub.asked).toEqual([]);
    expect(await kept()).toBe(before);

    // An ordinary refresh starts afresh, and so does a new sign-in.
    vi.setSystemTime(Date.now() + WHOLE - MINUTE);
    expect(await service.freshGitHubToken()).toEqual(token(3, 480));
    expect(await service.gitHubTokenRefused(`${MARKER}-access-3`, "unauthorized")).toBe(
      "provider-error",
    );
    await signIn(set, gitHub);
    expect(await service.gitHubTokenRefused(`${MARKER}-access-5`, "unauthorized")).toBe(
      "provider-error",
    );
  });

  it("asks nothing for a token that isn't the kept one, as a draft beside the reply replaced it", async () => {
    const { service, gitHub } = await signedIn(WHOLE);
    gitHub.endAccess();
    const [first, second] = await Promise.all([
      service.gitHubTokenRefused(used, "unauthorized"),
      service.gitHubTokenRefused(used, "unauthorized"),
    ]);
    expect([first, second]).toEqual(["provider-error", "provider-error"]);
    expect(gitHub.asked).toEqual(["refresh"]);
  });

  it("isn't replaced beside a refresh under way: one waits for the other", async () => {
    const { service, gitHub } = await signedIn(MINUTE);
    const [fresh, refused] = await Promise.all([
      service.freshGitHubToken(),
      service.gitHubTokenRefused(used, "unauthorized"),
    ]);
    expect(fresh).toEqual(token(2, 480));
    expect(refused).toBe("provider-error");
    expect(gitHub.asked).toEqual(["refresh"]);
  });

  it("mends itself after the app stopped between GitHub's answer and the keeping", async () => {
    const before = await signedIn(WHOLE);
    const { gitHub, dir } = before;
    const set = vi
      .spyOn(before.credentials, "set")
      .mockImplementation(() => new Promise(() => undefined));
    void before.service.gitHubTokenRefused(used, "unauthorized");
    await vi.waitFor(() => expect(set).toHaveBeenCalled());

    // The old pair has hours left by its own times, so it's given out, and refused.
    const after = serviceIn(dir, gitHub);
    expect(await after.service.freshGitHubToken()).toMatchObject({ status: "ok", token: used });
    expect(await after.service.gitHubTokenRefused(used, "unauthorized")).toBe("not-signed-in");
    await signIn(after, gitHub);
    expect(await after.service.freshGitHubToken()).toMatchObject({ status: "ok" });
  });

  it("isn't looked into where Copilot isn't offered", async () => {
    const gitHub = fakeGitHub();
    const { service } = serviceIn(tempDir(), gitHub, { offered: false });
    expect(await service.gitHubTokenRefused(used, "unauthorized")).toBe("not-signed-in");
    expect(gitHub.asked).toEqual([]);
  });
});

describe("a refresh under way as the pair goes (6.37b)", () => {
  /** A refresh whose answer GitHub holds until `release`. */
  async function held(reply?: Parameters<Fake["once"]>[0]) {
    const set = await signedIn(MINUTE);
    const { promise: gate, resolve: release } = Promise.withResolvers<void>();
    set.gitHub.once(async () => {
      await gate;
      if (reply !== undefined) return reply();
      return pairAnswer(`${MARKER}-late`, `${MARKER}-late`);
    });
    const asking = set.service.freshGitHubToken();
    await vi.waitFor(() => expect(set.gitHub.asked).toEqual(["refresh"]));
    return { ...set, asking, release };
  }

  /** What `asking` gives, time passing until it does: its reads are real, its pauses aren't. */
  async function answerOf<T>(asking: Promise<T>): Promise<T> {
    const settled = vi.fn();
    asking.then(settled, settled);
    await vi.waitFor(() => expect(settled).toHaveBeenCalled(), { timeout: 10_000 });
    return asking;
  }

  it("keeps the new pair though the file is held for a moment as GitHub answers", async () => {
    const { service, credentials, asking, release } = await held();
    // As a file another program holds: `get` says nothing's kept, and `has` throws.
    vi.spyOn(credentials, "get").mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    vi.spyOn(credentials, "has").mockRejectedValueOnce(new Error("EBUSY"));
    release();
    expect(await answerOf(asking)).toEqual(expect.objectContaining({ token: `${MARKER}-late` }));
    expect(await credentials.get(COPILOT_KEY)).toContain(`${MARKER}-late`);
    expect(await service.freshGitHubToken()).toEqual(expect.objectContaining({ status: "ok" }));
  });

  it.each([
    ["keeps the new pair over", undefined, expect.objectContaining({ token: `${MARKER}-late` })],
    ["leaves", refusal("bad_refresh_token"), { status: "keychain-unavailable" }],
  ])("%s an entry that still can't be read", async (_what, reply, answer) => {
    const { credentials, asking, release, kept } = await held(reply);
    const before = await kept();
    const unread = vi.spyOn(credentials, "get").mockResolvedValue(null);
    release();
    expect(await answerOf(asking)).toEqual(answer);
    unread.mockRestore();
    expect((await kept()) === before).toBe(reply !== undefined);
  });

  /** What ends the pair, or replaces it, while its refresh is under way. */
  const ENDS = {
    "sign-out": ({ service }) => service.gitHubSignOut(),
    "turn-off": ({ service }) => service.setEnabled(false, ASSISTANT_CONSENT_VERSION),
    "new sign-in": (set) => signIn(set, set.gitHub),
  } satisfies Record<string, (set: Awaited<ReturnType<typeof held>>) => unknown>;
  const ends = Object.keys(ENDS) as (keyof typeof ENDS)[];

  it.each(ends)("keeps nothing over a %s while the entry can't be read", async (end) => {
    const set = await held();
    const { credentials, asking, release, kept } = set;
    await ENDS[end](set);
    const after = await kept();
    const unread = vi.spyOn(credentials, "get").mockResolvedValue(null);
    vi.spyOn(credentials, "has").mockRejectedValue(new Error("EBUSY"));
    const keeping = vi.spyOn(credentials, "set");
    release();
    expect(await answerOf(asking)).toEqual({ status: "keychain-unavailable" });
    expect(keeping).not.toHaveBeenCalled();
    unread.mockRestore();
    expect(await kept()).toBe(after);
    expect(after === null).toBe(end !== "new sign-in");
  });

  it("leaves a new sign-in's pair when the old one's couldn't have been kept", async () => {
    loggedLines();
    const set = await held();
    const { credentials, asking, release, kept } = set;
    await signIn(set, set.gitHub);
    const newer = await kept();
    const unread = vi.spyOn(credentials, "get").mockResolvedValue(null);
    vi.spyOn(credentials, "set").mockRejectedValue(new Error(MARKER));
    release();
    expect(await answerOf(asking)).toEqual({ status: "keychain-unavailable" });
    unread.mockRestore();
    expect(await kept()).toBe(newer);
    expect(newer).not.toBeNull();
  });

  it.each(["sign-out", "turn-off"])(
    "keeps nothing after a %s, which doesn't wait for it",
    async (end) => {
      const { service, credentials, asking, release } = await held();
      await (end === "sign-out"
        ? service.gitHubSignOut()
        : service.setEnabled(false, ASSISTANT_CONSENT_VERSION));
      release();
      expect(await asking).toEqual({ status: "not-signed-in" });
      expect(await credentials.has(COPILOT_KEY)).toBe(false);
    },
  );

  it.each([
    ["a new pair", undefined],
    ["a refusal", () => Response.json({ error: "bad_refresh_token" })],
    ["no network", noNetwork],
    ["GitHub in trouble", () => new Response("", { status: 503 })],
  ])(
    "leaves a pair that isn't the one it replaces, and gives its token, on %s",
    async (_what, reply) => {
      loggedLines();
      const { credentials, asking, release } = await held(reply);
      const newer = JSON.stringify({
        accessToken: `${MARKER}-access-9`,
        accessEnds: Date.now() + WHOLE,
        accessLasts: WHOLE,
        refreshToken: `${MARKER}-refresh-9`,
      });
      // Put straight in the store, uncounted: the entry's own text tells it.
      await credentials.set(COPILOT_KEY, newer);
      release();
      expect(await asking).toEqual(token(9, 480));
      expect(await credentials.get(COPILOT_KEY)).toBe(newer);
    },
  );
});
