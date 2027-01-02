import { join } from "node:path";
import { createSite } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SiteStore } from "./site-store.js";
import { listVersions, saveVersionIn } from "./site-versions.js";

const tempDir = tempDirFactory("webforge-site-versions-");
let dir: string;
let store: ProjectStore;

beforeEach(() => {
  dir = tempDir();
  store = ProjectStore.create(join(dir, "Bakery.wforge"), { name: "Bakery" });
});

afterEach(() => {
  store.close();
});

it("saves 4.5's on-publish version from the documents the publish read, with its record", () => {
  const site = createSite({
    name: "Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "404",
  });
  store.saveSite(site);
  // What a publish reads as it starts; the site is edited while it goes live.
  const documents = store.readManifest();
  store.saveSite({
    ...site,
    settings: { ...site.settings, general: { ...site.settings.general, name: "Rosa's" } },
  });
  const publishedTo = {
    destinationId: "netlify-1",
    publishedAt: "2026-11-06T10:00:00.000Z",
    check: "live" as const,
  };

  const saved = saveVersionIn(store, {
    name: "",
    reason: "on-publish",
    kept: 5,
    documents,
    publishedTo,
  });

  expect(saved).toMatchObject({ kind: "auto", reason: "on-publish", publishedTo });
  // The site as the publish read it, not as it was edited since.
  expect(store.readVersionSite(saved.id)?.settings.general.name).toBe("Bakery");
});

it("marks the live site's version as kept by it only when Webforge saved it (#1494)", async () => {
  store.saveSite(
    createSite({ name: "Bakery", language: "en", homeTitle: "Home", notFoundTitle: "404" }),
  );
  const mine = store.saveVersion("Spring menu", "manual");
  store.recordPublish(mine.id, {
    destinationId: "netlify-1",
    publishedAt: "2026-11-06T10:00:00.000Z",
    check: "live",
  });
  const daily = store.saveVersion("", "daily");
  const published = store.saveVersion("", "on-publish");
  store.recordPublish(published.id, {
    destinationId: "netlify-1",
    publishedAt: "2026-11-07T10:00:00.000Z",
    check: "live",
  });
  // Sent, and may not be live: the person can keep it (#3178).
  const sent = store.saveVersion("", "on-publish");
  // Only the store is needed, on the side a list reads.
  const site = {
    withStore: async <T>(_kind: unknown, work: (open: ProjectStore) => T) => work(store),
  };

  const keptBy = async () => {
    const listed = await listVersions(site as unknown as SiteStore, () => new Set());
    return listed.status === "ok" ? listed.versions.map(({ id, keptBy }) => [id, keptBy]) : [];
  };
  const others = [
    [daily.id, undefined],
    [mine.id, undefined],
  ];
  expect(await keptBy()).toEqual([[sent.id, undefined], [published.id, "live-site"], ...others]);
  // Theirs republished since is the live one, and theirs are always kept.
  store.recordPublish(mine.id, {
    destinationId: "netlify-1",
    publishedAt: "2026-11-08T10:00:00.000Z",
    check: "live",
  });
  expect(await keptBy()).toEqual([[sent.id, undefined], [published.id, undefined], ...others]);
});

describe("what Clean up would give back, as the list suggests it (#2247)", () => {
  const MB = 1024 * 1024;
  /** The list of `open`'s versions, keeping `keep` as a clean-up would. */
  const listOf = (open: ProjectStore, keep: ReadonlySet<string> = new Set()) =>
    listVersions(
      {
        withStore: async <T>(_kind: unknown, work: (each: ProjectStore) => T) => work(open),
      } as unknown as SiteStore,
      () => keep,
    );
  /**
   * The site file `name`, reopened with `bytes` of garbage stored before this opening; its hash.
   */
  function reopenedWith(bytes: number, name = "Bakery.wforge"): string {
    store.saveSite(
      createSite({ name: "Bakery", language: "en", homeTitle: "Home", notFoundTitle: "404" }),
    );
    const garbage = store.putBlob(new Uint8Array(bytes).fill(7), "image/png");
    store.close();
    store = ProjectStore.open(join(dir, name));
    return garbage;
  }

  it("suggests it once a site opens with enough garbage, and not with too little", async () => {
    reopenedWith(8 * MB);
    const listed = await listOf(store);
    expect(listed.status === "ok" && listed.cleanUpFrees).toBeGreaterThanOrEqual(8 * MB);

    store.close();
    store = ProjectStore.create(join(dir, "Small.wforge"), { name: "Small" });
    reopenedWith(MB, "Small.wforge");
    expect(await listOf(store)).not.toHaveProperty("cleanUpFrees");
  });

  it("leaves out what a clean-up keeps, and suggests nothing for a read-only site", async () => {
    const garbage = reopenedWith(8 * MB);
    expect(await listOf(store, new Set([garbage]))).not.toHaveProperty("cleanUpFrees");

    store.close();
    store = ProjectStore.open(join(dir, "Bakery.wforge"), { readOnly: true });
    expect(await listOf(store)).not.toHaveProperty("cleanUpFrees");
  });

  it("leaves out this sitting's own leftovers, which the close gives back by itself", async () => {
    store.saveSite(
      createSite({ name: "Bakery", language: "en", homeTitle: "Home", notFoundTitle: "404" }),
    );
    store.putBlob(new Uint8Array(8 * MB).fill(7), "image/png");
    expect(await listOf(store)).not.toHaveProperty("cleanUpFrees");

    // Opened again with them still there (a close cut short): suggested then.
    store.close();
    store = ProjectStore.open(join(dir, "Bakery.wforge"));
    expect(await listOf(store)).toHaveProperty("cleanUpFrees");
  });

  it("lists the versions without the suggestion when it can't be worked out", async () => {
    reopenedWith(8 * MB);
    vi.spyOn(store, "reclaimable").mockImplementation(() => {
      throw new Error("disk gone");
    });

    const listed = await listOf(store);
    expect(listed).toMatchObject({ status: "ok", versions: [] });
    expect(listed).not.toHaveProperty("cleanUpFrees");
  });
});
