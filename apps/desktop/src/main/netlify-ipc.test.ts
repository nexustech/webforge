import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ProjectStore } from "@webforge/storage";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { type IpcResponse, ipcContract } from "../shared/ipc-contract.js";
import { createCredentialStore, type SecretCipher } from "./credential-store.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { IPC_FAILED } from "./ipc.js";
import { createNetlifySignIns } from "./netlify-auth.js";
import { registerNetlifyHandlers } from "./netlify-ipc.js";
import { createPublishSecrets } from "./publish-secrets.js";
import type { SiteStore } from "./site-store.js";

const SESSION = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
const OPERATION = "5d6e7f80-1a2b-4c3d-8e4f-5a6b7c8d9e0f";
const TOKEN = "nfp_test_only_token";
const ROSAS = "3f8e2a1c-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const OTHER = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

// A stand-in for safeStorage: reversible, and visibly not plain text.
const cipher: SecretCipher = {
  isEncryptionAvailable: async () => true,
  encryptString: async (text) => Buffer.from(`enc:${[...text].reverse().join("")}`),
  decryptString: async (data) => ({
    result: [...data.toString().slice(4)].reverse().join(""),
    shouldReEncrypt: false,
  }),
};

/** Netlify's API as the calls reach it: tickets approved at once, two sites, and a new one. */
const netlifyApi: typeof fetch = async (input, init) => {
  const { pathname } = new URL(String(input));
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  if (pathname.endsWith("/oauth/tickets")) return reply(201, { id: "t1", authorized: true });
  if (pathname.endsWith("/oauth/tickets/t1/exchange")) return reply(201, { access_token: TOKEN });
  if (new Headers(init?.headers).get("Authorization") !== `Bearer ${TOKEN}`) return reply(401, {});
  if (pathname.endsWith("/user")) return reply(200, { id: "u1" });
  if (pathname.endsWith("/sites") && init?.method === "POST") {
    const { name } = JSON.parse(String(init.body)) as { name?: string };
    return reply(201, { id: OTHER, name: name ?? "jolly-bun", ssl_url: "https://new.netlify.app" });
  }
  if (pathname.endsWith(`/sites/${ROSAS}`)) {
    return reply(200, {
      id: ROSAS,
      name: "rosas-bakery",
      ssl_url: "https://rosas-bakery.netlify.app",
    });
  }
  if (pathname.endsWith("/sites")) {
    return reply(200, [
      { id: ROSAS, name: "rosas-bakery", ssl_url: "https://rosas-bakery.netlify.app" },
      // Not a site a destination could keep: left out.
      { id: "legacy", name: "old" },
    ]);
  }
  return reply(404, {});
};

const tempDir = tempDirFactory();
const open: ProjectStore[] = [];
afterEach(() => {
  for (const store of open.splice(0)) store.close();
});

/** The Netlify handlers over a new site file, Netlify's sign-in set up in the build or not. */
function handlers({
  setUp = true,
  readOnly = false,
  fetchSite,
}: {
  setUp?: boolean;
  readOnly?: boolean;
  fetchSite?: typeof fetch;
} = {}) {
  const asked: string[] = [];
  const dir = tempDir();
  const path = join(dir, "site.wforge");
  ProjectStore.create(path, { name: "Rosa's Bakery" }).close();
  const store = ProjectStore.open(path, { readOnly });
  open.push(store);
  const credentials = join(dir, "credentials.json");
  const secrets = createPublishSecrets(createCredentialStore(credentials, cipher));
  const opened: string[] = [];
  const signIns = createNetlifySignIns({
    clientId: setUp ? "client" : undefined,
    fetch: netlifyApi,
    openExternal: async (url) => {
      opened.push(url);
    },
  });
  const site: Pick<SiteStore, "withStore"> = { withStore: async (_kind, work) => work(store) };
  const fake = fakeIpc();
  registerNetlifyHandlers(fake.ipc, trustedSender, {
    signIns,
    site: () => site,
    secrets,
    ...(fetchSite === undefined
      ? {}
      : {
          fetchSite: (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
            asked.push(String(input));
            return fetchSite(input, init);
          },
        }),
    accessTimeoutMs: 50,
  });
  // Calls typed by the contract; invokeRaw sends the requests it refuses, as they are (#1981).
  const { invoke, invokeRaw } = fake;
  return { store, credentials, secrets, invoke, invokeRaw, opened, asked };
}

/** The handle of a sign-in result. */
function handleOf(
  result: IpcResponse<"netlifySignIn"> | IpcResponse<"netlifySignInWithToken">,
): string {
  if (result.status !== "signed-in") throw new Error(`Not signed in: ${result.status}`);
  return result.handle;
}

const rosas = { id: ROSAS, name: "rosas-bakery", url: "https://rosas-bakery.netlify.app" };

describe("registerNetlifyHandlers (4.2, ADR 0006 decision 4)", () => {
  it("signs in in the browser, lists the sites, and saves the destination for its site (S32)", async () => {
    const { invoke, opened, store, secrets, credentials } = handlers();

    expect(await invoke(ipcContract.netlifyStatus)).toEqual({ canSignIn: true });
    const handle = handleOf(await invoke(ipcContract.netlifySignIn, OPERATION));
    expect(opened).toHaveLength(1);

    expect(await invoke(ipcContract.netlifySites, SESSION, { handle })).toEqual({
      status: "listed",
      sites: [rosas],
    });
    const saved = await invoke(
      ipcContract.netlifySaveDestination,
      SESSION,
      { name: "Live", site: rosas },
      { handle },
    );

    expect(saved).toMatchObject({
      status: "saved",
      destination: { name: "Live", kind: "netlify", siteId: ROSAS, url: rosas.url },
    });
    if (saved.status !== "saved") throw new Error(`Not saved: ${saved.status}`);
    expect(store.readMeta("publishDestinations")).toEqual([saved.destination]);
    expect(await secrets.signInFor(store.info.projectId, saved.destination)).toEqual({
      signIn: { token: TOKEN },
      trust: {},
    });
    // The token is in the keychain's record only, encrypted: never in the site file or a reply.
    expect(readFileSync(credentials, "utf8")).not.toContain(TOKEN);
    expect(JSON.stringify(saved)).not.toContain(TOKEN);
    // Saved, the sign-in is held no longer.
    expect(await invoke(ipcContract.netlifySites, SESSION, { handle })).toEqual({
      status: "failed",
      reason: "signed-out",
    });
    // Its saved sign-in reaches the account, and its site, as Test connection asks.
    expect(
      await invoke(ipcContract.netlifySites, SESSION, { saved: saved.destination.id }),
    ).toMatchObject({
      status: "listed",
    });
    expect(await invoke(ipcContract.netlifyTestSaved, SESSION, saved.destination.id)).toEqual({
      ok: true,
    });
  });

  it("keeps a saved sign-in for the site the person picks, never one an edited file names (S32)", async () => {
    const { invoke, store } = handlers();
    const handle = handleOf(await invoke(ipcContract.netlifySignInWithToken, TOKEN));
    const first = await invoke(
      ipcContract.netlifySaveDestination,
      SESSION,
      { name: "Live", site: rosas },
      { handle },
    );
    if (first.status !== "saved") throw new Error(`Not saved: ${first.status}`);
    const { id } = first.destination;

    // Renamed, same site: kept.
    expect(
      await invoke(
        ipcContract.netlifySaveDestination,
        SESSION,
        { id, name: "Bakery", site: rosas },
        { keep: true },
      ),
    ).toMatchObject({ status: "saved", destination: { name: "Bakery" } });
    // Another site the person picks: the sign-in goes with it.
    const other = { id: OTHER, name: "other" };
    expect(
      await invoke(
        ipcContract.netlifySaveDestination,
        SESSION,
        { id, name: "Bakery", site: other },
        { keep: true },
      ),
    ).toMatchObject({ status: "saved", destination: { siteId: OTHER } });
    expect(await invoke(ipcContract.netlifySites, SESSION, { saved: id })).toMatchObject({
      status: "listed",
    });
    // A site Netlify no longer has: Test connection says so.
    expect(await invoke(ipcContract.netlifyTestSaved, SESSION, id)).toEqual({
      ok: false,
      code: "not-found",
    });

    // The site file edited to name another site: no sign-in for it, to keep or to use.
    store.writeMeta("publishDestinations", [
      { id, name: "Bakery", kind: "netlify", siteId: ROSAS, url: rosas.url },
    ]);
    expect(await invoke(ipcContract.netlifySites, SESSION, { saved: id })).toEqual({
      status: "failed",
      reason: "signed-out",
    });
    expect(await invoke(ipcContract.netlifyTestSaved, SESSION, id)).toEqual({
      ok: false,
      code: "unauthorized",
    });
    expect(
      await invoke(
        ipcContract.netlifySaveDestination,
        SESSION,
        { id, name: "B", site: rosas },
        { keep: true },
      ),
    ).toEqual({ status: "sign-in-needed" });
    // A new destination has nothing to keep.
    expect(
      await invoke(
        ipcContract.netlifySaveDestination,
        SESSION,
        { name: "New", site: rosas },
        { keep: true },
      ),
    ).toEqual({ status: "sign-in-needed" });
  });

  it("says whether visitors reach a site or Netlify's login, asking Netlify's address only (#70)", async () => {
    const redirect = (location: string) =>
      new Response(null, { status: 302, headers: { Location: location } });
    const answers: Record<string, Response | "hangs"> = {
      protected: redirect("https://app.netlify.com/edge-access/rosas?redirect=%2F"),
      public: new Response("<h1>Rosa's</h1>", { status: 200 }),
      elsewhere: redirect("https://www.rosasbakery.co.uk/"),
      hangs: "hangs",
    };
    for (const [kind, answer] of Object.entries(answers)) {
      const { invoke, asked } = handlers({
        fetchSite: async (_input, init) =>
          answer === "hangs"
            ? new Promise((_resolve, reject) =>
                init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
              )
            : answer,
      });
      const handle = handleOf(await invoke(ipcContract.netlifySignInWithToken, TOKEN));

      const result = await invoke(ipcContract.netlifyCheckAccess, SESSION, { handle }, ROSAS);

      expect(result, kind).toEqual(
        kind === "hangs"
          ? { status: "failed", reason: "timeout" }
          : { status: "checked", protected: kind === "protected" },
      );
      // The address in Netlify's record of the site: nothing the renderer sent.
      expect(asked).toEqual(["https://rosas-bakery.netlify.app"]);
    }
  });

  it("checks no site for a sign-in it doesn't hold, nor an address of the renderer's", async () => {
    const { invoke, invokeRaw, asked } = handlers({ fetchSite: async () => new Response(null) });

    expect(
      await invoke(ipcContract.netlifyCheckAccess, SESSION, { handle: OPERATION }, ROSAS),
    ).toEqual({
      status: "failed",
      reason: "signed-out",
    });
    // Only a site's id: an address isn't one.
    await expect(
      invokeRaw(
        ipcContract.netlifyCheckAccess,
        SESSION,
        { handle: OPERATION },
        "https://evil.example/edge-access",
      ),
    ).rejects.toThrow(IPC_FAILED);
    expect(asked).toEqual([]);
  });

  it("creates a site, by the name asked for", async () => {
    const { invoke } = handlers();
    const handle = handleOf(await invoke(ipcContract.netlifySignInWithToken, TOKEN));

    expect(await invoke(ipcContract.netlifyCreateSite, SESSION, { handle }, "rosas-new")).toEqual({
      status: "created",
      site: { id: OTHER, name: "rosas-new", url: "https://new.netlify.app" },
    });
    expect(
      await invoke(ipcContract.netlifyCreateSite, SESSION, {
        handle: "1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b",
      }),
    ).toEqual({
      status: "failed",
      reason: "signed-out",
    });
  });

  it("says why a sign-in failed, and keeps one whose save failed, to try again", async () => {
    const unset = handlers({ setUp: false });
    expect(await unset.invoke(ipcContract.netlifyStatus)).toEqual({ canSignIn: false });
    expect(await unset.invoke(ipcContract.netlifySignIn, OPERATION)).toEqual({
      status: "failed",
      reason: "not-set-up",
    });
    expect(await unset.invoke(ipcContract.netlifySignInWithToken, "wrong")).toEqual({
      status: "failed",
      reason: "unauthorized",
    });

    const readOnly = handlers({ readOnly: true });
    const handle = handleOf(await readOnly.invoke(ipcContract.netlifySignInWithToken, TOKEN));
    expect(
      await readOnly.invoke(
        ipcContract.netlifySaveDestination,
        SESSION,
        { name: "Live", site: rosas },
        { handle },
      ),
    ).toMatchObject({ status: "failed" });
    expect(await readOnly.invoke(ipcContract.netlifySites, SESSION, { handle })).toMatchObject({
      status: "listed",
    });
  });

  it("forgets a sign-in the person stopped, at once", async () => {
    const { invoke } = handlers();
    const handle = handleOf(await invoke(ipcContract.netlifySignInWithToken, TOKEN));

    expect(await invoke(ipcContract.netlifyForgetSignIn, handle)).toBeNull();
    expect(await invoke(ipcContract.netlifySites, SESSION, { handle })).toEqual({
      status: "failed",
      reason: "signed-out",
    });
  });

  it("refuses arguments that aren't what the call takes", async () => {
    const { invokeRaw } = handlers();
    await expect(
      invokeRaw(ipcContract.netlifySites, SESSION, { handle: "not-a-handle" }),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      invokeRaw(
        ipcContract.netlifySaveDestination,
        SESSION,
        { name: "Live", site: { id: "x", name: "x" } },
        {},
      ),
    ).rejects.toThrow(IPC_FAILED);
  });
});
