import { createHash } from "node:crypto";
import { cpSync, existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_THEME, STYLE_BRIEF_MAX } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { fileRows } from "@webforge/storage/testing";
import { NEW_SITE_ANIMATIONS, siteFromTemplate } from "@webforge/templates";
import { readTemplates, TEMPLATES_DIR, type TemplateFolder } from "@webforge/templates/node";
import { scaledTestTimeout, tempDirFactory } from "@webforge/test-utils/vitest";
import { themePreset } from "@webforge/themes";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { projectChannels } from "../shared/ipc/project.js";
import { createWriterJobs } from "../worker/writer-jobs.js";
import { computerCountry, makeNewSite, newSiteWriter, shippedTemplateReader } from "./new-site.js";
import { recordSteps } from "./step-timings.js";
import { inlineStorageWriter } from "./storage-writer.test-helper.js";

// The writer's steps, as main records them for the E2E tests' step times (#1560, #2614).
vi.mock("./step-timings.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./step-timings.js")>()),
  recordSteps: vi.fn(),
}));

const tempDir = tempDirFactory("webforge-new-site-");
/** A folder with no templates in it. */
const emptyTemplatesDir = tempDirFactory("webforge-no-templates-");
/** A folder for a copy of the shipped templates, to damage. */
const damagedTemplatesDir = tempDirFactory("webforge-damaged-templates-");
let dir: string;
let sitePath: string;
const opened: ProjectStore[] = [];
const templates = readTemplates();

/** The country of a computer in America, which leaves a new site the template's own `en`. */
const AMERICAN = "US";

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
});

afterEach(() => {
  for (const store of opened.splice(0)) store.close();
});

/** The new site's file, opened as main opens it once it's made. */
const made = (path: string = sitePath) => {
  const store = ProjectStore.open(path);
  opened.push(store);
  return store;
};

/** How New Site has the storage writer make the file, each step spied on: the thread's own jobs. */
const writer = (jobs = createWriterJobs()) => {
  const through = newSiteWriter(inlineStorageWriter(jobs));
  return {
    prepare: vi.fn(through.prepare),
    build: vi.fn(through.build),
    discard: vi.fn(through.discard),
  };
};

describe("makeNewSite (2.14a)", () => {
  // Its eight photos through the storage writer: 0.3–1.8 s on CI's Windows runners, and twice 3–4.2 s,
  // in 95 runs of 26–28 Oct 2026. One runner stalled for 18.3 s with no more work (#561); the E2E test that makes the same site stalled for 21.5 s that hour.
  it("writes a template's site, named and in the chosen theme, its images in Media", async () => {
    const into = writer();

    await makeNewSite(
      into,
      sitePath,
      { name: "Rosa's Bakery", theme: "atelier", template: "cafe" },
      shipped,
      AMERICAN,
    );

    const store = made();
    const site = store.readSite();
    const [{ template, images, imagesDir }] = templates as [TemplateFolder];
    expect(site.settings.general.name).toBe("Rosa's Bakery");
    // No paragraph, as with the assistant off: no style brief (AS-1, 5.54).
    expect(site.settings.general).not.toHaveProperty("styleBrief");
    // Every template but Blank starts with Animations on Subtle (MO-2).
    expect(site.theme).toEqual({ ...themePreset("atelier"), animations: NEW_SITE_ANIMATIONS });
    expect(site.pageOrder).toHaveLength(template.site.pageOrder.length);
    expect(site.layout).toEqual(template.site.layout);
    expect(Object.keys(site.media).toSorted()).toEqual(
      images.map((image) => image.mediaId).toSorted(),
    );
    // Each read through the storage writer, by path, off the main thread (R13b); then the whole
    // file built by it, the images in the manifest's order, in one transaction (#1852, #2614).
    expect(into.prepare.mock.calls).toEqual(
      images.map((image) => [image.file, join(imagesDir, image.file)]),
    );
    expect(into.build).toHaveBeenCalledOnce();
    expect(into.build.mock.calls[0]?.slice(0, 2)).toEqual([sitePath, "Rosa's Bakery"]);
    expect(
      into.build.mock.calls[0]?.[3].map((item) => [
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
  });

  it("makes the site in the quick start's own colours, on the preset it names (3.11b)", async () => {
    const preset = themePreset("atelier");
    if (preset === undefined) throw new Error("no preset");
    const themeTokens = {
      ...preset,
      colors: { ...preset.colors, primary: { l: 0.5, c: 0.2, h: 25 } },
    };

    await makeNewSite(
      writer(),
      sitePath,
      { name: "Rosa's Bakery", theme: "atelier", template: "cafe", themeTokens },
      shipped,
      AMERICAN,
    );

    // The quick start's theme as it sent it, with Animations on Subtle, as a brief's site gets too
    // (it's made by the quick start's request): MO-2.
    expect(made().readSite().theme).toEqual({ ...themeTokens, animations: NEW_SITE_ANIMATIONS });
  });

  it("puts the person's business in place of the template's sample, when it is given (QS-2)", async () => {
    await makeNewSite(
      writer(),
      sitePath,
      {
        name: "Rosa's Bakery",
        theme: "atelier",
        template: "cafe",
        business: { phone: "+44 1234 567890" },
      },
      shipped,
      AMERICAN,
    );

    const site = made().readSite();
    expect(site.settings.contact).toMatchObject({
      businessName: "Rosa's Bakery",
      phone: "+44 1234 567890",
    });
    expect(JSON.stringify(site.layout.footer)).toContain("Rosa's Bakery ·");
  });

  it("keeps the quick start's paragraph as the style brief, sent only with the assistant on (AS-1)", async () => {
    const about = "A family bakery in Leeds. Warm, calm, nothing loud.";
    await makeNewSite(
      writer(),
      sitePath,
      { name: "Rosa's Bakery", theme: "atelier", template: "cafe", about },
      shipped,
      AMERICAN,
    );
    expect(made().readSite().settings.general.styleBrief).toBe(about);
  });

  it("keeps an AI app's style brief, there and nowhere else, over a paragraph sent with it (#2773)", async () => {
    const styleBrief = "Bold and simple, for drivers in a hurry.";
    await makeNewSite(
      writer(),
      sitePath,
      {
        name: "Rapidfix",
        theme: "workshop",
        template: "cafe",
        about: "We mend cars.",
        styleBrief,
      },
      shipped,
      AMERICAN,
    );
    const site = made().readSite();
    expect(site.settings.general.styleBrief).toBe(styleBrief);
    expect(JSON.stringify(site).split(styleBrief)).toHaveLength(2);
    expect(JSON.stringify(site)).not.toContain("We mend cars.");
  });

  it("keeps the paragraph's limit through the storage writer (AS-1, #2614)", async () => {
    const long = "a".repeat(STYLE_BRIEF_MAX + 1);
    const request = {
      name: "Rosa's Bakery",
      theme: "atelier",
      template: "cafe" as const,
      about: long,
    };
    // The window's call is refused, as it was before the writer built the file.
    expect(projectChannels.create.request.safeParse([request]).success).toBe(false);
    expect(
      projectChannels.create.request.safeParse([{ ...request, about: long.slice(1) }]).success,
    ).toBe(true);
    // And one sent past that check anyway gives the writer a site it refuses: no file.
    const into = writer();
    await expect(makeNewSite(into, sitePath, request, shipped, AMERICAN)).rejects.toThrow(
      "Template cafe's site couldn't be built",
    );
    expect(existsSync(sitePath)).toBe(false);
  });

  it("refuses a template whose image isn't as its manifest says, writing no site", async () => {
    const [folder] = templates as [TemplateFolder];
    const [first] = folder.images;
    if (first === undefined) throw new Error("The café template has no image");
    // A re-encoded or stale copy of the file: stored under another hash than the Media item names.
    const changed = { ...folder, images: [{ ...first, hash: "0".repeat(64) }] };

    const into = writer();
    const request = { name: "Bakery", theme: "light", template: "cafe" } as const;
    await expect(makeNewSite(into, sitePath, request, only(changed), AMERICAN)).rejects.toThrow(
      `image ${first.file} isn't as its manifest says (another hash)`,
    );
    // Checked before anything is written: no file, and the one prepared is let go.
    expect(readdirSync(dir)).toEqual([]);
    expect(into.build).not.toHaveBeenCalled();
    expect(into.discard).toHaveBeenCalledOnce();

    const unread = { ...writer(), prepare: async () => ({ status: "failed" }) as const };
    await expect(makeNewSite(unread, sitePath, request, shipped, AMERICAN)).rejects.toThrow(
      "(failed)",
    );

    const unbuilt = {
      ...writer(),
      build: async () => ({ status: "failed", code: "SqliteError SQLITE_FULL" }) as const,
    };
    // The writer's error, named as main would have named it, for the log.
    await expect(makeNewSite(unbuilt, sitePath, request, shipped, AMERICAN)).rejects.toMatchObject({
      message: "Template cafe's site couldn't be built",
      name: "SqliteError",
      code: "SQLITE_FULL",
    });
    expect(readdirSync(dir)).toEqual([]);
  });

  it("lets every prepared image go when the writer refuses the build", async () => {
    const [folder] = templates as [TemplateFolder];
    const into = writer();
    // Longer than the build's request allows: the thread refuses it before it takes an image.
    const request = { name: "B".repeat(201), theme: "light", template: "cafe" } as const;
    await expect(makeNewSite(into, sitePath, request, only(folder), AMERICAN)).rejects.toThrow(
      "Template cafe's site couldn't be built",
    );
    expect(into.build).toHaveBeenCalledOnce();
    expect(into.discard).toHaveBeenCalledTimes(folder.images.length);
    expect(into.discard.mock.calls.map(([prepared]) => prepared)).toEqual(
      await Promise.all(into.prepare.mock.results.map(({ value }) => value)),
    );
    expect(readdirSync(dir)).toEqual([]);
  });

  it("prepares no image for a template that can't become a site", async () => {
    const [folder] = templates as [TemplateFolder];
    // A template with no site to copy: siteFromTemplate throws on it.
    const broken = { ...folder, template: { ...folder.template, site: undefined as never } };

    const into = writer();
    const request = { name: "Bakery", theme: "light", template: "cafe" } as const;
    await expect(makeNewSite(into, sitePath, request, only(broken), AMERICAN)).rejects.toThrow(
      TypeError,
    );
    // Nothing held in the writer to let go, and nothing written.
    expect(into.prepare).not.toHaveBeenCalled();
    expect(into.build).not.toHaveBeenCalled();
    expect(readdirSync(dir)).toEqual([]);
  });

  // The café's eight photos twice, through the storage writer: as slow as the first test.
  it(
    "makes the same site as staging it, storing its images and saving it on main did (#1852, #2614)",
    async () => {
      // The old way: a staged file, each prepared image stored through the writer, the site saved
      // on main's connection, then placed. As a site's ZIP still fills one (#1870).
      const [folder] = templates as [TemplateFolder];
      const oldPath = join(dir, "Old.wforge");
      const staged = ProjectStore.stage(oldPath, { name: "Rosa's Bakery" });
      const inline = inlineStorageWriter();
      for (const image of folder.images) {
        const prepared = await inline.ask("prepare", {
          fileName: image.file,
          source: { path: join(folder.imagesDir, image.file) },
        });
        if (prepared.status !== "prepared") throw new Error(`${image.file} wasn't prepared`);
        const stored = await inline.ask("store", {
          prepared: prepared.token,
          sitePath: staged.tempPath,
          mediaId: image.mediaId,
          originalName: image.file,
        });
        expect(stored.status).toBe("stored");
      }
      const theme = themePreset("atelier") ?? DEFAULT_THEME;
      staged.store.saveSite(
        siteFromTemplate(folder.template, folder.images, { name: "Rosa's Bakery", theme }),
      );
      staged.place().close();
      // The new way: the writer builds it whole.
      const request = { name: "Rosa's Bakery", theme: "atelier", template: "cafe" } as const;
      await makeNewSite(writer(), sitePath, request, shipped, AMERICAN);

      const built = fileRows(sitePath);
      expect(built).toEqual(fileRows(oldPath));
      expect(built.assets).toHaveLength(folder.images.length);
      // The blobs stored in the manifest's order, the images before the site's documents.
      const hashes = built.blobs.map((row) => (Array.isArray(row) ? row[0] : undefined));
      expect(hashes.slice(0, built.assets.length)).toEqual(
        folder.images.map((image) => image.hash),
      );
    },
    scaledTestTimeout(60_000),
  );

  it("writes the Blank template without a template chosen, named and in the chosen theme (2.15c)", async () => {
    const into = writer();

    await makeNewSite(
      into,
      sitePath,
      { name: "Hightown Plumbing", theme: "workshop" },
      shipped,
      AMERICAN,
    );

    const store = made();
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
    expect(into.build.mock.calls[0]?.[3]).toEqual([]);
    expect(store.listAssets()).toEqual([]);
    // Each of the writer's steps recorded under the name main gave it when it ran them.
    expect(vi.mocked(recordSteps).mock.lastCall?.[0].map(({ step }) => step)).toEqual([
      "make the file",
      "store the images",
      "save the site",
      "flush the new file",
      "move into place",
    ]);
    expect(site.media).toEqual({});
  });

  it("refuses when the Blank template is missing", async () => {
    const empty = emptyTemplatesDir();
    await expect(
      makeNewSite(
        writer(),
        sitePath,
        { name: "Bakery", theme: "light" },
        shippedTemplateReader(empty),
        AMERICAN,
      ),
    ).rejects.toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("makes Blank when another template is damaged, reading only the one it makes", async () => {
    // A copy of the shipped templates with the café's template.json broken.
    const copy = damagedTemplatesDir();
    cpSync(TEMPLATES_DIR, copy, { recursive: true });
    writeFileSync(join(copy, "cafe", "template.json"), "{ not json");
    const reader = shippedTemplateReader(copy);

    await makeNewSite(
      writer(),
      sitePath,
      { name: "Hightown Plumbing", theme: "light" },
      reader,
      AMERICAN,
    );

    expect(made().readSite().settings.general.name).toBe("Hightown Plumbing");
    const cafe = join(dir, "Cafe.wforge");
    await expect(
      makeNewSite(
        writer(),
        cafe,
        { name: "Bakery", theme: "light", template: "cafe" },
        reader,
        AMERICAN,
      ),
    ).rejects.toThrow();
    expect(existsSync(cafe)).toBe(false);
  });

  it("starts in the default theme for a preset this build doesn't have", async () => {
    await makeNewSite(
      writer(),
      sitePath,
      { name: "Bakery", theme: "from-a-newer-webforge" },
      shipped,
      AMERICAN,
    );

    expect(made().readSite().theme).toEqual(DEFAULT_THEME);
  });

  it.each([
    ["GB", "en-GB"],
    ["IE", "en-IE"],
    ["AU", "en-AU"],
    ["CA", "en-CA"],
    ["NZ", "en-NZ"],
    ["ZA", "en-ZA"],
    // Plain `en`, not `en-US`: it writes the same times and dates, and claims no country.
    ["US", "en"],
    // No English of theirs in Site Settings: never another country's.
    ["DE", "en"],
    ["IN", "en"],
    // A computer that doesn't say.
    ["", "en"],
  ])(
    "starts a site in the English of the computer's country: %j gives %s (#3092)",
    async (country, expected) => {
      await makeNewSite(writer(), sitePath, { name: "Bakery", theme: "light" }, shipped, country);

      expect(made().readSite().settings.general.language).toBe(expected);
    },
  );

  it("starts a template's site in the English of the computer's country too, which every template is stored without (#3092)", async () => {
    for (const { template } of templates) {
      expect(template.site.settings.general.language, template.id).toBe("en");
    }

    await makeNewSite(
      writer(),
      sitePath,
      { name: "Bakery", theme: "light", template: "cafe" },
      shipped,
      "GB",
    );

    expect(made().readSite().settings.general.language).toBe("en-GB");
  });

  it.each(["fr", "en", "en-IE"] as const)(
    "makes the site in the language the person chose, %s, whatever the computer's country (#3150)",
    async (language) => {
      const request = { name: "Bakery", theme: "light", template: "cafe", language } as const;
      await makeNewSite(writer(), sitePath, request, shipped, "GB");

      expect(made().readSite().settings.general.language).toBe(language);
    },
  );

  it("leaves a template's language that names its region as it is (#3092)", async () => {
    const [folder] = templates as [TemplateFolder];
    // One Site Settings doesn't offer, so only its having a region keeps it.
    const indian = structuredClone(folder.template);
    indian.site.settings.general.language = "en-IN";
    const request = { name: "Bakery", theme: "light", template: "cafe" } as const;

    const into = writer();
    await makeNewSite(into, sitePath, request, only({ ...folder, template: indian }), "GB");

    expect(made().readSite().settings.general.language).toBe("en-IN");
  });
});

describe("computerCountry (#3092)", () => {
  // As GitHub's runners answered for a computer in American English that writes dates as the UK does.
  const app = { getLocaleCountryCode: () => "GB" };

  it("is the one the computer writes its dates for", () => {
    expect(computerCountry(app)).toBe("GB");
  });

  it("is the E2E tests' when they give one", () => {
    expect(computerCountry(app, "IE")).toBe("IE");
  });
});
