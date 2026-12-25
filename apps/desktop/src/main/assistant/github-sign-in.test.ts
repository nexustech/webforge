import { readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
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
  refusal,
  USER_CODE,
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
const FAILED = "Webforge could not sign in to GitHub";
const pass = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

beforeEach(fakeTime);
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A sign-in whose code is on screen, waiting for the person. */
async function waiting(gitHub = fakeGitHub()) {
  const dir = tempDir();
  const set = serviceIn(dir, gitHub);
  const code = await set.service.gitHubCode();
  const ended = set.service.gitHubSignedIn();
  return { ...set, dir, gitHub, code, ended };
}

describe("signing in to GitHub with a code (6.37b)", () => {
  it("gives the code and when it ends, asks until the person has approved, and keeps the pair", async () => {
    const started = Date.now();
    const { code, ended, gitHub, credentials, events } = await waiting();
    expect(code).toEqual({ status: "waiting", code: USER_CODE, endsAt: started + 900_000 });
    await pass(4);
    expect(gitHub.asked).toEqual(["code"]);
    await pass(12);
    expect(gitHub.asked).toEqual(["code", "poll", "poll", "poll"]);
    expect(events).toEqual([]);

    gitHub.approve();
    await pass(5);
    expect(await ended).toEqual({ status: "signed-in" });
    expect(JSON.parse((await credentials.get(COPILOT_KEY)) ?? "")).toEqual({
      accessToken: `${MARKER}-access-1`,
      accessEnds: started + 20_000 + 28_800_000,
      refreshToken: `${MARKER}-refresh-1`,
    });
    expect(events).toMatchObject([{ type: "status" }]);
    // It has its answer: nothing more is asked.
    await pass(60);
    expect(gitHub.asked).toHaveLength(5);
  });

  it.each([
    ["the interval in the answer", 12, 12],
    ["5 seconds more when it gives none", undefined, 10],
  ])("slows down to %s, for the rest of the sign-in", async (_what, to, interval) => {
    // The fake fails the test on an ask that's too soon.
    const { gitHub, ended } = await waiting();
    gitHub.slowDown(to);
    await pass(5);
    await pass(3 * interval);
    expect(gitHub.asked).toHaveLength(5);
    gitHub.approve();
    await pass(interval);
    expect(await ended).toEqual({ status: "signed-in" });
  });

  it("ends as refused when the person says no", async () => {
    const { gitHub, ended, credentials } = await waiting();
    gitHub.refuse();
    await pass(5);
    expect(await ended).toEqual({ status: "refused" });
    expect(await credentials.has(COPILOT_KEY)).toBe(false);
  });

  it("ends as timed out when GitHub says the code has ended", async () => {
    const { gitHub, ended } = await waiting();
    gitHub.once(refusal("expired_token"));
    await pass(5);
    expect(await ended).toEqual({ status: "timed-out" });
  });

  it("ends as timed out by the clock, after the computer slept past the code's end", async () => {
    const { gitHub, ended } = await waiting();
    vi.setSystemTime(Date.now() + 3_600_000);
    await pass(5);
    expect(await ended).toEqual({ status: "timed-out" });
    expect(gitHub.asked).toEqual(["code"]);
  });

  it.each([
    ["no network", noNetwork],
    ["GitHub in trouble", () => new Response("<html>", { status: 502 })],
    ["too many requests", () => new Response("", { status: 429 })],
    ["an answer that never comes", () => new Promise<Response>(() => undefined)],
  ])("goes on asking through %s while the person is away", async (_what, reply) => {
    const { gitHub, ended } = await waiting();
    // A request that isn't answered is given up by its time limit, which the fake takes no part in.
    const answer = vi.mocked(gitHub.fetchFn).getMockImplementation();
    vi.mocked(gitHub.fetchFn).mockImplementation(async (url, init) => {
      const given = Promise.withResolvers<Response>();
      init?.signal?.addEventListener("abort", () => given.reject(init.signal?.reason));
      return Promise.race([answer?.(url, init) ?? given.promise, given.promise]);
    });
    gitHub.once(reply);
    await pass(5);
    gitHub.approve();
    await pass(40);
    expect(await ended).toEqual({ status: "signed-in" });
  });

  it.each([
    ["device_flow_disabled", refusal("device_flow_disabled"), "device_flow_disabled"],
    ["an error it doesn't list", refusal(`new_${MARKER}`), "other"],
    ["a web page", () => new Response("<html>"), "unexpected-answer"],
    ["an answer past the limit", () => new Response("x".repeat(70_000)), "unexpected-answer"],
  ])(
    "fails on %s for a code, or while waiting, and logs a fixed code",
    async (_what, reply, logged) => {
      const lines = loggedLines();
      const gitHub = fakeGitHub();
      gitHub.once(reply);
      const { service } = serviceIn(tempDir(), gitHub);
      expect(await service.gitHubCode()).toEqual({ status: "failed" });

      const { gitHub: second, ended } = await waiting();
      second.once(reply);
      await pass(5);
      expect(await ended).toEqual({ status: "failed" });
      expect(lines).toEqual([`${FAILED} (code=${logged})`, `${FAILED} (code=${logged})`]);
    },
  );

  it("fails when the tokens don't expire: GitHub gives no second one, and the app isn't set up right", async () => {
    const { gitHub, ended, credentials } = await waiting();
    gitHub.once(() => Response.json({ access_token: `${MARKER}-only`, token_type: "bearer" }));
    await pass(5);
    expect(await ended).toEqual({ status: "failed" });
    expect(await credentials.has(COPILOT_KEY)).toBe(false);
  });

  it("is offline at once when the code can't be asked for", async () => {
    const gitHub = fakeGitHub();
    gitHub.once(noNetwork);
    const { service } = serviceIn(tempDir(), gitHub);
    expect(await service.gitHubCode()).toEqual({ status: "offline" });
    expect(await service.gitHubSignedIn()).toEqual({ status: "cancelled" });
  });

  it.each([undefined, ""])(
    "fails and asks nothing in a build with no Client ID (%o)",
    async (clientId) => {
      const lines = loggedLines();
      const gitHub = fakeGitHub();
      const { service } = serviceIn(tempDir(), gitHub, { clientId });
      expect(await service.gitHubCode()).toEqual({ status: "failed" });
      expect(gitHub.fetchFn).not.toHaveBeenCalled();
      expect(lines).toEqual([`${FAILED} (code=no-client-id)`]);
    },
  );

  it("says a pair the keychain won't take, and keeps nothing", async () => {
    const { gitHub, ended, credentials } = await waiting();
    loggedLines();
    vi.spyOn(credentials, "set").mockRejectedValue(new Error(MARKER));
    gitHub.approve();
    await pass(5);
    expect(await ended).toEqual({ status: "keychain-unavailable" });
    expect(await credentials.has(COPILOT_KEY)).toBe(false);
  });
});

describe("a sign-in to GitHub that's ended (6.37b)", () => {
  type Set = Awaited<ReturnType<typeof waiting>>;
  const ENDS: readonly (readonly [string, (set: Set) => unknown])[] = [
    ["a Cancel", ({ service }) => service.cancelSignIn()],
    ["a new sign-in", ({ service }) => service.gitHubCode()],
    ["a turn-off", ({ service }) => service.setEnabled(false, ASSISTANT_CONSENT_VERSION)],
    ["a sign-out", ({ service }) => service.gitHubSignOut()],
    ["the window's page gone", ({ service }) => service.endGitHubSignIn()],
  ];

  it.each(ENDS)("stops asking at %s", async (_what, end) => {
    const set = await waiting();
    await end(set);
    expect(await set.ended).toEqual({ status: "cancelled" });
    const asked = set.gitHub.asked.filter((each) => each === "poll").length;
    await set.service.cancelSignIn();
    await pass(30);
    expect(set.gitHub.asked.filter((each) => each === "poll")).toHaveLength(asked);
  });

  it.each(ENDS)("keeps no pair that was on its way at %s", async (_what, end) => {
    const set = await waiting();
    const { promise: gate, resolve: release } = Promise.withResolvers<void>();
    set.gitHub.once(async () => {
      await gate;
      return Response.json({
        access_token: `${MARKER}-late`,
        expires_in: 28_800,
        refresh_token: `${MARKER}-late`,
      });
    });
    await pass(5);
    expect(set.gitHub.asked).toEqual(["code", "poll"]);
    await end(set);
    release();
    expect(await set.ended).toEqual({ status: "cancelled" });
    expect(await set.credentials.has(COPILOT_KEY)).toBe(false);
  });

  it("keeps no pair cancelled as it waited its turn to be kept", async () => {
    const { service, credentials, gitHub, ended } = await waiting();
    const { promise: gate, resolve: release } = Promise.withResolvers<void>();
    // A change of provider holds the keys' turn as the pair arrives.
    const looking = vi.spyOn(credentials, "has").mockImplementationOnce(async () => {
      await gate;
      return false;
    });
    const set = vi.spyOn(credentials, "set");
    const moving = service.update({
      provider: { kind: "server", baseUrl: "https://models.example/v1" },
    });
    await vi.waitFor(() => expect(looking).toHaveBeenCalled());
    gitHub.approve();
    await pass(5);
    // Its pair has come: nothing more is asked.
    expect(gitHub.asked).toEqual(["code", "poll"]);
    await service.cancelSignIn();
    release();
    await moving;
    expect(await ended).toEqual({ status: "cancelled" });
    expect(set).not.toHaveBeenCalled();
  });

  it("answers cancelled for a code asked for and cancelled before GitHub gave it", async () => {
    const gitHub = fakeGitHub();
    const { service } = serviceIn(tempDir(), gitHub);
    const asking = service.gitHubCode();
    await service.cancelSignIn();
    expect(await asking).toEqual({ status: "cancelled" });
    expect(await service.gitHubSignedIn()).toEqual({ status: "cancelled" });
  });
});

describe("signing out of GitHub (6.37b)", () => {
  it("deletes the pair, and says when it can't", async () => {
    const lines = loggedLines();
    const { gitHub, ended, service, credentials, events } = await waiting();
    gitHub.approve();
    await pass(5);
    await ended;

    vi.spyOn(credentials, "delete").mockRejectedValueOnce(
      Object.assign(new Error(MARKER), { code: "EACCES" }),
    );
    expect(await service.gitHubSignOut()).toEqual({ status: "failed" });
    expect(lines).toEqual(["Webforge could not sign out of GitHub (code=Error EACCES)"]);
    expect(events).toHaveLength(1);

    expect(await service.gitHubSignOut()).toEqual({ status: "signed-out" });
    expect(await credentials.has(COPILOT_KEY)).toBe(false);
    expect(events).toHaveLength(2);
    expect(await service.freshGitHubToken()).toEqual({ status: "not-signed-in" });
  });
});

describe("while Copilot isn't offered (6.37b)", () => {
  it("answers so to every call, with nothing asked of GitHub or read from the store", async () => {
    const gitHub = fakeGitHub();
    const { service, credentials } = serviceIn(tempDir(), gitHub, { offered: false });
    const calls = (["get", "has", "set", "delete", "names"] as const).map((each) =>
      vi.spyOn(credentials, each),
    );
    expect(await service.gitHubCode()).toEqual({ status: "not-offered" });
    expect(await service.gitHubSignedIn()).toEqual({ status: "not-offered" });
    expect(await service.gitHubSignOut()).toEqual({ status: "not-offered" });
    expect(await service.freshGitHubToken()).toEqual({ status: "not-signed-in" });
    expect(gitHub.fetchFn).not.toHaveBeenCalled();
    for (const call of calls) expect(call).not.toHaveBeenCalled();
  });
});

describe("GitHub's tokens reach the encrypted store only (6.37b)", () => {
  it("through a sign-in, a refresh, a refused one and a sign-out, each part failing with them in its message", async () => {
    const lines = loggedLines();
    const { dir, gitHub, service, credentials, events, code, ended } = await waiting();
    const answers: unknown[] = [code];
    /** The one file written is the credentials', and it holds the pair only as the cipher does. */
    const files = async () => {
      expect(await readdir(dir)).toEqual(["credentials.json"]);
      const text = readFileSync(join(dir, "credentials.json"), "utf8");
      expect(text).not.toContain(MARKER);
      expect(text).not.toContain(USER_CODE);
    };
    gitHub.once(noNetwork);
    gitHub.approve();
    await pass(10);
    answers.push(await ended);
    await files();
    expect(await credentials.has(COPILOT_KEY)).toBe(true);

    // Near its end: a refresh with no network, one the store fails, one that's refused.
    const late = () => vi.setSystemTime(Date.now() + 28_000_000);
    late();
    gitHub.once(noNetwork);
    expect(await service.freshGitHubToken()).toEqual({ status: "offline" });
    vi.spyOn(credentials, "set").mockRejectedValueOnce(new Error(MARKER));
    vi.spyOn(credentials, "delete").mockRejectedValueOnce(new Error(MARKER));
    expect(await service.freshGitHubToken()).toEqual({ status: "keychain-unavailable" });
    expect(await service.freshGitHubToken()).toEqual({ status: "not-signed-in" });
    await files();

    answers.push(await service.gitHubCode());
    const again = service.gitHubSignedIn();
    gitHub.approve();
    await pass(5);
    answers.push(await again);
    vi.spyOn(credentials, "delete").mockRejectedValueOnce(new Error(MARKER));
    answers.push(await service.gitHubSignOut(), await service.gitHubSignOut());
    await files();

    expect(answers).toEqual([
      code,
      { status: "signed-in" },
      expect.objectContaining({ status: "waiting", code: USER_CODE }),
      { status: "signed-in" },
      { status: "failed" },
      { status: "signed-out" },
    ]);
    expect(lines.length).toBeGreaterThan(2);
    for (const said of [lines.join("\n"), JSON.stringify(events)]) {
      expect(said).not.toContain(MARKER);
      expect(said).not.toContain(USER_CODE);
    }
    expect(JSON.stringify(answers)).not.toContain(MARKER);
  });
});
