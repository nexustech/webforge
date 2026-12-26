import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PublishError } from "@webforge/publish/error";
import { ProjectStore } from "@webforge/storage";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { netlifyChannels } from "../../shared/ipc/netlify.js";
import type { ResponseOf } from "../../shared/ipc-api.js";
import { createCredentialStore } from "../credential-store.js";
import { reversingCipher } from "../credential-store.test-helper.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import { IPC_FAILED } from "../ipc.js";
import type { SiteStore } from "../site/site-store.js";
import { netlifyApiFor, OTHER, ROSAS } from "./netlify.test-helper.js";
import { createNetlifySignIns } from "./netlify-auth.js";
import { netlifyCalls } from "./netlify-calls.js";
import { type NetlifyCalls, netlifyFeature } from "./netlify-ipc.js";
import { createPublishSecrets, type PublishSecrets } from "./publish-secrets.js";

const SESSION = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
const OPERATION = "5d6e7f80-1a2b-4c3d-8e4f-5a6b7c8d9e0f";
const TOKEN = "nfp_test_only_token";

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
  const secrets = createPublishSecrets(createCredentialStore(credentials, reversingCipher()));
  const opened: string[] = [];
  const clientId = setUp ? "client" : undefined;
  const signIns = createNetlifySignIns({
    clientId,
    fetch: netlifyApiFor(TOKEN),
    openExternal: async (url) => {
      opened.push(url);
    },
  });
  const site: Pick<SiteStore, "withStore"> = { withStore: async (_kind, work) => work(store) };
  const fake = fakeIpc();
  const calls = netlifyCalls({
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
  netlifyFeature({ clientId, calls: async () => calls }).register?.(fake.ipc, trustedSender);
  // Calls typed by the contract; invokeRaw sends the requests it refuses, as they are (#1981).
  const { invoke, invokeRaw } = fake;
  return { store, credentials, secrets, invoke, invokeRaw, opened, asked };
}

/** The handle of a sign-in result. */
function handleOf(
  result:
    | ResponseOf<typeof netlifyChannels.signIn>
    | ResponseOf<typeof netlifyChannels.signInWithToken>,
): string {
  if (result.status !== "signed-in") throw new Error(`Not signed in: ${result.status}`);
  return result.handle;
}

const rosas = { id: ROSAS, name: "rosas-bakery", url: "https://rosas-bakery.netlify.app" };

describe("netlifyFeature's load (#2884)", () => {
  /** The feature with calls the test lets arrive, and a sign-in that waits until it's cancelled. */
  function setUp() {
    const arriving = Promise.withResolvers<NetlifyCalls>();
    const load = vi.fn(() => arriving.promise);
    const signIns = createNetlifySignIns({
      clientId: "client",
      openExternal: async () => undefined,
    });
    const calls = netlifyCalls({
      signIns: {
        ...signIns,
        signIn: (signal) =>
          new Promise((_resolve, reject) => {
            signal?.addEventListener("abort", () => reject(new PublishError("cancelled", "")));
          }),
      },
      site: () => {
        throw new Error("No site is asked for");
      },
      secrets: {} as PublishSecrets,
    });
    const fake = fakeIpc();
    netlifyFeature({ clientId: "client", calls: load }).register?.(fake.ipc, trustedSender);
    return { ...fake, load, arrives: () => arriving.resolve(calls) };
  }

  it("answers whether it can sign in without loading the rest", async () => {
    const { invoke, load } = setUp();
    expect(await invoke(netlifyChannels.status)).toEqual({ canSignIn: true });
    expect(load).not.toHaveBeenCalled();
  });

  it("cancels a sign-in that was still loading when Cancel came", async () => {
    const { invoke, arrives } = setUp();
    const signingIn = invoke(netlifyChannels.signIn, OPERATION);
    const cancelled = invoke(netlifyChannels.cancelSignIn, OPERATION);
    arrives();
    await cancelled;
    expect(await signingIn).toEqual({ status: "failed", reason: "cancelled" });
  });
});

describe("netlifyFeature (4.2, ADR 0006 decision 4)", () => {
  it("signs in in the browser, lists the sites, and saves the destination for its site (S32)", async () => {
    const { invoke, opened, store, secrets, credentials } = handlers();

    expect(await invoke(netlifyChannels.status)).toEqual({ canSignIn: true });
    const handle = handleOf(await invoke(netlifyChannels.signIn, OPERATION));
    expect(opened).toHaveLength(1);

    expect(await invoke(netlifyChannels.sites, SESSION, { handle })).toEqual({
      status: "listed",
      sites: [rosas],
    });
    const saved = await invoke(
      netlifyChannels.saveDestination,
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
    expect(await invoke(netlifyChannels.sites, SESSION, { handle })).toEqual({
      status: "failed",
      reason: "signed-out",
    });
    // Its saved sign-in reaches the account, and its site, as Test connection asks.
    expect(
      await invoke(netlifyChannels.sites, SESSION, { saved: saved.destination.id }),
    ).toMatchObject({
      status: "listed",
    });
    expect(await invoke(netlifyChannels.testSaved, SESSION, saved.destination.id)).toEqual({
      ok: true,
    });
  });

  it("keeps a saved sign-in for the site the person picks, never one an edited file names (S32)", async () => {
    const { invoke, store } = handlers();
    const handle = handleOf(await invoke(netlifyChannels.signInWithToken, TOKEN));
    const first = await invoke(
      netlifyChannels.saveDestination,
      SESSION,
      { name: "Live", site: rosas },
      { handle },
    );
    if (first.status !== "saved") throw new Error(`Not saved: ${first.status}`);
    const { id } = first.destination;

    // Renamed, same site: kept.
    expect(
      await invoke(
        netlifyChannels.saveDestination,
        SESSION,
        { id, name: "Bakery", site: rosas },
        { keep: true },
      ),
    ).toMatchObject({ status: "saved", destination: { name: "Bakery" } });
    // Another site the person picks: the sign-in goes with it.
    const other = { id: OTHER, name: "other" };
    expect(
      await invoke(
        netlifyChannels.saveDestination,
        SESSION,
        { id, name: "Bakery", site: other },
        { keep: true },
      ),
    ).toMatchObject({ status: "saved", destination: { siteId: OTHER } });
    expect(await invoke(netlifyChannels.sites, SESSION, { saved: id })).toMatchObject({
      status: "listed",
    });
    // A site Netlify no longer has: Test connection says so.
    expect(await invoke(netlifyChannels.testSaved, SESSION, id)).toEqual({
      ok: false,
      code: "not-found",
    });

    // The site file edited to name another site: no sign-in for it, to keep or to use.
    store.writeMeta("publishDestinations", [
      { id, name: "Bakery", kind: "netlify", siteId: ROSAS, url: rosas.url },
    ]);
    expect(await invoke(netlifyChannels.sites, SESSION, { saved: id })).toEqual({
      status: "failed",
      reason: "signed-out",
    });
    expect(await invoke(netlifyChannels.testSaved, SESSION, id)).toEqual({
      ok: false,
      code: "unauthorized",
    });
    expect(
      await invoke(
        netlifyChannels.saveDestination,
        SESSION,
        { id, name: "B", site: rosas },
        { keep: true },
      ),
    ).toEqual({ status: "sign-in-needed" });
    // A new destination has nothing to keep.
    expect(
      await invoke(
        netlifyChannels.saveDestination,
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
      const handle = handleOf(await invoke(netlifyChannels.signInWithToken, TOKEN));

      const result = await invoke(netlifyChannels.checkAccess, SESSION, { handle }, ROSAS);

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
      await invoke(netlifyChannels.checkAccess, SESSION, { handle: OPERATION }, ROSAS),
    ).toEqual({
      status: "failed",
      reason: "signed-out",
    });
    // Only a site's id: an address isn't one.
    await expect(
      invokeRaw(
        netlifyChannels.checkAccess,
        SESSION,
        { handle: OPERATION },
        "https://evil.example/edge-access",
      ),
    ).rejects.toThrow(IPC_FAILED);
    expect(asked).toEqual([]);
  });

  it("creates a site, by the name asked for", async () => {
    const { invoke } = handlers();
    const handle = handleOf(await invoke(netlifyChannels.signInWithToken, TOKEN));

    expect(await invoke(netlifyChannels.createSite, SESSION, { handle }, "rosas-new")).toEqual({
      status: "created",
      site: { id: OTHER, name: "rosas-new", url: "https://new.netlify.app" },
    });
    expect(
      await invoke(netlifyChannels.createSite, SESSION, {
        handle: "1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b",
      }),
    ).toEqual({
      status: "failed",
      reason: "signed-out",
    });
  });

  it("refuses a destination the same as one listed, by its name, site and address (#2522)", async () => {
    const { invoke, store } = handlers();
    const save = async (site: { id: string; name: string; url?: string }) => {
      const handle = handleOf(await invoke(netlifyChannels.signInWithToken, TOKEN));
      const result = await invoke(
        netlifyChannels.saveDestination,
        SESSION,
        { name: "Live", site },
        { handle },
      );
      return { handle, result };
    };
    expect((await save(rosas)).result).toMatchObject({ status: "saved" });

    // The same name, site and address: refused, with nothing added, and its sign-in kept to try
    // again with.
    const again = await save(rosas);
    expect(again.result).toEqual({ status: "failed", reason: "duplicate" });
    expect(store.readMeta("publishDestinations")).toHaveLength(1);
    expect(await invoke(netlifyChannels.sites, SESSION, { handle: again.handle })).toMatchObject({
      status: "listed",
    });

    // Another address for the same site, or another site: not the same destination.
    expect((await save({ ...rosas, url: "https://www.rosasbakery.co.uk" })).result).toMatchObject({
      status: "saved",
    });
    expect((await save({ id: OTHER, name: "other" })).result).toMatchObject({ status: "saved" });
    expect(store.readMeta("publishDestinations")).toHaveLength(3);
  });

  it("says why a sign-in failed, and keeps one whose save failed, to try again", async () => {
    const unset = handlers({ setUp: false });
    expect(await unset.invoke(netlifyChannels.status)).toEqual({ canSignIn: false });
    expect(await unset.invoke(netlifyChannels.signIn, OPERATION)).toEqual({
      status: "failed",
      reason: "not-set-up",
    });
    expect(await unset.invoke(netlifyChannels.signInWithToken, "wrong")).toEqual({
      status: "failed",
      reason: "unauthorized",
    });

    const readOnly = handlers({ readOnly: true });
    const handle = handleOf(await readOnly.invoke(netlifyChannels.signInWithToken, TOKEN));
    expect(
      await readOnly.invoke(
        netlifyChannels.saveDestination,
        SESSION,
        { name: "Live", site: rosas },
        { handle },
      ),
    ).toMatchObject({ status: "failed" });
    expect(await readOnly.invoke(netlifyChannels.sites, SESSION, { handle })).toMatchObject({
      status: "listed",
    });
  });

  it("forgets a sign-in the person stopped, at once", async () => {
    const { invoke } = handlers();
    const handle = handleOf(await invoke(netlifyChannels.signInWithToken, TOKEN));

    expect(await invoke(netlifyChannels.forgetSignIn, handle)).toBeNull();
    expect(await invoke(netlifyChannels.sites, SESSION, { handle })).toEqual({
      status: "failed",
      reason: "signed-out",
    });
  });

  it("refuses arguments that aren't what the call takes", async () => {
    const { invokeRaw } = handlers();
    await expect(
      invokeRaw(netlifyChannels.sites, SESSION, { handle: "not-a-handle" }),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      invokeRaw(
        netlifyChannels.saveDestination,
        SESSION,
        { name: "Live", site: { id: "x", name: "x" } },
        {},
      ),
    ).rejects.toThrow(IPC_FAILED);
  });
});
