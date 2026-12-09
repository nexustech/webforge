import { createHash } from "node:crypto";
import { cpSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_THEME } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { NEW_SITE_ANIMATIONS } from "@webforge/templates";
import { readTemplates, TEMPLATES_DIR, type TemplateFolder } from "@webforge/templates/node";
import { scaledTestTimeout, tempDirFactory } from "@webforge/test-utils/vitest";
import { themePreset } from "@webforge/themes";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PreparedImport } from "../shared/storage-writer-protocol.js";
import {
  fillNewSite,
  type ImportItem,
  newSiteImporter,
  shippedTemplateReader,
} from "./new-site.js";
import { inlineStorageWriter } from "./storage-writer.test-helper.js";

const tempDir = tempDirFactory("webforge-new-site-");
/** A folder with no templates in it. */
const emptyTemplatesDir = tempDirFactory("webforge-no-templates-");
/** A folder for a copy of the shipped templates, to damage. */
const damagedTemplatesDir = tempDirFactory("webforge-damaged-templates-");
let dir: string;
let sitePath: string;
let store: ProjectStore;
const templates = readTemplates();

/** Reads the shipped templates, as main does. */
const shipped = shippedTemplateReader(TEMPLATES_DIR);

/** A reader that has only `folder`, as if it were the template asked for. */
const only =
  (folder: TemplateFolder) =>
  (id: string): TemplateFolder => {
    if (id !== folder.template.id) throw new Error(`No template ${id}`);
    return folder;
  };

beforeEach(() => {
  dir = tempDir();
  sitePath = join(dir, "Site.wforge");
  store = ProjectStore.create(sitePath, { name: "Site" });
});

afterEach(() => {
  store.close();
});

/** The new file as the session hands it to the fill: its images stored as the writer stores them. */
const target = (into: ProjectStore = store, path: string = sitePath) => {
  const imports = newSiteImporter(inlineStorageWriter(), path);
  return {
    store: into,
    prepare: vi.fn(imports.prepare),
    storeAll: vi.fn(imports.storeAll),
    discard: vi.fn(imports.discard),
  };
};

describe("fillNewSite (2.14a)", () => {
  // Its eight photos through the storage writer: 0.3–1.8 s on CI's Windows runners, and twice 3–4.2 s,
  // in 95 runs of 26–28 Oct 2026. One runner stalled for 18.3 s with no more work (#561), past the
  // 15 s default; the E2E test that makes the same site stalled for 21.5 s that hour.
  it(
    "writes a template's site, named and in the chosen theme, its images in Media",
    async () => {
      const into = target();

      await fillNewSite(
        into,
        { name: "Rosa's Bakery", theme: "atelier", template: "cafe" },
        shipped,
      );

      const site = store.readSite();
      const [{ template, images, imagesDir }] = templates as [TemplateFolder];
      expect(site.settings.general.name).toBe("Rosa's Bakery");
      // Every template but Blank starts with Animations on Subtle (MO-2).
      expect(site.theme).toEqual({ ...themePreset("atelier"), animations: NEW_SITE_ANIMATIONS });
      expect(site.pageOrder).toHaveLength(template.site.pageOrder.length);
      expect(site.layout).toEqual(template.site.layout);
      expect(Object.keys(site.media).toSorted()).toEqual(
        images.map((image) => image.mediaId).toSorted(),
      );
      // Each read through the storage writer, by path, off the main thread (R13b); then all of
      // them stored at once, in the manifest's order, in one transaction (#1852).
      expect(into.prepare.mock.calls).toEqual(
        images.map((image) => [image.file, join(imagesDir, image.file)]),
      );
      expect(into.storeAll).toHaveBeenCalledOnce();
      expect(
        into.storeAll.mock.calls[0]?.[0].map((item) => [
          item.mediaId,
          item.originalName,
          item.prepared.hash,
        ]),
      ).toEqual(images.map((image) => [image.mediaId, image.file, image.hash]));
      for (const image of images) {
        expect(store.readAsset(image.mediaId), image.file).toMatchObject({
          hash: image.hash,
          mime: image.mimeType,
          width: image.width,
          height: image.height,
          originalName: image.file,
        });
        const bytes = store.readBlob(image.hash)?.data ?? new Uint8Array();
        expect(createHash("sha256").update(bytes).digest("hex")).toBe(image.hash);
      }
    },
    scaledTestTimeout(30_000),
  );

  it("makes the site in the quick start's own colours, on the preset it names (3.11b)", async () => {
    const into = target();
    const preset = themePreset("atelier");
    if (preset === undefined) throw new Error("no preset");
    const themeTokens = {
      ...preset,
      colors: { ...preset.colors, primary: { l: 0.5, c: 0.2, h: 25 } },
    };

    await fillNewSite(
      into,
      { name: "Rosa's Bakery", theme: "atelier", template: "cafe", themeTokens },
      shipped,
    );

    // The quick start's theme as it sent it, with Animations on Subtle, as a brief's site gets too
    // (it's made by the quick start's request): MO-2.
    expect(store.readSite().theme).toEqual({ ...themeTokens, animations: NEW_SITE_ANIMATIONS });
  });

  it("puts the person's business in place of the template's sample, when it is given (QS-2)", async () => {
    const into = target();

    await fillNewSite(
      into,
      {
        name: "Rosa's Bakery",
        theme: "atelier",
        template: "cafe",
        business: { phone: "+44 1234 567890" },
      },
      shipped,
    );

    const site = store.readSite();
    expect(site.settings.contact).toMatchObject({
      businessName: "Rosa's Bakery",
      phone: "+44 1234 567890",
    });
    expect(JSON.stringify(site.layout.footer)).toContain("Rosa's Bakery ·");
  });

  it("keeps the quick start's paragraph as the style brief, sent only with the assistant on (AS-1)", async () => {
    const about = "A family bakery in Leeds. Warm, calm, nothing loud.";
    await fillNewSite(
      target(),
      { name: "Rosa's Bakery", theme: "atelier", template: "cafe", about },
      shipped,
    );
    expect(store.readSite().settings.general.styleBrief).toBe(about);

    // With the assistant off, the quick start sends no paragraph: no brief.
    await fillNewSite(
      target(),
      { name: "Rosa's Bakery", theme: "atelier", template: "cafe" },
      shipped,
    );
    expect(store.readSite().settings.general).not.toHaveProperty("styleBrief");
  });

  it("refuses a template whose image isn't as its manifest says, writing no site", async () => {
    const [folder] = templates as [TemplateFolder];
    const [first] = folder.images;
    if (first === undefined) throw new Error("The café template has no image");
    // A re-encoded or stale copy of the file: stored under another hash than the Media item names.
    const changed = { ...folder, images: [{ ...first, hash: "0".repeat(64) }] };

    const into = target();
    await expect(
      fillNewSite(into, { name: "Bakery", theme: "light", template: "cafe" }, only(changed)),
    ).rejects.toThrow(`image ${first.file} isn't as its manifest says (another hash)`);
    // Checked before anything is written: no image either, and the one prepared is let go.
    expect(store.isEmpty()).toBe(true);
    expect(store.listAssets()).toEqual([]);
    expect(into.storeAll).not.toHaveBeenCalled();
    expect(into.discard).toHaveBeenCalledOnce();

    const unread = { ...target(), prepare: async () => ({ status: "failed" }) as const };
    await expect(
      fillNewSite(unread, { name: "Bakery", theme: "light", template: "cafe" }, shipped),
    ).rejects.toThrow("(failed)");

    const unstored = { ...target(), storeAll: async () => ({ status: "failed" }) as const };
    await expect(
      fillNewSite(unstored, { name: "Bakery", theme: "light", template: "cafe" }, shipped),
    ).rejects.toThrow("Template cafe's images couldn't be stored");
    expect(store.isEmpty()).toBe(true);
    expect(store.listAssets()).toEqual([]);
  });

  // The café's eight photos twice, through the storage writer: as slow as the first test.
  it(
    "makes the same site as storing its images one by one did, in the same order (#1852)",
    async () => {
      // The old way: each prepared image stored in a transaction of its own.
      const oldPath = join(dir, "Old.wforge");
      const old = ProjectStore.create(oldPath, { name: "Site" });
      const writer = inlineStorageWriter();
      const oneByOne = {
        store: old,
        prepare: (fileName: string, path: string) =>
          writer.ask("prepare", { fileName, source: { path } }),
        discard: (prepared: PreparedImport) => writer.discard(prepared),
        storeAll: async (items: readonly ImportItem[]) => {
          const hashes: string[] = [];
          for (const { prepared, mediaId, originalName } of items) {
            const target = { sitePath: oldPath, mediaId, originalName };
            const outcome = await writer.ask("store", { prepared: prepared.token, ...target });
            if (outcome.status !== "stored") return outcome;
            hashes.push(...outcome.hashes);
          }
          return { status: "stored", hashes } as const;
        },
      };
      const request = { name: "Rosa's Bakery", theme: "atelier", template: "cafe" } as const;
      await fillNewSite(oneByOne, request, shipped);
      old.close();
      await fillNewSite(target(), request, shipped);
      store.close();

      // Every row of every table, but a new file's random id and the time it was made.
      const contentOf = (path: string) => {
        const db = new Database(path, { readonly: true });
        try {
          const rows = (sql: string) => db.prepare(sql).raw().all();
          return {
            blobs: rows("SELECT hash, mime, size, data FROM blobs ORDER BY rowid"),
            assets: rows(
              "SELECT media_id, blob_hash, mime, width, height, original_name FROM assets ORDER BY media_id",
            ),
            documents: rows("SELECT id, kind, blob_hash FROM documents ORDER BY id"),
            versions: rows("SELECT * FROM versions"),
            meta: rows(
              "SELECT key, value FROM meta WHERE key NOT IN ('project_id', 'created_at') ORDER BY key",
            ),
            stamp: db.pragma("user_version", { simple: true }),
          };
        } finally {
          db.close();
        }
      };
      const made = contentOf(sitePath);
      expect(made).toEqual(contentOf(oldPath));
      expect(made.assets).toHaveLength(templates[0]?.images.length ?? -1);
      // The blobs stored in the manifest's order, the images before the site's documents.
      const hashes = made.blobs.map((row) => (Array.isArray(row) ? row[0] : undefined));
      expect(hashes.slice(0, made.assets.length)).toEqual(
        templates[0]?.images.map((image) => image.hash),
      );
      store = ProjectStore.open(sitePath);
    },
    scaledTestTimeout(60_000),
  );

  it("writes the Blank template without a template chosen, named and in the chosen theme (2.15c)", async () => {
    const into = target();

    await fillNewSite(into, { name: "Hightown Plumbing", theme: "workshop" }, shipped);

    const site = store.readSite();
    expect(site.settings.general.name).toBe("Hightown Plumbing");
    // The Header shows the site's name from its settings.
    expect(site.layout.header[0]?.props.bindings).toEqual({ siteName: "general.name" });
    // Blank starts still: no Animations setting at all (MO-2).
    expect(site.theme).toEqual(themePreset("workshop"));
    expect(site.theme.animations).toBeUndefined();
    expect(
      site.pageOrder.flatMap((id) =>
        site.pages[id]?.kind === "page" ? [site.pages[id].title] : [],
      ),
    ).toEqual(["Home", "About", "Contact"]);
    expect(into.prepare).not.toHaveBeenCalled();
    expect(into.storeAll).not.toHaveBeenCalled();
    expect(store.listAssets()).toEqual([]);
    expect(site.media).toEqual({});
  });

  it("refuses when the Blank template is missing", async () => {
    const empty = emptyTemplatesDir();
    await expect(
      fillNewSite(target(), { name: "Bakery", theme: "light" }, shippedTemplateReader(empty)),
    ).rejects.toThrow();
    expect(store.isEmpty()).toBe(true);
  });

  it("makes Blank when another template is damaged, reading only the one it makes", async () => {
    // A copy of the shipped templates with the café's template.json broken.
    const copy = damagedTemplatesDir();
    cpSync(TEMPLATES_DIR, copy, { recursive: true });
    writeFileSync(join(copy, "cafe", "template.json"), "{ not json");
    const reader = shippedTemplateReader(copy);

    await fillNewSite(target(), { name: "Hightown Plumbing", theme: "light" }, reader);

    expect(store.readSite().settings.general.name).toBe("Hightown Plumbing");
    await expect(
      fillNewSite(target(), { name: "Bakery", theme: "light", template: "cafe" }, reader),
    ).rejects.toThrow();
  });

  it("starts in the default theme for a preset this build doesn't have", async () => {
    await fillNewSite(target(), { name: "Bakery", theme: "from-a-newer-webforge" }, shipped);

    expect(store.readSite().theme).toEqual(DEFAULT_THEME);
  });
});
