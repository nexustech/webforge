import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type FileTransferDestination, PUBLISH_DESTINATIONS_MAX } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PublishApi } from "../../shared/ipc/publish.js";
import { publishChannels } from "../../shared/ipc/publish.js";
import type { ResponseOf } from "../../shared/ipc-api.js";
import { createCredentialStore } from "../credential-store.js";
import { reversingCipher } from "../credential-store.test-helper.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import type { SiteStore } from "../site/site-store.js";
import { type DestinationsDeps, publishDestinationsFeature } from "./publish-destinations-ipc.js";
import { createPublishSecrets } from "./publish-secrets.js";

const SESSION = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
const HOST_KEY = `SHA256:${"a".repeat(43)}`;
const PASSWORD = "test-only-hunter2";

const sftp: FileTransferDestination = {
  protocol: "sftp",
  host: "ftp.example.com",
  user: "rosa",
  folder: "/www",
  signIn: "password",
};

const tempDir = tempDirFactory();
const open: ProjectStore[] = [];
afterEach(() => {
  for (const store of open.splice(0)) store.close();
});

/** The destinations' handlers over a new site file, open as `SESSION` unless `siteOpen` is false. */
function handlers({ keychain = true, readOnly = false, siteOpen = true } = {}) {
  const dir = tempDir();
  const path = join(dir, "site.wforge");
  ProjectStore.create(path, { name: "Rosa's Bakery" }).close();
  const store = ProjectStore.open(path, { readOnly });
  open.push(store);
  const credentials = join(dir, "credentials.json");
  const secrets = createPublishSecrets(
    createCredentialStore(credentials, reversingCipher(keychain)),
  );
  const site: Pick<SiteStore, "withStore"> = {
    withStore: async (_kind, work, none) => (siteOpen ? work(store) : none("no-site")),
  };
  const keys = new Map([["5d6e7f80-1a2b-4c3d-8e4f-5a6b7c8d9e0f", "PRIVATE KEY TEXT"]]);
  const test = vi.fn<DestinationsDeps["test"]>(async () => ({ ok: true }));
  const fake = fakeIpc();
  publishDestinationsFeature({
    site: () => site,
    secrets,
    keys: { get: (handle) => keys.get(handle) },
    test,
  }).register?.(fake.ipc, trustedSender);
  type Save = Parameters<PublishApi["saveDestination"]>;
  const save = (draft: Save[1], signIn: Save[2], trust: Save[3] = { hostKey: HOST_KEY }) =>
    fake.invoke(publishChannels.saveDestination, SESSION, draft, signIn, trust);
  const list = () => fake.invoke(publishChannels.destinations, SESSION);
  return { store, path, credentials, secrets, invoke: fake.invoke, save, list, test };
}

/** The id of the destination a save gave back. */
function savedId(result: ResponseOf<typeof publishChannels.saveDestination>): string {
  if (result.status !== "saved") throw new Error(`Not saved: ${result.status}`);
  return result.destination.id;
}

describe("the destinations' calls (4.4a, ADR 0018 §2)", () => {
  it("adds a destination: its settings to the site file, its sign-in and trust never there", async () => {
    const { store, path, credentials, save, list } = handlers();
    expect(await list()).toEqual({ status: "listed", destinations: [] });

    const result = await save({ name: "My host", settings: sftp }, { password: PASSWORD });
    const id = savedId(result);

    expect(await list()).toEqual({
      status: "listed",
      destinations: [
        {
          destination: { id, name: "My host", kind: "file-transfer", settings: sftp },
          signIn: "saved",
          trust: { hostKey: HOST_KEY },
        },
      ],
    });
    store.close();
    open.splice(0);
    // Secrets never written to the .wforge (4.4a), nor the trust kept beside them (S2).
    const file = readFileSync(path);
    expect(file.includes(PASSWORD)).toBe(false);
    expect(file.includes(HOST_KEY)).toBe(false);
    expect(file.includes("ftp.example.com")).toBe(true);
    // And the keychain's file holds it encrypted, never as typed.
    expect(readFileSync(credentials, "utf8")).not.toContain(PASSWORD);
  });

  it("keeps the saved sign-in through an edit only while it is the same place (S2)", async () => {
    const { save, list, secrets, store } = handlers();
    const id = savedId(await save({ name: "My host", settings: sftp }, { password: PASSWORD }));

    // Renamed, another folder: the sign-in stays.
    const renamed = await save(
      { id, name: "Shop", settings: { ...sftp, folder: "/shop" } },
      { keep: true },
    );
    expect(renamed).toMatchObject({ status: "saved", destination: { name: "Shop" } });
    const destination = store.readMeta("publishDestinations")[0];
    if (destination === undefined) throw new Error("No destination");
    expect((await secrets.signInFor(store.info.projectId, destination))?.signIn).toEqual({
      password: PASSWORD,
    });

    // Another host, or another host key: typed again, and nothing changed meanwhile.
    for (const [settings, trust] of [
      [{ ...sftp, host: "evil.example" }, { hostKey: HOST_KEY }],
      [sftp, { hostKey: `SHA256:${"b".repeat(43)}` }],
    ] as const) {
      expect(await save({ id, name: "Shop", settings }, { keep: true }, trust)).toEqual({
        status: "sign-in-needed",
      });
    }
    expect(await list()).toMatchObject({
      destinations: [{ destination: { name: "Shop" }, signIn: "saved" }],
    });
    // A new destination has nothing to keep.
    expect(await save({ name: "New", settings: sftp }, { keep: true })).toEqual({
      status: "sign-in-needed",
    });
  });

  it("saves an SFTP key by its handle, and refuses a handle no key is held under", async () => {
    const { save, secrets, store } = handlers();
    const settings = { ...sftp, signIn: "key" as const };
    const handle = "5d6e7f80-1a2b-4c3d-8e4f-5a6b7c8d9e0f";

    savedId(await save({ name: "Key", settings }, { keyHandle: handle, passphrase: "pass" }));
    const destination = store.readMeta("publishDestinations")[0];
    if (destination === undefined) throw new Error("No destination");
    expect((await secrets.signInFor(store.info.projectId, destination))?.signIn).toEqual({
      privateKey: "PRIVATE KEY TEXT",
      passphrase: "pass",
    });

    const gone = { keyHandle: "6e7f8091-2b3c-4d4e-9f50-6b7c8d9e0f1a" };
    expect(await save({ name: "Lost", settings }, gone)).toEqual({
      status: "failed",
      reason: "bad-key",
    });
    expect(store.readMeta("publishDestinations")).toHaveLength(1);
  });

  it("removes a destination with its sign-in", async () => {
    const { save, invoke, list, secrets, store } = handlers();
    const id = savedId(await save({ name: "My host", settings: sftp }, { password: PASSWORD }));
    const [destination] = store.readMeta("publishDestinations");

    expect(await invoke(publishChannels.removeDestination, SESSION, id)).toEqual({
      status: "removed",
    });
    expect(await list()).toEqual({ status: "listed", destinations: [] });
    if (destination === undefined) throw new Error("No destination");
    expect(await secrets.signInFor(store.info.projectId, destination)).toBeUndefined();
  });

  it("marks the destination the site was last published to, by the newest publish (#1744)", async () => {
    const { save, invoke, list, store } = handlers();
    const first = savedId(await save({ name: "Live", settings: sftp }, { password: PASSWORD }));
    const second = savedId(
      await save(
        { name: "Old host", settings: { ...sftp, host: "ftp.old.example" } },
        {
          password: PASSWORD,
        },
      ),
    );
    const marked = async () => {
      const listed = await list();
      if (!("destinations" in listed)) throw new Error(`Not listed: ${listed.status}`);
      return listed.destinations
        .filter(({ lastPublished }) => lastPublished === true)
        .map(({ destination }) => destination.id);
    };
    const published = (destinationId: string, publishedAt: string) =>
      store.saveVersion("", "on-publish", {
        publishedTo: { destinationId, publishedAt, check: "live" },
      });

    // None before the first publish.
    expect(await marked()).toEqual([]);
    // The newest of several, whichever version was saved last.
    published(second, "2026-12-05T09:00:00.000Z");
    published(first, "2026-12-01T09:00:00.000Z");
    expect(await marked()).toEqual([second]);
    // A republish of an older version counts by when it went live.
    const older = published(first, "2026-11-20T09:00:00.000Z");
    store.recordPublish(older.id, {
      destinationId: first,
      publishedAt: "2026-12-06T09:00:00.000Z",
      check: "live",
    });
    expect(await marked()).toEqual([first]);
    // Removed since: no one is marked, and the dialog gives the first its primary.
    expect(await invoke(publishChannels.removeDestination, SESSION, first)).toEqual({
      status: "removed",
    });
    expect(await marked()).toEqual([]);
  });

  it("refuses more destinations than a site may have", async () => {
    const { save, store } = handlers();
    store.writeMeta(
      "publishDestinations",
      Array.from({ length: PUBLISH_DESTINATIONS_MAX }, (_, n) => ({
        id: `6f1c1b6e-8a3e-4c1e-9d55-${n.toString(16).padStart(12, "0")}`,
        name: `Host ${n}`,
        kind: "file-transfer" as const,
        settings: sftp,
      })),
    );

    expect(await save({ name: "One more", settings: sftp }, { password: PASSWORD })).toEqual({
      status: "failed",
      reason: "full",
    });
  });

  describe("two saves under way at once (#2522)", () => {
    it("keeps both rows: the list is read again once each sign-in is known", async () => {
      const { save, list } = handlers();
      const [first, second] = await Promise.all([
        save({ name: "My host", settings: sftp }, { password: PASSWORD }),
        save({ name: "Backup", settings: { ...sftp, folder: "/backup" } }, { password: PASSWORD }),
      ]);

      const listed = await list();
      if (listed.status !== "listed") throw new Error(listed.status);
      expect(listed.destinations.map(({ destination }) => destination.id).sort()).toEqual(
        [savedId(first), savedId(second)].sort(),
      );
      expect(listed.destinations.every(({ signIn }) => signIn === "saved")).toBe(true);
    });

    it("refuses the second of two the same, its sign-in never stored", async () => {
      const { save, list, secrets } = handlers();
      const stored = vi.spyOn(secrets, "save");
      const results = await Promise.all([
        save({ name: "My host", settings: sftp }, { password: PASSWORD }),
        save({ name: "My host", settings: sftp }, { password: PASSWORD }),
      ]);

      expect(results.map(({ status }) => status)).toEqual(["saved", "failed"]);
      expect(results[1]).toEqual({ status: "failed", reason: "duplicate" });
      const listed = await list();
      expect(listed.status === "listed" ? listed.destinations.length : 0).toBe(1);
      expect(stored).toHaveBeenCalledOnce();
    });

    it("adds one that differs only in its name: not a duplicate", async () => {
      const { save } = handlers();
      await save({ name: "My host", settings: sftp }, { password: PASSWORD });
      expect(
        (await save({ name: "Same host", settings: sftp }, { password: PASSWORD })).status,
      ).toBe("saved");
    });

    it("refuses the one that would pass the limit, counted from the list as it is now", async () => {
      const { save, store } = handlers();
      store.writeMeta(
        "publishDestinations",
        Array.from({ length: PUBLISH_DESTINATIONS_MAX - 1 }, (_, n) => ({
          id: `6f1c1b6e-8a3e-4c1e-9d55-${n.toString(16).padStart(12, "0")}`,
          name: `Host ${n}`,
          kind: "file-transfer" as const,
          settings: { ...sftp, folder: `/site-${n}` },
        })),
      );
      const results = await Promise.all([
        save({ name: "One more", settings: { ...sftp, folder: "/one" } }, { password: PASSWORD }),
        save({ name: "Two more", settings: { ...sftp, folder: "/two" } }, { password: PASSWORD }),
      ]);

      expect(results.map((result) => result.status).sort()).toEqual(["failed", "saved"]);
      expect(results).toContainEqual({ status: "failed", reason: "full" });
      expect(store.readMeta("publishDestinations")).toHaveLength(PUBLISH_DESTINATIONS_MAX);
    });

    it("refuses an edit whose destination was removed while its sign-in was found", async () => {
      const { save, invoke, store, secrets } = handlers();
      const id = savedId(await save({ name: "My host", settings: sftp }, { password: PASSWORD }));
      const found = Promise.withResolvers<Awaited<ReturnType<typeof secrets.signInFor>>>();
      const held = vi.spyOn(secrets, "signInFor").mockReturnValueOnce(found.promise);
      const stored = vi.spyOn(secrets, "save");

      const editing = save({ id, name: "Shop", settings: sftp }, { keep: true });
      await vi.waitFor(() => expect(held).toHaveBeenCalled());
      expect(await invoke(publishChannels.removeDestination, SESSION, id)).toEqual({
        status: "removed",
      });
      found.resolve({ signIn: { password: PASSWORD }, trust: { hostKey: HOST_KEY } });

      expect(await editing).toEqual({ status: "failed", reason: "unknown" });
      expect(stored).not.toHaveBeenCalled();
      expect(store.readMeta("publishDestinations")).toEqual([]);
    });

    it("puts back only its own row when its sign-in can't be stored", async () => {
      const { save, store, secrets } = handlers();
      vi.spyOn(secrets, "save").mockRejectedValueOnce(new Error("keychain locked"));
      const [failed, saved] = await Promise.all([
        save({ name: "My host", settings: sftp }, { password: PASSWORD }),
        save({ name: "Backup", settings: { ...sftp, folder: "/backup" } }, { password: PASSWORD }),
      ]);

      expect(failed.status).toBe("failed");
      expect(store.readMeta("publishDestinations").map(({ id }) => id)).toEqual([savedId(saved)]);
    });
  });

  it("saves nothing without a keychain, nor to a read-only site, nor for a site gone", async () => {
    const noKeychain = handlers({ keychain: false });
    expect(
      await noKeychain.save({ name: "My host", settings: sftp }, { password: PASSWORD }),
    ).toEqual({
      status: "failed",
      reason: "no-keychain",
    });
    // The list went back as it was.
    expect(noKeychain.store.readMeta("publishDestinations")).toEqual([]);

    const readOnly = handlers({ readOnly: true });
    expect(
      await readOnly.save({ name: "My host", settings: sftp }, { password: PASSWORD }),
    ).toEqual({
      status: "failed",
      reason: "read-only",
    });

    const closed = handlers({ siteOpen: false });
    expect(await closed.list()).toEqual({ status: "failed", reason: "no-site" });
    expect(await closed.save({ name: "My host", settings: sftp }, { password: PASSWORD })).toEqual({
      status: "failed",
      reason: "no-site",
    });
  });

  it("tests a saved destination with its sign-in, only as it was saved (S2)", async () => {
    const { save, invoke, test } = handlers();
    const id = savedId(await save({ name: "My host", settings: sftp }, { password: PASSWORD }));
    type TestSaved = Parameters<PublishApi["testSavedDestination"]>;
    const testSaved = (settings: TestSaved[2], trust: TestSaved[3] = { hostKey: HOST_KEY }) =>
      invoke(publishChannels.testSavedDestination, SESSION, id, settings, trust);

    expect(await testSaved({ ...sftp, folder: "/shop" })).toEqual({ ok: true });
    expect(test).toHaveBeenCalledExactlyOnceWith(
      { ...sftp, folder: "/shop" },
      { password: PASSWORD },
      { hostKey: HOST_KEY },
    );

    expect(await testSaved({ ...sftp, host: "evil.example" })).toEqual({
      ok: false,
      code: "unauthorized",
    });
    expect(
      await invoke(
        publishChannels.testSavedDestination,
        SESSION,
        "6e7f8091-2b3c-4d4e-9f50-6b7c8d9e0f1a",
        sftp,
        { hostKey: HOST_KEY },
      ),
    ).toEqual({ ok: false, code: "unauthorized" });
    expect(test).toHaveBeenCalledOnce();
  });
});
