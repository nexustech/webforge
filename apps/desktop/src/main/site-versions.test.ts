import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSite } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { TEST_DIR_REMOVAL } from "@webforge/test-utils/vitest";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { SiteStore } from "./site-store.js";
import { listVersions, saveVersionIn } from "./site-versions.js";

let dir: string;
let store: ProjectStore;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "webforge-site-versions-"));
  store = ProjectStore.create(join(dir, "Bakery.wforge"), { name: "Bakery" });
});

afterEach(() => {
  store.close();
  rmSync(dir, TEST_DIR_REMOVAL);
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
    thumbnail: undefined,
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
  // Only the store is needed, on the side a list reads.
  const site = {
    withStore: async <T>(_kind: unknown, work: (open: ProjectStore) => T) => work(store),
  };

  const listed = await listVersions(site as unknown as SiteStore);
  expect(
    listed.status === "ok" ? listed.versions.map(({ id, keptBy }) => [id, keptBy]) : [],
  ).toEqual([
    [published.id, "live-site"],
    [daily.id, undefined],
    [mine.id, undefined],
  ]);
});
