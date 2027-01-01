import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_EXPORT_CHOICES, type EditorMode, type ExportChoices } from "@webforge/model";
import { testSite } from "@webforge/model/testing";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import {
  buildSiteFile,
  ProjectStore,
  packageContent,
  SITE_ZIP_MANIFEST,
  sitePackageOf,
  siteZipEntries,
} from "../src/index.js";
import { META, META_KEYS } from "../src/meta.js";

// The site's own settings outside its document, read and written by name through `META` (#1992).
// Nothing a file holds changed with it: `fixtures/settings.wforge` was written by the named methods
// they replaced (`writeEditorMode` and the rest, `main`'s storage at ab71e5aec, format 3), with the values below.

const tempDir = tempDirFactory();

/** What `fixtures/settings.wforge` holds, as the named methods wrote it. */
const WRITTEN = {
  editorMode: "content",
  exportChoices: { format: "zip", minify: true, developerFiles: true, askWebAddress: false },
  siteCheckIgnored: ["brokenLinks:page-1", "altText:media-2"],
  lastPublishedAt: "2026-12-08T10:00:00.000Z",
  publishDestinations: [
    {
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
    },
  ],
} as const satisfies { [K in keyof typeof META]: unknown };

/** A copy of the fixture, to open. */
function fixture(): string {
  const path = join(tempDir(), "settings.wforge");
  copyFileSync(join(import.meta.dirname, "fixtures", "settings.wforge"), path);
  return path;
}

/** The settings' `meta` rows of the file at `path`, key by key, as stored. */
function settingsRows(path: string): Record<string, unknown> {
  const db = new Database(path, { readonly: true });
  try {
    const rows = db
      .prepare(`SELECT key, value FROM meta WHERE key IN (${META_KEYS.map(() => "?").join(", ")})`)
      .all(...META_KEYS) as { key: string; value: unknown }[];
    return Object.fromEntries(rows.map(({ key, value }) => [key, value]));
  } finally {
    db.close();
  }
}

describe("the site's settings (#1992)", () => {
  it("reads a file the named methods wrote as they did", () => {
    const store = ProjectStore.open(fixture());
    try {
      for (const name of Object.keys(META) as (keyof typeof META)[]) {
        expect(store.readMeta(name), name).toEqual(WRITTEN[name]);
      }
    } finally {
      store.close();
    }
  });

  it("writes the same rows, key for key, as the named methods wrote", () => {
    const path = join(tempDir(), "new.wforge");
    const store = ProjectStore.create(path, { name: "Rosa's Bakery" });
    store.writeMeta("editorMode", WRITTEN.editorMode);
    store.writeMeta("exportChoices", WRITTEN.exportChoices);
    store.writeMeta("siteCheckIgnored", WRITTEN.siteCheckIgnored);
    store.writeMeta("lastPublishedAt", WRITTEN.lastPublishedAt);
    store.writeMeta("publishDestinations", WRITTEN.publishDestinations);
    store.close();

    const rows = settingsRows(path);
    expect(Object.keys(rows).sort()).toEqual([...META_KEYS].sort());
    expect(rows).toEqual(settingsRows(fixture()));
  });

  it("gives each setting's fallback for a file without it, or with a value it doesn't take", () => {
    const path = join(tempDir(), "empty.wforge");
    const fallbacks = {
      editorMode: "design",
      exportChoices: DEFAULT_EXPORT_CHOICES,
      siteCheckIgnored: [],
      lastPublishedAt: undefined,
      publishDestinations: [],
    };
    ProjectStore.create(path, { name: "Empty" }).close();
    const empty = ProjectStore.open(path);
    for (const name of Object.keys(META) as (keyof typeof META)[]) {
      expect(empty.readMeta(name), name).toEqual(fallbacks[name]);
    }
    // A fallback is a copy: changing what one read gave doesn't change the next.
    empty.readMeta("siteCheckIgnored").push("brokenLinks:x");
    expect(empty.readMeta("siteCheckIgnored")).toEqual([]);
    empty.close();

    // Damaged: not JSON, or not what the setting takes.
    const db = new Database(path);
    const put = db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)");
    put.run("editor_mode", "sideways");
    put.run("export_choices", "{not json");
    put.run("site_check_ignored", '"one"');
    put.run("last_published_at", "yesterday");
    put.run("publish_destinations", "[1]");
    db.close();
    const damaged = ProjectStore.open(path);
    try {
      for (const name of Object.keys(META) as (keyof typeof META)[]) {
        expect(damaged.readMeta(name), name).toEqual(fallbacks[name]);
      }
    } finally {
      damaged.close();
    }
  });

  it("carries the settings marked packaged in a site's package and ZIP, and no others", () => {
    const path = fixture();
    const store = ProjectStore.open(path);
    store.saveSite(testSite());
    const packed = sitePackageOf(store, testSite());
    const manifest = JSON.parse(
      new TextDecoder().decode(siteZipEntries(store).get(SITE_ZIP_MANIFEST)),
    ) as { project: unknown };
    store.close();

    const carried = {
      editorMode: WRITTEN.editorMode,
      exportChoices: WRITTEN.exportChoices,
      siteCheckIgnored: WRITTEN.siteCheckIgnored,
    };
    expect(packed.project).toEqual(carried);
    expect(manifest.project).toEqual(carried);
    expect(
      Object.entries(META)
        .filter(([, entry]) => entry.packaged)
        .map(([name]) => name),
    ).toEqual(Object.keys(carried));

    // A copy filled from it has them, and starts without the others.
    const copyPath = join(tempDir(), "copy.wforge");
    buildSiteFile(copyPath, "Copy", packageContent(packed));
    const copy = ProjectStore.open(copyPath);
    try {
      expect(copy.readMeta("editorMode")).toBe("content");
      expect(copy.readMeta("siteCheckIgnored")).toEqual(WRITTEN.siteCheckIgnored);
      expect(copy.readMeta("publishDestinations")).toEqual([]);
      expect(copy.readMeta("lastPublishedAt")).toBeUndefined();
    } finally {
      copy.close();
    }
  });

  it("is typed by name, as the named methods were", () => {
    const store = ProjectStore.create(join(tempDir(), "typed.wforge"), { name: "Typed" });
    try {
      const mode: EditorMode = store.readMeta("editorMode");
      const choices: ExportChoices = store.readMeta("exportChoices");
      const at: string | undefined = store.readMeta("lastPublishedAt");
      expect([mode, choices.format, at]).toEqual(["design", "folder", undefined]);

      // @ts-expect-error a setting's value is its own type: a number isn't an editor mode
      expect(() => store.writeMeta("editorMode", 3)).toThrow();
      // @ts-expect-error nor is an editor mode export choices
      expect(() => store.writeMeta("exportChoices", "design")).toThrow();
      // @ts-expect-error a setting that isn't one, nor a name an object has from its prototype
      expect(() => store.readMeta("colour")).toThrow(TypeError);
      // @ts-expect-error likewise
      expect(() => store.writeMeta("constructor", "x")).toThrow(TypeError);
      // @ts-expect-error what a read gives is the setting's type: a mode isn't a number
      const wrong: number = store.readMeta("editorMode");
      expect(wrong).toBe("design");
    } finally {
      store.close();
    }
  });
});
