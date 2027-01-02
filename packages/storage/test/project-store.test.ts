import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_EXPORT_CHOICES,
  type ExportChoices,
  type PublishDestination,
} from "@webforge/model";
import { siteNamed, testHash, testSite } from "@webforge/model/testing";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { hardenConnection } from "../src/connection.js";
import {
  APPLICATION_ID,
  FORMAT_VERSION,
  ProjectFileError,
  type ProjectFileErrorCode,
  ProjectStore,
  ReadOnlyProjectError,
} from "../src/index.js";
import { collectGarbageAt } from "./support/collect-garbage.js";

const tempDir = tempDirFactory();

function newProjectPath(): string {
  return join(tempDir(), "site.wforge");
}

function createProject(path = newProjectPath()): string {
  ProjectStore.create(path, { name: "Rosa's Bakery" }).close();
  return path;
}

/** Changes a closed project with a raw connection, as another program could. */
function tamper(path: string, change: (db: Database.Database) => void): void {
  const db = new Database(path);
  try {
    change(db);
  } finally {
    db.close();
  }
}

function openResult(path: string): ProjectFileErrorCode | "opened" {
  try {
    ProjectStore.open(path).close();
    return "opened";
  } catch (error) {
    if (error instanceof ProjectFileError) {
      return error.code;
    }
    throw error;
  }
}

function blobCount(path: string): number {
  const db = new Database(path, { readonly: true });
  try {
    return Number(db.prepare("SELECT count(*) FROM blobs").pluck().get());
  } finally {
    db.close();
  }
}

describe("ProjectStore.create", () => {
  it("creates an empty project that opens with its metadata", () => {
    const path = newProjectPath();
    const created = ProjectStore.create(path, { name: "Rosa's Bakery" });
    const info = created.info;
    created.close();

    const store = ProjectStore.open(path);
    expect(store.info).toEqual(info);
    expect(info.name).toBe("Rosa's Bakery");
    expect(info.formatVersion).toBe(FORMAT_VERSION);
    expect(info.projectId).toMatch(/^[0-9a-f-]{36}$/);
    expect(Date.parse(info.createdAt)).not.toBeNaN();
    expect(store.readDocuments()).toEqual([]);
    expect(store.listVersions()).toEqual([]);
    store.close();
  });

  it("marks the file with the Webforge application id and the rollback journal", () => {
    const path = createProject();
    const db = new Database(path, { readonly: true });
    expect(db.pragma("application_id", { simple: true })).toBe(APPLICATION_ID);
    expect(db.pragma("journal_mode", { simple: true })).toBe("delete");
    db.close();
  });

  it("replaces an existing file and leaves no temporary files", () => {
    const path = newProjectPath();
    writeFileSync(path, "old content");

    createProject(path);

    expect(openResult(path)).toBe("opened");
    expect(readdirSync(join(path, ".."))).toEqual(["site.wforge"]);
  });

  it("cleans up when the project cannot be written", () => {
    const dir = tempDir();
    const path = join(dir, "missing-folder", "site.wforge");

    expect(() => ProjectStore.create(path, { name: "Site" })).toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe("ProjectStore documents", () => {
  it("commits puts and deletes and reads them back after reopening", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.commit([
      { type: "put", id: "page:home", kind: "page", content: { title: "Home", sections: [] } },
      { type: "put", id: "page:about", kind: "page", content: { title: "About" } },
      { type: "put", id: "theme", kind: "theme", content: { primary: "#c0ffee" } },
    ]);
    store.commit([
      { type: "put", id: "page:home", kind: "page", content: { title: "Welcome" } },
      { type: "delete", id: "page:about" },
    ]);
    store.close();

    const reopened = ProjectStore.open(path);
    expect(reopened.readDocuments()).toEqual([
      { id: "page:home", kind: "page", content: { title: "Welcome" } },
      { id: "theme", kind: "theme", content: { primary: "#c0ffee" } },
    ]);
    expect(reopened.readDocument("page:home")?.content).toEqual({ title: "Welcome" });
    expect(reopened.readDocument("page:about")).toBeUndefined();
    reopened.close();
  });

  it("applies all changes of a commit or none", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.commit([{ type: "put", id: "page:home", kind: "page", content: { title: "Home" } }]);

    // A value JSON cannot represent makes the second change throw half-way through the commit.
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() =>
      store.commit([
        { type: "put", id: "page:home", kind: "page", content: { title: "Changed" } },
        { type: "put", id: "page:bad", kind: "page", content: cyclic as never },
      ]),
    ).toThrow();

    expect(store.readDocuments()).toEqual([
      { id: "page:home", kind: "page", content: { title: "Home" } },
    ]);
    store.close();
  });

  it("has the name its settings have, from each commit of them and as it opens (#3147)", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    // No site yet: the name it was created with.
    expect(store.info.name).toBe("Rosa's Bakery");

    store.saveSite(siteNamed("Rosa's"));
    expect(store.info.name).toBe("Rosa's");
    store.commit([{ type: "put", id: "page:home", kind: "page", content: { title: "Home" } }]);
    expect(store.info.name).toBe("Rosa's");
    store.saveSite(siteNamed("Rosa's Café"));
    expect(store.info.name).toBe("Rosa's Café");
    store.close();

    const reopened = ProjectStore.open(path);
    expect(reopened.info.name).toBe("Rosa's Café");
    reopened.close();
  });

  it("keeps the name it has when a commit fails (#3147)", () => {
    const store = ProjectStore.open(createProject());
    store.saveSite(siteNamed("Rosa's"));
    const { settings } = siteNamed("Rosa's Café");
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;

    expect(() =>
      store.commit([
        { type: "put", id: "settings", kind: "settings", content: settings as never },
        { type: "put", id: "page:bad", kind: "page", content: cyclic as never },
      ]),
    ).toThrow();

    expect(store.info.name).toBe("Rosa's");
    store.close();
  });

  it("opens with the name it was created with when its site's can't be read (#3147)", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.commit([{ type: "put", id: "settings", kind: "settings", content: { general: [] } }]);
    store.close();
    const firstName = () => {
      const reopened = ProjectStore.open(path);
      expect(reopened.info.name).toBe("Rosa's Bakery");
      reopened.close();
    };
    firstName();

    // Nor when what's stored isn't JSON: the file opens, and reading its site says what's wrong.
    const content = Buffer.from("not JSON");
    const hash = createHash("sha256").update(content).digest("hex");
    tamper(path, (db) => {
      db.prepare("INSERT INTO blobs (hash, mime, size, data) VALUES (?, ?, ?, ?)").run(
        hash,
        "application/json",
        content.length,
        content,
      );
      db.prepare("UPDATE documents SET blob_hash = ? WHERE id = 'settings'").run(hash);
      // No fingerprint, as from a tool that doesn't keep one, so only the JSON is wrong.
      db.pragma("user_version = 0");
    });
    firstName();
  });

  it("stores identical content once", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.commit([
      { type: "put", id: "page:a", kind: "page", content: { same: true } },
      { type: "put", id: "page:b", kind: "page", content: { same: true } },
    ]);
    store.close();

    expect(blobCount(path)).toBe(1);
  });

  it("leaves no side files next to the project between commits", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.commit([{ type: "put", id: "page:home", kind: "page", content: {} }]);

    expect(readdirSync(join(path, ".."))).toEqual(["site.wforge"]);
    store.close();
  });
});

describe("ProjectStore blobs", () => {
  it("stores binary data once, under the SHA-256 hash of its bytes", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]);

    const hash = store.putBlob(bytes, "image/png");
    expect(hash).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(store.putBlob(bytes, "image/png")).toBe(hash);
    store.close();

    const reopened = ProjectStore.open(path);
    const blob = reopened.readBlob(hash);
    expect(blob?.mime).toBe("image/png");
    expect(Array.from(blob?.data ?? [])).toEqual(Array.from(bytes));
    expect(reopened.readBlob(testHash("0"))).toBeUndefined();
    reopened.close();
    expect(blobCount(path)).toBe(1);
  });
});

describe("ProjectStore versions", () => {
  it("saves versions that keep the documents as they were", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.commit([{ type: "put", id: "page:home", kind: "page", content: { title: "One" } }]);
    const first = store.saveVersion("Before redesign", "manual");
    store.commit([
      { type: "put", id: "page:new", kind: "page", content: { title: "New" } },
      { type: "put", id: "page:home", kind: "page", content: { title: "Two" } },
    ]);
    const second = store.saveVersion("Daily", "daily");
    store.close();

    const reopened = ProjectStore.open(path);
    expect(reopened.listVersions()).toEqual([second, first]);
    expect(first).toMatchObject({ name: "Before redesign", kind: "manual" });
    expect(reopened.readVersion(first.id)).toEqual([
      { id: "page:home", kind: "page", content: { title: "One" } },
    ]);
    expect(reopened.readVersion(second.id)).toEqual([
      { id: "page:home", kind: "page", content: { title: "Two" } },
      { id: "page:new", kind: "page", content: { title: "New" } },
    ]);
    expect(reopened.readVersion("no-such-version")).toBeUndefined();
    reopened.close();
  });

  it("keeps any document id and the working copy's order in versions", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    // "__proto__" must stay an ordinary key; "～" (U+FF5E) sorts before "😀" as UTF-8 bytes but
    // after it as UTF-16 code units.
    store.commit(
      ["page:😀", "__proto__", "page:～", "10", "9"].map((id) => ({
        type: "put" as const,
        id,
        kind: "page",
        content: { id },
      })),
    );
    const version = store.saveVersion("All ids", "manual");

    expect(store.readVersion(version.id)).toEqual(store.readDocuments());
    expect(store.readDocuments().map((document) => document.id)).toEqual([
      "10",
      "9",
      "__proto__",
      "page:～",
      "page:😀",
    ]);
    store.close();
  });

  it("shares unchanged content between versions", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.commit([
      { type: "put", id: "page:home", kind: "page", content: { body: "x".repeat(100_000) } },
    ]);
    for (let i = 0; i < 20; i += 1) {
      store.saveVersion(`Version ${i}`, "daily");
    }
    store.close();

    expect(blobCount(path)).toBe(1);
  });

  it("refuses to open a project whose version manifest was tampered with (#295)", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    const version = store.saveVersion("v", "manual");
    store.close();
    tamper(path, (db) => {
      db.prepare("UPDATE versions SET manifest = ? WHERE id = ?").run("{}", version.id);
    });

    expect(openResult(path)).toBe("corrupt");
  });
});

describe("ProjectStore versions in storage format 2 (#664)", () => {
  /** A site of one page, whose text is `text`, with an image `image` it names. */
  const page = (text: string, image?: string) => ({
    type: "put" as const,
    id: "page:home",
    kind: "page" as const,
    content: { title: text, ...(image === undefined ? {} : { image }) },
  });

  it("saves why, the site format, its picture and where it was published", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.commit([
      { type: "put", id: "site", kind: "site", content: { formatVersion: 9 } },
      page("One"),
    ]);
    const picture = store.putBlob(new Uint8Array([9, 9, 9]), "image/png");
    const published = {
      destinationId: "d1",
      publishedAt: "2026-11-01T10:00:00.000Z",
      check: "different" as const,
      deploy: "abc",
    };
    const version = store.saveVersion("Published", "on-publish", {
      thumbnailHash: picture,
      publishedTo: published,
    });
    store.close();

    const reopened = ProjectStore.open(path);
    expect(reopened.listVersions()).toEqual([
      {
        id: version.id,
        name: "Published",
        kind: "auto",
        reason: "on-publish",
        createdAt: version.createdAt,
        siteFormat: 9,
        thumbnailHash: picture,
        publishedTo: published,
        renamed: undefined,
        kept: false,
        liveSite: true,
      },
    ]);
    // Republished later: the last publish is the one it records.
    const again = { ...published, check: "live" as const };
    expect(reopened.recordPublish(version.id, again)).toBe(true);
    expect(reopened.recordPublish("no-such-version", again)).toBe(false);
    expect(reopened.listVersions()[0]?.publishedTo).toEqual(again);
    reopened.close();
  });

  it("saves the documents read earlier, not the working copy as it is now (ADR 0018 §3)", () => {
    const store = ProjectStore.open(createProject());
    store.commit([page("As built")]);
    const built = store.readManifest();
    store.commit([page("Edited during the publish")]);

    const version = store.saveVersion("Published", "on-publish", { documents: built });

    expect(store.readVersion(version.id)).toEqual([
      { id: "page:home", kind: "page", content: { title: "As built" } },
    ]);
    expect(() =>
      store.saveVersion("Gone", "on-publish", {
        documents: [{ id: "page:home", kind: "page", hash: testHash("4") }],
      }),
    ).toThrow(expect.objectContaining({ name: "StoreWriteError", code: "version-part-gone" }));
    store.close();
  });

  it("deletes a version, and prunes Webforge's own down to the newest, never the person's", () => {
    const store = ProjectStore.open(createProject());
    store.commit([page("One")]);
    const mine = store.saveVersion("Mine", "manual");
    const daily = ["Monday", "Tuesday", "Wednesday"].map((day) => store.saveVersion(day, "daily"));
    const before = store.saveVersion("Before restoring", "before-restore");

    expect(store.pruneAutoVersions(2)).toBe(2);
    expect(store.listVersions().map((version) => version.name)).toEqual([
      "Before restoring",
      "Wednesday",
      "Mine",
    ]);
    expect(store.pruneAutoVersions(0)).toBe(2);
    expect(store.listVersions()).toEqual([mine]);
    expect(() => store.pruneAutoVersions(-1)).toThrow();

    expect(store.deleteVersion(mine.id)).toBe(true);
    expect(store.deleteVersion(daily[0]?.id ?? "")).toBe(false);
    expect(store.listVersions()).toEqual([]);
    expect(before.kind).toBe("auto");
    store.close();
  });

  it("keeps the newest version the site was published from when pruning (#664)", () => {
    const store = ProjectStore.open(createProject());
    store.commit([page("One")]);
    store.saveVersion("Published first", "on-publish");
    const live = store.saveVersion("Published again", "on-publish");
    for (const day of ["Monday", "Tuesday", "Wednesday"]) store.saveVersion(day, "daily");

    expect(store.pruneAutoVersions(2)).toBe(2);
    expect(store.listVersions().map((version) => version.name)).toEqual([
      "Wednesday",
      "Tuesday",
      "Published again",
    ]);
    expect(store.pruneAutoVersions(0)).toBe(2);
    expect(store.listVersions().map((version) => version.id)).toEqual([live.id]);
    store.close();
  });

  it("keeps the version republished most recently when pruning, older though it is (4.6b)", () => {
    const store = ProjectStore.open(createProject());
    store.commit([page("One")]);
    const at = (day: number) => ({
      destinationId: "d1",
      publishedAt: `2026-11-0${day}T10:00:00.000Z`,
      check: "live" as const,
    });
    const monday = store.saveVersion("Monday", "daily");
    const published = store.saveVersion("", "on-publish", { publishedTo: at(2) });
    for (const day of ["Wednesday", "Thursday"]) store.saveVersion(day, "daily");
    // Monday's version, republished after the publish: the live site came from it.
    store.recordPublish(monday.id, at(5));

    expect(store.pruneAutoVersions(0)).toBe(2);
    expect(store.listVersions().map((version) => version.id)).toEqual([published.id, monday.id]);
    store.close();
  });

  it("takes back a version sent and never live, unless the person made it theirs (#3178)", () => {
    const store = ProjectStore.open(createProject());
    store.commit([page("One")]);
    const sent = () => store.saveVersion("", "on-publish").id;
    const [plain, renamed, kept, live] = [sent(), sent(), sent(), sent()] as [
      string,
      string,
      string,
      string,
    ];
    store.updateVersion(renamed, { name: "Spring menu" });
    store.updateVersion(kept, { kept: true });
    store.recordPublish(live, {
      destinationId: "d1",
      publishedAt: "2027-01-02T10:00:00.000Z",
      check: "live",
    });
    const mine = store.saveVersion("Mine", "manual").id;
    for (const id of [plain, renamed, kept, live, mine, "no-such-version"]) {
      store.withdrawVersion(id);
    }

    expect(store.listVersions().map(({ id, reason, kind }) => [id, reason, kind])).toEqual([
      [mine, "manual", "manual"],
      [live, "on-publish", "auto"],
      [kept, "manual", "manual"],
      [renamed, "manual", "manual"],
    ]);
    // No longer one of Webforge's own, so never pruned.
    store.pruneAutoVersions(0);
    expect(store.listVersions().map(({ id }) => id)).toEqual([mine, live, kept, renamed]);
    store.close();
  });

  it("renames a version, and puts back the name it was saved with for an empty one (#1484)", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.commit([page("One")]);
    const before = store.saveVersion("Before deleting 3 pages", "before-site-wide");
    const mine = store.saveVersion("", "manual");

    expect(store.updateVersion(before.id, { name: "  The old menu  " })).toBe(true);
    expect(store.updateVersion(mine.id, { name: "Spring" })).toBe(true);
    expect(store.updateVersion("no-such-version", { name: "Spring" })).toBe(false);
    store.close();

    const reopened = ProjectStore.open(path);
    const names = () => reopened.listVersions().map(({ name, renamed }) => ({ name, renamed }));
    expect(names()).toEqual([
      { name: "", renamed: "Spring" },
      { name: "Before deleting 3 pages", renamed: "The old menu" },
    ]);
    reopened.updateVersion(before.id, { name: " " });
    reopened.updateVersion(mine.id, { name: "" });
    expect(names()).toEqual([
      { name: "", renamed: undefined },
      { name: "Before deleting 3 pages", renamed: undefined },
    ]);
    reopened.close();
  });

  it("never prunes a version the person keeps, nor counts it, until they stop keeping it (#1494)", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.commit([page("One")]);
    const mine = store.saveVersion("Mine", "manual");
    const [monday] = ["Monday", "Tuesday", "Wednesday"].map((day) =>
      store.saveVersion(day, "daily"),
    );
    const names = () => store.listVersions().map((version) => version.name);

    expect(store.updateVersion(monday?.id ?? "", { kept: true })).toBe(true);
    // The person's own are kept anyway: keeping one changes nothing.
    expect(store.updateVersion(mine.id, { kept: true })).toBe(true);
    expect(store.listVersions().map(({ name, kept }) => ({ name, kept }))).toEqual([
      { name: "Wednesday", kept: false },
      { name: "Tuesday", kept: false },
      { name: "Monday", kept: true },
      { name: "Mine", kept: false },
    ]);

    // Two kept of the ones not kept: Monday doesn't count, so nothing goes.
    expect(store.pruneAutoVersions(2)).toBe(0);
    store.saveVersion("Thursday", "daily");
    // The oldest not kept goes; Monday, older still, stays.
    expect(store.pruneAutoVersions(2)).toBe(1);
    expect(names()).toEqual(["Thursday", "Wednesday", "Monday", "Mine"]);

    // Stopped, it is pruned in its turn, with the next prune.
    store.updateVersion(monday?.id ?? "", { kept: false });
    expect(names()).toEqual(["Thursday", "Wednesday", "Monday", "Mine"]);
    expect(store.pruneAutoVersions(2)).toBe(1);
    expect(names()).toEqual(["Thursday", "Wednesday", "Mine"]);
    store.close();
  });

  it("keeps 20 kept versions and the 20 newest not kept, the oldest not kept going (#1494)", () => {
    const store = ProjectStore.open(createProject());
    store.commit([page("One")]);
    const kept = Array.from({ length: 20 }, (_, day) => store.saveVersion(`Kept ${day}`, "daily"));
    for (const version of kept) store.updateVersion(version.id, { kept: true });
    const rest = Array.from({ length: 20 }, (_, day) => store.saveVersion(`Day ${day}`, "daily"));
    expect(store.pruneAutoVersions(20)).toBe(0);

    store.saveVersion("Day 20", "daily");
    expect(store.pruneAutoVersions(20)).toBe(1);

    const ids = store.listVersions().map((version) => version.id);
    expect(ids).toHaveLength(40);
    expect(ids).not.toContain(rest[0]?.id);
    for (const version of kept) expect(ids).toContain(version.id);
    store.close();
  });

  it("says which versions the live site came from, as pruning keeps them (#1494)", () => {
    const store = ProjectStore.open(createProject());
    store.commit([page("One")]);
    const at = (day: number) => ({
      destinationId: "d1",
      publishedAt: `2026-11-0${day}T10:00:00.000Z`,
      check: "live" as const,
    });
    const monday = store.saveVersion("Monday", "daily");
    const first = store.saveVersion("", "on-publish", { publishedTo: at(2) });
    expect(first.liveSite).toBe(true);
    const second = store.saveVersion("", "on-publish", { publishedTo: at(3) });
    store.recordPublish(monday.id, at(5));
    store.saveVersion("Thursday", "daily");

    const live = () =>
      store
        .listVersions()
        .filter((version) => version.liveSite)
        .map((version) => version.id);
    // The newest on-publish one, and Monday's, republished since.
    expect(live()).toEqual([second.id, monday.id]);
    expect(store.pruneAutoVersions(0)).toBe(2);
    expect(store.listVersions().map((version) => version.id)).toEqual(live());
    store.close();
  });

  it("refuses to rename or keep a version on a site opened read-only", () => {
    const path = createProject();
    const writer = ProjectStore.open(path);
    writer.commit([page("One")]);
    const version = writer.saveVersion("Daily", "daily");
    writer.close();

    const store = ProjectStore.open(path, { readOnly: true });
    expect(() => store.updateVersion(version.id, { name: "New" })).toThrow(ReadOnlyProjectError);
    expect(() => store.updateVersion(version.id, { kept: true })).toThrow(ReadOnlyProjectError);
    store.close();
  });

  it("reads a version's manifest as the working copy's is read, for a republish to hold", () => {
    const store = ProjectStore.open(createProject());
    expect(store.readVersionManifest("no-such-version")).toBeUndefined();
    store.commit([page("Then")]);
    const then = store.readManifest();
    const version = store.saveVersion("Then", "manual");
    store.commit([page("Now")]);

    expect(store.readVersionManifest(version.id)).toEqual(then);
    store.close();
  });

  it("says how much space the versions keep, all of them and each alone", () => {
    const store = ProjectStore.open(createProject());
    const old = store.putBlob(new Uint8Array(1000), "image/png");
    const shared = store.putBlob(new Uint8Array(300).fill(1), "image/png");
    const picture = store.putBlob(new Uint8Array(50).fill(2), "image/png");
    store.commit([page("Old", old)]);
    const first = store.saveVersion("First", "manual", { thumbnailHash: picture });
    const firstPage = store.readManifest()[0];
    store.commit([page("Shared", shared)]);
    const second = store.saveVersion("Second", "daily");
    const third = store.saveVersion("Third", "daily");
    store.commit([page("Now")]);
    const pageSize = (text: string, image: string) => JSON.stringify({ title: text, image }).length;

    const space = store.versionSpace();

    expect(space.versions).toEqual([
      // The page and image the second and third share is neither's alone.
      { id: third.id, bytes: 0 },
      { id: second.id, bytes: 0 },
      { id: first.id, bytes: 1000 + 50 + pageSize("Old", old) },
    ]);
    expect(space.bytes).toBe(1000 + 50 + 300 + pageSize("Old", old) + pageSize("Shared", shared));
    expect(firstPage?.id).toBe("page:home");
    store.close();
  });

  it("says which blobs a manifest's documents reach: their own, and those they name (4.6)", () => {
    const store = ProjectStore.open(createProject());
    const image = store.putBlob(new Uint8Array(10), "image/png");
    const other = store.putBlob(new Uint8Array(20), "image/png");
    store.commit([page("With image", image)]);
    const held = store.readManifest();
    store.commit([page("Now", other)]);

    const reached = store.blobsReachedBy(held);

    expect(reached).toEqual(new Set([...held.map(({ hash }) => hash), image]));
    expect(reached.has(other)).toBe(false);
    store.close();
  });

  it("keeps a version's picture when cleaning up, and lets it go with the version", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.commit([page("One")]);
    const picture = store.putBlob(new Uint8Array([7, 7]), "image/png");
    const version = store.saveVersion("With a picture", "manual", { thumbnailHash: picture });

    expect(collectGarbageAt(path).blobs).toBe(0);
    expect(store.hasBlob(picture)).toBe(true);
    store.deleteVersion(version.id);
    expect(collectGarbageAt(path).blobs).toBe(1);
    expect(store.hasBlob(picture)).toBe(false);
    store.close();
  });

  it("gives a saved version its picture later, kept when cleaning up, and none for a version that's gone (#1561)", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.commit([page("One")]);
    const version = store.saveVersion("Picture later", "manual");
    expect(store.listVersions()[0]?.thumbnailHash).toBeUndefined();

    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1]);
    expect(store.setVersionThumbnail(version.id, jpeg)).toBe(true);
    const hash = store.listVersions()[0]?.thumbnailHash ?? "";
    const blob = store.readBlob(hash);
    expect(blob?.mime).toBe("image/jpeg");
    expect([...(blob?.data ?? [])]).toEqual([...jpeg]);
    expect(collectGarbageAt(path).blobs).toBe(0);
    // Nothing for a version that isn't there, and no picture left behind for it.
    expect(store.setVersionThumbnail("no-such-version", new Uint8Array([9]))).toBe(false);
    expect(collectGarbageAt(path).blobs).toBe(0);
    store.close();
    // The file opens with its content check passing.
    const reopened = ProjectStore.open(path);
    expect(reopened.listVersions()[0]?.thumbnailHash).toBe(hash);
    reopened.close();
  });

  it("reads a version's site migrated and checked, as the site is read", () => {
    const store = ProjectStore.open(createProject());
    expect(store.readVersionSite("no-such-version")).toBeUndefined();
    store.commit([page("Not a site")]);
    const version = store.saveVersion("Broken", "manual");

    expect(() => store.readVersionSite(version.id)).toThrow();
    store.close();
  });

  it("reads the pages' titles by their files, each stored page once, passing over what it can't read (#3197)", () => {
    const store = ProjectStore.open(createProject());
    const named = (id: string, slug: string, title: string, more: object = {}) => ({
      type: "put" as const,
      id: `page:${id}`,
      kind: "page" as const,
      content: { id, kind: "page", slug, title, ...more },
    });
    const [home, about, post] = ["homepage00000000", "aboutpage0000000", "postpage00000000"];
    store.commit([
      { type: "put", id: "site", kind: "site", content: { homePageId: home } },
      named(home ?? "", "home", "Home"),
      named(about ?? "", "about", "About"),
      named(post ?? "", "opening", "We're open", { folder: "blog" }),
      page("Not a site's page"),
    ]);
    const version = store.saveVersion("Before", "manual");
    store.commit([named(about ?? "", "about-us", "About Us")]);

    const read = new Map();
    expect(Object.fromEntries(store.readPageTitles(version.id, read))).toEqual({
      "index.html": "Home",
      "about.html": "About",
      "blog/opening.html": "We're open",
    });
    expect(read.size).toBe(4);
    expect(store.readPageTitles(undefined, read).get("about-us.html")).toBe("About Us");
    expect(read.size).toBe(5);
    // A page read before is taken from there.
    for (const hash of read.keys()) read.set(hash, undefined);
    expect(store.readPageTitles(version.id, read).size).toBe(0);

    expect(store.readPageTitles("no-such-version").size).toBe(0);
    store.commit([{ type: "put", id: "site", kind: "site", content: {} }]);
    expect(store.readPageTitles(undefined).size).toBe(0);
    store.close();
  });

  it("shows a version whose publish record it can't read as never published", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    const version = store.saveVersion("v", "on-publish");
    store.close();
    tamper(path, (db) => {
      db.prepare("UPDATE versions SET published_to = ? WHERE id = ?").run("{not json", version.id);
    });

    const reopened = ProjectStore.open(path);
    expect(reopened.listVersions()[0]?.publishedTo).toBeUndefined();
    // Pruning reads it as none, and keeps a version published since over it (4.6b).
    reopened.commit([page("Later")]);
    const later = reopened.saveVersion("", "daily", {
      publishedTo: {
        destinationId: "d1",
        publishedAt: "2026-11-05T10:00:00.000Z",
        check: "live",
      },
    });
    reopened.saveVersion("", "daily");
    expect(reopened.pruneAutoVersions(0)).toBe(1);
    expect(reopened.listVersions().map(({ id }) => id)).toEqual([later.id, version.id]);
    reopened.close();
  });

  it("takes no version whose publish record it can't read for the live site's (#1494)", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    const monday = store.saveVersion("Monday", "daily");
    store.close();
    tamper(path, (db) => {
      db.prepare("UPDATE versions SET published_to = ? WHERE id = ?").run("{not json", monday.id);
    });

    const reopened = ProjectStore.open(path);
    // So its menu offers Keep, and pruning deletes it in its turn.
    expect(reopened.listVersions()[0]?.liveSite).toBe(false);
    expect(reopened.pruneAutoVersions(0)).toBe(1);
    reopened.close();
  });

  it("refuses to open a project whose version's picture is missing (#295)", () => {
    const path = createProject();
    tamper(path, (db) => {
      db.pragma("foreign_keys = OFF");
      db.prepare(
        `INSERT INTO versions (id, name, kind, created_at, format_version, manifest, reason,
           site_format, thumbnail_hash)
         VALUES ('v', 'v', 'manual', '2026-11-01T10:00:00.000Z', 2, '{"documents":[]}', 'manual',
           1, ?)`,
      ).run(testHash("5"));
    });

    expect(openResult(path)).toBe("corrupt");
  });
});

describe("ProjectStore.open with untrusted files", () => {
  it("reports a missing file", () => {
    expect(openResult(join(tempDir(), "nothing-here.wforge"))).toBe("not-found");
  });

  it("rejects a file that is not a database", () => {
    const path = newProjectPath();
    writeFileSync(path, "This is a text file, not a project. ".repeat(100));
    expect(openResult(path)).toBe("not-a-project");
  });

  it("rejects an empty file and a database from another program", () => {
    const empty = newProjectPath();
    writeFileSync(empty, "");
    expect(openResult(empty)).toBe("not-a-project");

    const other = join(tempDir(), "other.wforge");
    tamper(other, (db) => db.exec("CREATE TABLE notes (text TEXT)"));
    expect(openResult(other)).toBe("not-a-project");
  });

  it("reports a project whose header's schema format number is damaged as damaged (5.6)", () => {
    const path = createProject();
    const bytes = readFileSync(path);
    // Bytes 44-47: the schema format number, 1 to 4. The fuzzing test found 5 failing raw.
    bytes.writeUInt32BE(5, 44);
    writeFileSync(path, bytes);

    expect(openResult(path)).toBe("corrupt");
  });

  it("reports damage found after opening, when a read reaches it, as damaged (#807)", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    const version = store.saveVersion("Before the menu", "manual");
    store.close();
    // The version's row, found by its id and name side by side (the id's index entry has no name).
    // Before its record header (the header's size, then each column's type) is its rowid, 1. Made
    // 0, the id's index entry points at a row that isn't there. Opening's quick check doesn't
    // compare an index with its table, so the file opens, and a version read by its id finds the
    // damage: the 5.6 fuzzing's case, which failed with SQLite's raw error.
    const bytes = readFileSync(path);
    const id = bytes.indexOf(`${version.id}Before the menu`);
    const header = [...Array(16).keys()].find((size) => size > 1 && bytes[id - size] === size);
    if (id < 0 || header === undefined) throw new Error("No version row in the file");
    expect(bytes[id - header - 1]).toBe(1);
    bytes[id - header - 1] = 0;
    writeFileSync(path, bytes);

    const damaged = ProjectStore.open(path, { readOnly: true });
    try {
      // The list reads the table itself, so it still works.
      expect(damaged.listVersions().map(({ name }) => name)).toEqual(["Before the menu"]);
      for (const read of [
        () => damaged.readVersionManifest(version.id),
        () => damaged.readVersion(version.id),
        () => damaged.readVersionSite(version.id),
      ]) {
        expect(read).toThrow(
          expect.objectContaining({ name: "ProjectFileError", code: "corrupt" }),
        );
      }
      // What isn't damaged still reads.
      expect(damaged.readDocuments()).toEqual([]);
    } finally {
      damaged.close();
    }
  });

  it("rejects a project with damaged pages", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.commit([
      { type: "put", id: "page:home", kind: "page", content: { body: "y".repeat(50_000) } },
    ]);
    store.close();
    const bytes = readFileSync(path);
    // Overwrite pages 3 to 6 with garbage; keep page 1 (header and schema) intact.
    const pageSize = bytes.readUInt16BE(16);
    bytes.fill(0xa5, pageSize * 2, pageSize * 6);
    writeFileSync(path, bytes);

    expect(openResult(path)).toBe("corrupt");
  });

  it("rejects extra triggers, views, tables and indexes", () => {
    for (const sql of [
      "CREATE TRIGGER evil AFTER INSERT ON documents BEGIN DELETE FROM blobs; END",
      "CREATE VIEW peek AS SELECT * FROM meta",
      "CREATE TABLE extra (x)",
      "CREATE INDEX documents_kind ON documents (kind)",
    ]) {
      const path = createProject();
      tamper(path, (db) => db.exec(sql));
      expect(openResult(path), sql).toBe("unexpected-schema");
    }
  });

  it("rejects a project without metadata", () => {
    const path = createProject();
    tamper(path, (db) => db.exec("DROP TABLE meta"));
    expect(openResult(path)).toBe("unexpected-schema");
  });

  it("rejects invalid or unknown metadata", () => {
    const badId = createProject();
    tamper(badId, (db) => db.exec("UPDATE meta SET value = 'not-a-uuid' WHERE key = 'project_id'"));
    expect(openResult(badId)).toBe("unexpected-schema");

    const extraKey = createProject();
    tamper(extraKey, (db) => db.exec("INSERT INTO meta VALUES ('surprise', 'value')"));
    expect(openResult(extraKey)).toBe("unexpected-schema");
  });

  it("opens a project from a newer Webforge read-only, with extra tables and metadata", () => {
    const path = createProject();
    tamper(path, (db) => {
      db.exec("CREATE TABLE added_in_v2 (x)");
      db.exec("INSERT INTO meta VALUES ('added_in_v2', 'yes')");
      db.prepare("UPDATE meta SET value = ? WHERE key = 'format_version'").run(
        String(FORMAT_VERSION + 1),
      );
    });

    const store = ProjectStore.open(path);

    expect(store.info).toMatchObject({
      formatVersion: FORMAT_VERSION + 1,
      readOnly: true,
      newerFormat: true,
    });
    expect(store.readDocuments()).toEqual([]);
    expect(() => store.commit([{ type: "delete", id: "x" }])).toThrow(ReadOnlyProjectError);
    store.close();
  });

  it("rejects an older format whose tables don't match that format", () => {
    const path = createProject();
    tamper(path, (db) => db.exec("UPDATE meta SET value = '0' WHERE key = 'format_version'"));

    expect(openResult(path)).toBe("unexpected-schema");
  });

  it("refuses to open a document that points to a missing blob, or to other bytes (#295)", () => {
    const missing = createProject();
    tamper(missing, (db) => {
      db.pragma("foreign_keys = OFF");
      db.prepare("INSERT INTO documents VALUES ('page:home', 'page', ?)").run(testHash("f"));
    });
    expect(openResult(missing)).toBe("corrupt");

    const invalid = createProject();
    tamper(invalid, (db) => {
      db.prepare("INSERT INTO blobs VALUES (?, 'application/json', 3, ?)").run(
        testHash("e"),
        Buffer.from("{{{"),
      );
      db.prepare("INSERT INTO documents VALUES ('page:home', 'page', ?)").run(testHash("e"));
    });
    expect(openResult(invalid)).toBe("corrupt");
  });

  it("switches a project that another tool put in WAL mode back to the rollback journal", () => {
    const path = createProject();
    tamper(path, (db) => db.pragma("journal_mode = WAL"));

    const store = ProjectStore.open(path);
    store.commit([{ type: "put", id: "page:home", kind: "page", content: {} }]);
    store.close();

    expect(readdirSync(join(path, ".."))).toEqual(["site.wforge"]);
    const db = new Database(path, { readonly: true });
    expect(db.pragma("journal_mode", { simple: true })).toBe("delete");
    db.close();
  });

  it("relies on better-sqlite3 keeping SQLite's defensive mode on", () => {
    // Defensive mode stops SQL from corrupting the file (writable_schema, journal_mode=OFF…).
    // better-sqlite3 enables it by default; this guards against an upgrade changing that.
    const db = new Database(":memory:");
    db.exec("CREATE TABLE t (x)");
    db.pragma("writable_schema = ON");
    expect(() => db.exec("UPDATE sqlite_schema SET sql = 'CREATE TABLE t (y)'")).toThrow(
      /may not be modified/,
    );
    db.close();
  });

  it("turns foreign keys on itself, whatever better-sqlite3's default is (R14)", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = OFF");

    hardenConnection(db);

    expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
    db.exec("CREATE TABLE blobs (hash TEXT PRIMARY KEY)");
    db.exec("CREATE TABLE documents (blob_hash TEXT NOT NULL REFERENCES blobs (hash))");
    expect(() => db.exec("INSERT INTO documents VALUES ('missing')")).toThrow(/FOREIGN KEY/);
    db.close();
  });
});

describe("ProjectStore export choices (3.3)", () => {
  it("starts from the defaults and remembers the last choices across opens", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    expect(store.readMeta("exportChoices")).toEqual(DEFAULT_EXPORT_CHOICES);

    const choices = { format: "zip", minify: true, developerFiles: false, askWebAddress: false };
    store.writeMeta("exportChoices", { ...choices, format: "folder" });
    store.writeMeta("exportChoices", choices as ExportChoices);
    store.close();

    const reopened = ProjectStore.open(path);
    expect(reopened.readMeta("exportChoices")).toEqual(choices);
    reopened.close();
  });

  it("falls back to the defaults for a value it doesn't know, and still opens", () => {
    for (const value of ["not json", '{"format":"tar"}', "[]"]) {
      const path = createProject();
      tamper(path, (db) =>
        db.prepare("INSERT INTO meta (key, value) VALUES ('export_choices', ?)").run(value),
      );

      const store = ProjectStore.open(path);

      expect(store.readMeta("exportChoices"), value).toEqual(DEFAULT_EXPORT_CHOICES);
      store.close();
    }
  });

  it("refuses to change a read-only site's choices", () => {
    const store = ProjectStore.open(createProject(), { readOnly: true });

    expect(() => store.writeMeta("exportChoices", DEFAULT_EXPORT_CHOICES)).toThrow(
      ReadOnlyProjectError,
    );
    store.close();
  });
});

describe("ProjectStore Site Check ignores (3.6)", () => {
  it("remembers what was ignored across opens, nothing at first", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    expect(store.readMeta("siteCheckIgnored")).toEqual([]);

    store.writeMeta("siteCheckIgnored", [
      "altText:page-1/hero/image",
      "underlinedText:footer/text",
    ]);
    store.close();

    const reopened = ProjectStore.open(path);
    expect(reopened.readMeta("siteCheckIgnored")).toEqual([
      "altText:page-1/hero/image",
      "underlinedText:footer/text",
    ]);
    reopened.writeMeta("siteCheckIgnored", []);
    expect(reopened.readMeta("siteCheckIgnored")).toEqual([]);
    reopened.close();
  });

  it("reads nothing ignored from a value it can't use, and still opens", () => {
    for (const value of ["not json", '{"a":1}', '[""]']) {
      const path = createProject();
      tamper(path, (db) =>
        db.prepare("INSERT INTO meta (key, value) VALUES ('site_check_ignored', ?)").run(value),
      );
      const store = ProjectStore.open(path);

      expect(store.readMeta("siteCheckIgnored")).toEqual([]);
      store.close();
    }
  });

  it("refuses to change a read-only site's ignores", () => {
    const store = ProjectStore.open(createProject(), { readOnly: true });

    expect(() => store.writeMeta("siteCheckIgnored", ["a:b"])).toThrow(ReadOnlyProjectError);
    store.close();
  });
});

describe("ProjectStore last publish (4.5, F-CM-8)", () => {
  it("remembers when the site last went live across opens, apart from its versions", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    expect(store.readMeta("lastPublishedAt")).toBeUndefined();

    store.writeMeta("lastPublishedAt", "2026-12-30T09:00:00.000Z");
    store.writeMeta("lastPublishedAt", "2027-01-03T09:00:00.000Z");
    store.close();

    const reopened = ProjectStore.open(path);
    expect(reopened.readMeta("lastPublishedAt")).toBe("2027-01-03T09:00:00.000Z");
    reopened.close();
  });

  it("reads nothing from a value it can't use, and still opens; refuses to write one", () => {
    const path = createProject();
    tamper(path, (db) =>
      db.prepare("INSERT INTO meta (key, value) VALUES ('last_published_at', ?)").run("soon"),
    );
    const store = ProjectStore.open(path);

    expect(store.readMeta("lastPublishedAt")).toBeUndefined();
    expect(() => store.writeMeta("lastPublishedAt", "yesterday")).toThrow();
    store.close();
  });

  it("refuses to change a read-only site's", () => {
    const store = ProjectStore.open(createProject(), { readOnly: true });

    expect(() => store.writeMeta("lastPublishedAt", "2027-01-03T09:00:00.000Z")).toThrow(
      ReadOnlyProjectError,
    );
    store.close();
  });
});

describe("ProjectStore publish destinations (4.4a, ADR 0018 §2)", () => {
  const sftp: PublishDestination = {
    id: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
    name: "My host",
    kind: "file-transfer",
    settings: {
      protocol: "sftp",
      host: "ftp.example.com",
      user: "rosa",
      folder: "/www",
      signIn: "key",
    },
  };
  const ftps: PublishDestination = {
    id: "0b9a8f6e-3c2d-4e1f-8a7b-6c5d4e3f2a10",
    name: "Old host",
    kind: "file-transfer",
    settings: { protocol: "ftps", host: "ftp.old.example", user: "rosa", folder: "/" },
  };

  it("remembers the destinations across opens, none at first", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    expect(store.readMeta("publishDestinations")).toEqual([]);

    store.writeMeta("publishDestinations", [sftp, ftps]);
    store.close();

    const reopened = ProjectStore.open(path);
    expect(reopened.readMeta("publishDestinations")).toEqual([sftp, ftps]);
    reopened.writeMeta("publishDestinations", [ftps]);
    expect(reopened.readMeta("publishDestinations")).toEqual([ftps]);
    reopened.close();
  });

  it("keeps them out of the site document and its versions: restoring one leaves them", () => {
    const store = ProjectStore.open(createProject());
    store.saveSite(testSite());
    const version = store.saveVersion("Before", "manual");
    store.writeMeta("publishDestinations", [sftp]);
    store.saveSite(store.readSite());

    expect(store.readSite().settings).not.toHaveProperty("publish");
    expect(JSON.stringify(store.readVersion(version.id))).not.toContain(sftp.id);
    store.saveSite(store.readVersionSite(version.id) ?? store.readSite());
    expect(store.readMeta("publishDestinations")).toEqual([sftp]);
    store.close();
  });

  it("leaves out a damaged entry and keeps the others, and still opens", () => {
    for (const [value, kept] of [
      ["not json", []],
      ['{"id":1}', []],
      [JSON.stringify([sftp, { ...ftps, kind: "dropbox" }, ftps]), [sftp, ftps]],
    ] as const) {
      const path = createProject();
      tamper(path, (db) =>
        db.prepare("INSERT INTO meta (key, value) VALUES ('publish_destinations', ?)").run(value),
      );
      const store = ProjectStore.open(path);

      expect(store.readMeta("publishDestinations"), value).toEqual(kept);
      store.close();
    }
  });

  it("refuses a list that isn't valid, and to change a read-only site's", () => {
    const store = ProjectStore.open(createProject());
    expect(() =>
      store.writeMeta("publishDestinations", [sftp, { ...ftps, id: sftp.id }]),
    ).toThrow();
    expect(store.readMeta("publishDestinations")).toEqual([]);
    store.close();

    const readOnly = ProjectStore.open(createProject(), { readOnly: true });
    expect(() => readOnly.writeMeta("publishDestinations", [sftp])).toThrow(ReadOnlyProjectError);
    readOnly.close();
  });
});

describe("ProjectStore editor mode", () => {
  it("starts in Design mode and remembers Content mode across opens", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    expect(store.readMeta("editorMode")).toBe("design");

    store.writeMeta("editorMode", "content");
    store.writeMeta("editorMode", "content");
    store.close();

    const reopened = ProjectStore.open(path);
    expect(reopened.readMeta("editorMode")).toBe("content");
    reopened.writeMeta("editorMode", "design");
    expect(reopened.readMeta("editorMode")).toBe("design");
    reopened.close();
  });

  it("falls back to Design mode for a value it doesn't know, and still opens", () => {
    const path = createProject();
    tamper(path, (db) => db.exec("INSERT INTO meta (key, value) VALUES ('editor_mode', 'zoom')"));

    const store = ProjectStore.open(path);

    expect(store.readMeta("editorMode")).toBe("design");
    store.close();
  });

  it("refuses to change a read-only site's mode", () => {
    const store = ProjectStore.open(createProject(), { readOnly: true });

    expect(() => store.writeMeta("editorMode", "content")).toThrow(ReadOnlyProjectError);
    store.close();
  });
});
