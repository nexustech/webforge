import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "@playwright/test";
import type { MediaId } from "@webforge/model";
import { withOrientation, withPngOrientation } from "@webforge/model/testing";
import { ProjectStore } from "@webforge/storage";
import { sha256 } from "@webforge/storage/hash";
import { blackPng, heroPhoto, minimalDocx } from "@webforge/test-utils";
import { editor } from "./editor.js";
import { answerQuestion } from "./questions.js";
import { saveStatus } from "./save-status.js";
import { exportFromEditor, stubFileDialogs } from "./sites.js";
import { expect, test as fixture, type SiteFile, writeSite } from "./test.js";

// Media import (1.16): files go into the site file unmodified, and the editor shows them through
// the webforge-media: scheme, as thumbnails made in a worker.

type ImportedItem = { kind: string; hash: string; name: string; width?: number };
type MediaWindow = {
  webforge: {
    project: { getCurrent(): Promise<{ sessionId: string } | null> };
    media: {
      import(
        sessionId: string,
        operationId: string,
        files: { fileName: string; data: Uint8Array }[],
      ): Promise<{
        status: string;
        items?: ImportedItem[];
        rejected?: { fileName: string; reason: string }[];
      }>;
      choose(
        sessionId: string,
        operationId: string,
        wanted: { files: "one" | "several"; kind: "image" | "file" | "any" },
      ): Promise<{ status: string; items?: ImportedItem[] }>;
      onImportProgress(
        listener: (operationId: string, progress: { done: number; total: number }) => void,
      ): () => void;
    };
  };
};

/** The site the app opens, which tests read once it has closed. */
let sitePath: string;

/** A site a test saves in Media before the launch, as `build` changes it (`writeSite`, test.ts). */
type Saved = Pick<SiteFile, "build">;

/**
 * Media with Shop front.jpg in it, its alt text "Our shop front", and a Hero titled "Fresh bread":
 * the photo placed on the Hero with `placed`, and cropped round a focal point with `cropped`, as
 * the Media and Edit panels leave it. `data` is another photo's bytes, saved at the same size.
 */
const shopFront = ({
  placed,
  cropped = false,
  data = heroPhoto(),
}: {
  placed: boolean;
  cropped?: boolean;
  data?: Uint8Array;
}): Saved => ({
  build: (site, store) => {
    site.settings.general.language = "en-GB";
    const { hash } = store.putAsset({
      mediaId: "shop",
      data,
      mime: "image/jpeg",
      width: 1600,
      height: 1000,
      originalName: "Shop front.jpg",
    });
    site.media = {
      ["shop" as MediaId]: {
        id: "shop" as MediaId,
        hash,
        name: "shop-front",
        fileName: "Shop front.jpg",
        kind: "image",
        mimeType: "image/jpeg",
        width: 1600,
        height: 1000,
        alt: "Our shop front",
        ...(cropped
          ? { focal: { x: 0.5, y: 0.4 }, crop: { x: 0.1875, y: 0, width: 0.625, height: 1 } }
          : {}),
      },
    };
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content = [
      {
        type: "Hero",
        props: {
          id: "hero",
          title: "Fresh bread",
          ...(placed ? { image: { mediaId: "shop" } } : {}),
        },
      },
    ];
  },
});

/**
 * The fixture (test.ts), each test's app opening Media, an empty site file in the test's folder
 * that the app fills with its starter site, or the site `saved` saves in it: made before the
 * launch, and removed with the test's folder once the app has closed.
 */
const test = fixture.extend<{ readonly saved: Saved | undefined }>({
  saved: [undefined, { option: true }],
  launch: async ({ launch, saved, folder }, use) => {
    sitePath = join(folder, "Media.wforge");
    if (saved === undefined) ProjectStore.create(sitePath, { name: "Media" }).close();
    else writeSite(sitePath, { name: "Media", build: saved.build });
    await use({ ...launch, args: [...(launch.args ?? []), sitePath] });
  },
});

/** Loads `src` in an `<img>` in the editor window and returns its size, or null if it failed. */
const imageSize = (page: Page, src: string) =>
  page.evaluate(
    (url) =>
      new Promise<{ width: number; height: number } | null>((resolve) => {
        const image = new Image();
        image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
        image.onerror = () => resolve(null);
        image.src = url;
      }),
    src,
  );

test("imports a dropped photo unmodified and shows its thumbnail and original", async ({
  app,
  page,
}) => {
  const photo = heroPhoto();

  const result = await page.evaluate(
    async (bytes) => {
      const { project, media } = (window as unknown as MediaWindow).webforge;
      return media.import((await project.getCurrent())?.sessionId ?? "", crypto.randomUUID(), [
        { fileName: "Shop front.jpg", data: new Uint8Array(bytes) },
        { fileName: "notes.html", data: new TextEncoder().encode("<p>hello</p>") },
      ]);
    },
    [...photo],
  );

  expect(result).toMatchObject({
    status: "imported",
    items: [{ kind: "image", name: "shop-front", width: 1600 }],
    rejected: [{ fileName: "notes.html", reason: "unsupported" }],
  });
  const hash = result.items?.[0]?.hash ?? "";
  // Through the scheme, inside the editor's Content Security Policy.
  expect(await imageSize(page, `webforge-media://thumbnail/${hash}`)).toEqual({
    width: 320,
    height: 200,
  });
  expect(await imageSize(page, `webforge-media://original/${hash}`)).toEqual({
    width: 1600,
    height: 1000,
  });
  expect(await imageSize(page, `webforge-media://original/${"0".repeat(64)}`)).toBeNull();

  const store = ProjectStore.open(sitePath, { readOnly: true });
  try {
    expect(new Uint8Array(store.readBlob(hash)?.data ?? [])).toEqual(photo);
  } finally {
    store.close();
  }

  // The site never named the photo (no Media item was committed), so closing removes it (#661).
  await app.close();
  const closed = ProjectStore.open(sitePath, { readOnly: true });
  try {
    expect(closed.hasBlob(hash)).toBe(false);
  } finally {
    closed.close();
  }
});

test("imports files chosen in the dialog, telling how far they've come (#2748)", async ({
  app,
  page,
  folder,
}) => {
  const prices = join(folder, "Prices.pdf");
  writeFileSync(prices, "%PDF-1.7\nprices");
  await stubFileDialogs(app, prices);

  const { result, told } = await page.evaluate(async () => {
    const { project, media } = (window as unknown as MediaWindow).webforge;
    const operationId = crypto.randomUUID();
    const told: unknown[] = [];
    const stop = media.onImportProgress((id, progress) => {
      if (id === operationId) told.push(progress);
    });
    try {
      const result = await media.choose(
        (await project.getCurrent())?.sessionId ?? "",
        operationId,
        {
          files: "several",
          kind: "any",
        },
      );
      return { result, told };
    } finally {
      stop();
    }
  });

  expect(result).toMatchObject({ status: "imported", items: [{ kind: "file", name: "prices" }] });
  // From main, through the preload, under the operation's own id.
  expect(told).toEqual([
    { done: 0, total: 1 },
    { done: 1, total: 1 },
  ]);
});

test("adds a photo in the Media panel, describes and crops it, and keeps it in the site", async ({
  app,
  page,
  folder,
}) => {
  const photoPath = join(folder, "Shop front.jpg");
  writeFileSync(photoPath, heroPhoto());
  await stubFileDialogs(app, photoPath);
  await expect(saveStatus(page)).toHaveText("Saved", {
    timeout: 30_000,
  });

  await page.getByRole("tab", { name: "Media" }).click();
  const panel = page.getByRole("region", { name: "Media" });
  await panel.getByRole("button", { name: "Add images or files…" }).click();

  const item = panel.getByRole("button", { name: "Shop front.jpg" });
  await expect(item).toHaveAttribute("aria-pressed", "true");
  // The thumbnail comes through the webforge-media: scheme.
  await expect
    .poll(() => item.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(320);

  const alt = panel.getByRole("textbox", { name: "Alt text" });
  await alt.fill("Our shop front on a sunny morning");
  await alt.blur();
  await panel.getByRole("radio", { name: "Square" }).click();
  await expect(saveStatus(page)).toHaveText("Saved", {
    timeout: 10_000,
  });

  // Delete offers Undo; the image comes back with its alt text.
  await panel.getByRole("button", { name: "Delete" }).click();
  await expect(item).toHaveCount(0);
  // The toast's Undo: the title bar has an Undo, and an arrow for several steps, too.
  await page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo" }).click();
  await expect(item).toBeVisible();
  await item.click();
  await expect(alt).toHaveValue("Our shop front on a sunny morning");

  await app.close();
  const store = ProjectStore.open(sitePath, { readOnly: true });
  try {
    const media = Object.values(store.readSite().media);
    expect(media).toEqual([
      expect.objectContaining({
        name: "shop-front",
        fileName: "Shop front.jpg",
        alt: "Our shop front on a sunny morning",
        crop: { x: 0.1875, y: 0, width: 0.625, height: 1 },
      }),
    ]);
  } finally {
    store.close();
  }
});

test.describe(() => {
  // A site whose Hero shows a cropped photo with alt text, as the Media panel and Edit panel leave it.
  test.use({ saved: shopFront({ placed: true, cropped: true }) });

  test("exports a placed photo cut to its crop, as WebP with a JPEG fallback and its alt text", async ({
    app,
    page,
    folder,
  }) => {
    const exported = join(folder, "exported");
    await stubFileDialogs(app, exported);
    expect(await exportFromEditor(page, 60_000)).toContain("Saved in the folder “exported”.");

    // Cut to the square crop (1000 × 1000), so exported at 640 and 1000 wide.
    expect(readdirSync(join(exported, "assets", "img")).sort()).toEqual([
      "shop-front-1000.jpg",
      "shop-front-1000.webp",
      "shop-front-640.jpg",
      "shop-front-640.webp",
    ]);
    const index = readFileSync(join(exported, "index.html"), "utf8");
    expect(index).toContain('type="image/webp" srcSet="assets/img/shop-front-640.webp 640w');
    expect(index).toContain('src="assets/img/shop-front-1000.jpg"');
    expect(index).toContain('width="1000" height="1000" alt="Our shop front"');
    expect(index).toContain('style="object-position:50% 40%"');
  });
});

test.describe(() => {
  // A photo stored on its side with an orientation that turns it upright, as a phone's is, and in
  // Media at the size it's stored at, as it was imported before #2597.
  const turned = withOrientation(heroPhoto(), 6);
  test.use({ saved: shopFront({ placed: true, data: turned }) });

  test("shows and exports a phone's photo upright, and replacing it with itself puts its size right", async ({
    app,
    page,
    folder,
  }) => {
    await page.getByRole("tab", { name: "Media" }).click();
    const panel = page.getByRole("region", { name: "Media" });
    const item = panel.getByRole("button", { name: "Shop front.jpg" });
    await item.click();
    await expect(panel.getByText("1600 × 1000 px")).toBeVisible();
    // Its thumbnail, where the focal point is set, is the shape the canvas shows it at.
    const shape = (image: HTMLImageElement) => [image.naturalWidth, image.naturalHeight];
    await expect.poll(() => item.locator("img").evaluate(shape)).toEqual([320, 512]);
    // The canvas gives its own `sizes`, so only its shape is the original's: 1000 × 1600.
    await expect
      .poll(async () => {
        const [width = 0, height = 0] = await editor(page).canvas.locator("img").evaluate(shape);
        return Math.round((height / width) * 100);
      })
      .toBe(160);

    const photoPath = join(folder, "Shop front.jpg");
    writeFileSync(photoPath, turned);
    await stubFileDialogs(app, photoPath);
    await panel.getByRole("button", { name: "Replace…" }).click();
    await expect(panel.getByText("1000 × 1600 px")).toBeVisible();

    const exported = join(folder, "exported");
    await stubFileDialogs(app, exported);
    expect(await exportFromEditor(page, 60_000)).toContain("Saved in the folder “exported”.");
    expect(readdirSync(join(exported, "assets", "img")).sort()).toEqual([
      "shop-front-1000.jpg",
      "shop-front-1000.webp",
      "shop-front-640.jpg",
      "shop-front-640.webp",
    ]);
    expect(readFileSync(join(exported, "index.html"), "utf8")).toContain(
      'width="1000" height="1600" alt="Our shop front"',
    );
  });
});

test.describe(() => {
  test.use({ saved: shopFront({ placed: true }) });

  test("shows, crops and exports a PNG stored turned at the shape the canvas gives it (#2792)", async ({
    app,
    page,
    folder,
  }) => {
    await page.getByRole("tab", { name: "Media" }).click();
    const panel = page.getByRole("region", { name: "Media" });
    await panel.getByRole("button", { name: "Shop front.jpg" }).click();
    const file = join(folder, "Shop sign.png");
    writeFileSync(file, withPngOrientation(blackPng(1600, 1000), 6));
    await stubFileDialogs(app, file);
    await panel.getByRole("button", { name: "Replace…" }).click();

    // Media's size, its thumbnail, and the canvas, where Chromium turns the original itself.
    await expect(panel.getByText("1000 × 1600 px")).toBeVisible();
    const shape = (image: HTMLImageElement) =>
      image.complete ? Math.round((image.naturalHeight / image.naturalWidth) * 100) : 0;
    const thumbnail = panel.getByRole("button", { name: "Shop sign.png" }).locator("img");
    await expect.poll(() => thumbnail.evaluate(shape)).toBe(160);
    await expect.poll(() => editor(page).canvas.locator("img").evaluate(shape)).toBe(160);

    await panel.getByRole("radio", { name: "Square" }).click();
    const exported = join(folder, "exported");
    await stubFileDialogs(app, exported);
    expect(await exportFromEditor(page, 60_000)).toContain("Saved in the folder “exported”.");
    // Square, where the PNG's stored shape would make it 625 × 1600.
    expect(readFileSync(join(exported, "index.html"), "utf8")).toContain(
      'width="1000" height="1000" alt="Our shop front"',
    );
  });
});

test.describe(() => {
  // A site with a photo in Media and a Hero without an image.
  test.use({ saved: shopFront({ placed: false }) });

  test("places a Media image on the Hero from the Edit panel, shows it on the canvas and exports it", async ({
    app,
    page,
    folder,
  }) => {
    const { canvas } = editor(page);
    await canvas.locator("h1").click();

    // The picker dialog (UX-15): found by its alt text, chosen with Enter, focus back on the field.
    const field = page.getByRole("button", { name: "Image Choose an image…" });
    await field.click();
    const picker = page.getByRole("dialog", { name: "Choose an image" });
    await page.keyboard.type("shop front");
    // Its name said once, whole, though it's drawn in two parts (#1452).
    await expect(picker.getByRole("option")).toHaveCount(1);
    await expect(picker.getByRole("option")).toHaveAccessibleName("Shop front.jpg");
    await page.keyboard.press("Enter");
    await expect(picker).toBeHidden();
    await expect(page.getByRole("button", { name: "Image Change image…" })).toBeFocused();
    // The canvas shows the photo through the webforge-media: scheme, with its alt text.
    const shown = canvas.locator("img");
    await expect(shown).toHaveAttribute("alt", "Our shop front");
    await expect
      .poll(() =>
        shown.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
      )
      .toBe(true);
    expect(await shown.evaluate((image: HTMLImageElement) => image.currentSrc)).toMatch(
      /^webforge-media:\/\/original\/[0-9a-f]{64}$/,
    );

    // Alt text for this placement only.
    const alt = page.getByLabel("Alt text here");
    await alt.fill("Loaves in the window");
    await alt.blur();
    await expect(shown).toHaveAttribute("alt", "Loaves in the window");
    await expect(saveStatus(page)).toHaveText("Saved", {
      timeout: 10_000,
    });

    const exported = join(folder, "exported");
    await stubFileDialogs(app, exported);
    expect(await exportFromEditor(page, 60_000)).toContain("Saved in the folder “exported”.");
    const index = readFileSync(join(exported, "index.html"), "utf8");
    expect(index).toContain('alt="Loaves in the window"');
    expect(index).toContain('srcSet="assets/img/shop-front-640.webp 640w');
  });
});

test.describe(() => {
  // A site whose Hero places a photo from Media.
  test.use({ saved: shopFront({ placed: true }) });

  test("warns before deleting a placed image, shows a placeholder, undoes it, and exports without it", async ({
    app,
    page,
    folder,
  }) => {
    const shown = editor(page).canvas.locator("img");
    await expect(shown).toHaveAttribute("alt", "Our shop front", { timeout: 30_000 });

    await page.getByRole("tab", { name: "Media" }).click();
    const panel = page.getByRole("region", { name: "Media" });
    await panel.getByRole("button", { name: "Shop front.jpg" }).click();
    await panel.getByRole("button", { name: "Delete" }).click();
    const warning = page.getByRole("alertdialog");
    await expect(warning).toContainText("Delete “Shop front.jpg”?");
    await expect(warning).toContainText("It's used on 1 page.");
    await answerQuestion(warning, "Delete", "The confirmation to delete “Shop front.jpg”");

    // The place shows a placeholder until another image is chosen.
    await expect(shown).toHaveAttribute("alt", "Image deleted from Media");
    await expect(shown).toHaveAttribute("src", /^data:image\/svg\+xml,/);

    // One Undo brings the image back for the Hero.
    // The toast's Undo: the title bar has an Undo, and an arrow for several steps, too.
    await page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo" }).click();
    await expect(shown).toHaveAttribute("alt", "Our shop front");
    await expect(panel.getByRole("button", { name: "Shop front.jpg" })).toBeVisible();

    // Deleted again, the export leaves the place out: no picture, no image files.
    await panel.getByRole("button", { name: "Shop front.jpg" }).click();
    await panel.getByRole("button", { name: "Delete" }).click();
    // Closed before the export, so a press it didn't take says so here, with what kept it, not as
    // a click on Export that waits out its time behind it (#2216).
    await answerQuestion(
      page.getByRole("alertdialog"),
      "Delete",
      "The confirmation to delete “Shop front.jpg”",
    );
    const exported = join(folder, "exported");
    await stubFileDialogs(app, exported);
    expect(await exportFromEditor(page, 60_000)).toContain("Saved in the folder “exported”.");
    const index = readFileSync(join(exported, "index.html"), "utf8");
    expect(index).toContain("Fresh bread");
    expect(index).not.toContain("<img");
    expect(existsSync(join(exported, "assets", "img"))).toBe(false);
  });
});

/**
 * Media's file dialog answering `paths` as the system's does: only the first, unless it lets the
 * person choose several. Gives back what it was last opened with.
 */
async function answerMediaDialog(app: ElectronApplication, paths: readonly string[]) {
  await app.evaluate(({ dialog }, chosen) => {
    Object.assign(dialog, {
      showOpenDialog: async (...args: unknown[]) => {
        const options = args.at(-1) as Electron.OpenDialogOptions;
        Object.assign(globalThis, { mediaDialog: options });
        const several = options.properties?.includes("multiSelections") === true;
        return { canceled: false, filePaths: several ? chosen : chosen.slice(0, 1) };
      },
    });
  }, paths);
  return () =>
    app.evaluate(() => {
      const { mediaDialog } = globalThis as { mediaDialog?: Electron.OpenDialogOptions };
      return { title: mediaDialog?.title, extensions: mediaDialog?.filters?.[0]?.extensions };
    });
}

test.describe(() => {
  test.use({ saved: shopFront({ placed: true }) });

  test("Replace… takes one image, stores no other, and refuses a document by name (#2752)", async ({
    app,
    page,
    folder,
  }) => {
    const prices = join(folder, "Prices.pdf");
    writeFileSync(prices, "%PDF-1.7\nprices");
    const sign = join(folder, "Shop sign.png");
    writeFileSync(sign, blackPng(800, 600));
    const oven = join(folder, "Oven.jpg");
    // Bytes of its own: the shop front's photo is in the site's file already.
    const ovenPhoto = withOrientation(heroPhoto(), 1);
    writeFileSync(oven, ovenPhoto);
    await page.getByRole("tab", { name: "Media" }).click();
    const panel = page.getByRole("region", { name: "Media" });
    await panel.getByRole("button", { name: "Shop front.jpg" }).click();
    const replace = panel.getByRole("button", { name: "Replace…" });

    // A document, as a name typed in the dialog can give: the pages would point at no image.
    const opened = await answerMediaDialog(app, [prices]);
    await replace.click();
    await expect(page.getByText("“Prices.pdf” isn't an image, so it wasn't added.")).toBeVisible();
    await expect(panel.getByText("1600 × 1000 px")).toBeVisible();
    expect(await opened()).toEqual({
      title: "Choose a Replacement",
      extensions: ["jpg", "jpeg", "png", "webp"],
    });

    await answerMediaDialog(app, [sign, oven]);
    await replace.click();
    await expect(panel.getByText("800 × 600 px")).toBeVisible();
    // Only the file that took its place is in the site's file.
    await expect(saveStatus(page)).toHaveText("Saved", { timeout: 10_000 });
    const store = ProjectStore.open(sitePath, { readOnly: true });
    try {
      expect(store.hasBlob(sha256(new Uint8Array(readFileSync(sign))))).toBe(true);
      expect(store.hasBlob(sha256(ovenPhoto))).toBe(false);
      expect(Object.values(store.readSite().media)).toMatchObject([
        { id: "shop", kind: "image", fileName: "Shop sign.png" },
      ]);
    } finally {
      store.close();
    }
  });
});

test.describe(() => {
  test.use({ saved: shopFront({ placed: false }) });

  test("Add a New Image… says a document chosen with an image wasn't added (#2752)", async ({
    app,
    page,
    folder,
  }) => {
    const prices = join(folder, "Prices.pdf");
    writeFileSync(prices, "%PDF-1.7\nprices");
    const sign = join(folder, "Shop sign.png");
    writeFileSync(sign, blackPng(800, 600));
    await editor(page).canvas.locator("h1").click();
    await page.getByRole("button", { name: "Image Choose an image…" }).click();
    const opened = await answerMediaDialog(app, [prices, sign]);
    await page
      .getByRole("dialog", { name: "Choose an image" })
      .getByRole("button", { name: "Add a new image…" })
      .click();

    await expect(page.getByText("“Prices.pdf” isn't an image, so it wasn't added.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Image Change image…" })).toBeVisible();
    expect(await opened()).toEqual({
      title: "Add Images",
      extensions: ["jpg", "jpeg", "png", "webp"],
    });
  });
});

test("takes documents by their name and content, and rejects a renamed program (1.28)", async ({
  page,
}) => {
  const result = await page.evaluate(
    async ({ docx }) => {
      const { project, media } = (window as unknown as MediaWindow).webforge;
      return media.import((await project.getCurrent())?.sessionId ?? "", crypto.randomUUID(), [
        { fileName: "Price list.docx", data: new Uint8Array(docx) },
        { fileName: "Opening times.csv", data: new TextEncoder().encode("Day,Opens\nMon,9:00\n") },
        // A Windows program renamed to look like a PDF.
        { fileName: "Invoice.pdf", data: new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]) },
      ]);
    },
    { docx: [...minimalDocx()] },
  );

  expect(result.items?.map((item) => [item.kind, item.name])).toEqual([
    ["file", "price-list"],
    ["file", "opening-times"],
  ]);
  expect(result.rejected).toEqual([{ fileName: "Invoice.pdf", reason: "unsupported" }]);
});
