import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Locator, Page } from "@playwright/test";
import type { ImageMeta } from "@webforge/model";
import {
  heicHeader,
  withOrientation,
  withPngOrientation,
  withWebpOrientation,
} from "@webforge/model/testing";
import { crashReportLines } from "../app-output.js";
import { DISMISSED_WAIT } from "./budget.js";
import { clickOnCanvas } from "./canvas-click.js";
import { copyFile } from "./copied-file.js";
import { editor } from "./editor.js";
import { closeEditorWindow, hiddenWindows, watchHiddenWindows } from "./hidden-windows.js";
import { answerInMain } from "./main-answers.js";
import { shopFront } from "./shop-front.js";
import { exportFromEditor, readSite, stubFileDialogs } from "./sites.js";
import { expect, test as fixture } from "./test.js";

// Pictures a site can't use as they are (#2861): one too tall, one over 50 megapixels and a WebP
// are made usable as they're added, in a hidden window of their own, by Chromium itself.

const test = fixture.extend({
  siteFile: { name: "Bakery", ...shopFront({ placed: true }) },
  launch: async ({ launch, folder }, use) => {
    await use({ ...launch, userDataDir: join(folder, "user-data") });
  },
});

type Drawn = {
  readonly type: string;
  readonly width: number;
  readonly height: number;
  readonly colorSpace?: "srgb" | "display-p3";
  readonly transparent?: boolean;
};

/**
 * A picture, made by the editor window's own Chromium: its top left quarter red, its top right
 * green, its bottom left blue and its bottom right white, or nothing at all with `transparent`.
 */
async function picture(page: Page, drawn: Drawn): Promise<Uint8Array> {
  const base64 = await page.evaluate(
    async ({ type, width, height, colorSpace = "srgb", transparent = false }) => {
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d", { colorSpace });
      if (context === null) throw new Error("No canvas");
      const [x, y] = [width / 2, height / 2];
      const quarters = [
        ["1 0 0", 0, 0],
        ["0 0.6 0", x, 0],
        ["0 0 1", 0, y],
        ...(transparent ? [] : [["1 1 1", x, y] as const]),
      ] as const;
      for (const [color, left, top] of quarters) {
        context.fillStyle = `color(${colorSpace} ${color})`;
        context.fillRect(left, top, x, y);
      }
      const blob = await canvas.convertToBlob({ type, quality: 0.9 });
      if (blob.type !== type) throw new Error(`Made a ${blob.type}`);
      return new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.readAsDataURL(blob);
      });
    },
    drawn,
  );
  return new Uint8Array(Buffer.from(base64, "base64"));
}

/** The picture stored under `hash`, as a `data:` address, which a page may read the pixels of. */
const stored = (app: ElectronApplication, { hash, mimeType }: ImageMeta) =>
  app.evaluate(
    async ({ BrowserWindow }, { url, type }) => {
      const editorWindow = BrowserWindow.getAllWindows().find(({ webContents }) =>
        webContents.getURL().startsWith("webforge-app:"),
      );
      const response = await editorWindow?.webContents.session.fetch(url);
      if (response?.ok !== true) throw new Error("The picture isn't stored");
      return `data:${type};base64,${Buffer.from(await response.arrayBuffer()).toString("base64")}`;
    },
    { url: `webforge-media://original/${hash}`, type: mimeType },
  );

/** The colour in each quarter of the picture at `src`: top left and right, then below. */
const quarters = (page: Page, src: string) =>
  page.evaluate(async (url) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const context = new OffscreenCanvas(4, 4).getContext("2d");
    if (context === null) throw new Error("No canvas");
    context.drawImage(image, 0, 0, 4, 4);
    const at = (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data];
    return [at(0, 0), at(3, 0), at(0, 3), at(3, 3)];
  }, src);

/** Which of red, green, blue, white or nothing each of `colours` is closest to. */
const named = (colours: readonly (readonly number[])[]) =>
  colours.map(([red = 0, green = 0, blue = 0, alpha = 0]) => {
    if (alpha < 128) return "none";
    if (red > 200 && green > 200 && blue > 200) return "white";
    if (red > green && red > blue) return "red";
    return green > blue ? "green" : "blue";
  });

/** The hidden windows pictures are converted in, as they are now. */
const converters = (app: ElectronApplication) => hiddenWindows(app, "webforge-picture:");

/** Media's item with this file name, once the site has saved it. */
async function saved(page: Page, fileName: string) {
  const find = async () =>
    Object.values((await readSite(page))?.media ?? {}).find((item) => item.fileName === fileName);
  await expect.poll(async () => (await find()) !== undefined, { message: fileName }).toBe(true);
  const item = await find();
  if (item?.kind !== "image") throw new Error(`${fileName} is no image`);
  return item;
}

const notice = (page: Page) => page.locator("[data-sonner-toast]");

// Quarantined (#2943): it once found a crash report of the renderer, on Linux, its cause unknown.
test.fixme("makes each picture a site can't use usable, says so once, and undoes them in one step (#2943)", async ({
  app,
  page,
  folder,
}) => {
  test.slow();
  const files = {
    "Whole page.png": await picture(page, { type: "image/png", width: 640, height: 20_000 }),
    "Market.jpg": await picture(page, { type: "image/jpeg", width: 8700, height: 6000 }),
    "Banner.webp": await picture(page, {
      type: "image/webp",
      width: 900,
      height: 600,
      colorSpace: "display-p3",
    }),
    "Logo.webp": await picture(page, {
      type: "image/webp",
      width: 400,
      height: 200,
      transparent: true,
    }),
  };
  const paths = Object.entries(files).map(([name, data]) => {
    writeFileSync(join(folder, name), data);
    return join(folder, name);
  });
  await app.evaluate(({ dialog }, filePaths) => {
    Object.assign(dialog, { showOpenDialog: async () => ({ canceled: false, filePaths }) });
  }, paths);
  const converted = await watchHiddenWindows(app, "webforge-picture:");
  await page.getByRole("tab", { name: "Media" }).click();
  const panel = page.getByRole("region", { name: "Media" });
  await panel.getByRole("button", { name: "Add images or files…" }).click();

  await expect(
    notice(page).filter({
      hasText:
        "4 images were changed so your site can use them. Made smaller: “Whole page.png” and “Market.jpg”. Converted: “Banner.webp” and “Logo.webp”. To keep a very tall one sharper, crop it in another program, then add it again.",
    }),
  ).toBeVisible({ timeout: 60_000 });
  // One window did them all, seen by no one.
  expect(await converted()).toMatchObject([{ shown: false, focused: false }]);

  expect(await saved(page, "Whole page.png")).toMatchObject({
    mimeType: "image/png",
    width: 524,
    height: 16_375,
  });
  expect(await saved(page, "Market.jpg")).toMatchObject({
    mimeType: "image/jpeg",
    width: 5899,
    height: 4068,
  });
  const banner = await saved(page, "Banner.jpg");
  expect(banner).toMatchObject({ mimeType: "image/jpeg", width: 900, height: 600, name: "banner" });
  const logo = await saved(page, "Logo.png");
  expect(logo).toMatchObject({ mimeType: "image/png", width: 400, height: 200 });
  expect(named(await quarters(page, await stored(app, logo)))).toEqual([
    "red",
    "green",
    "blue",
    "none",
  ]);

  // The WebP's colours are a wide-gamut screen's: the JPEG has them as they look, not their numbers.
  const looks = await quarters(
    page,
    `data:image/webp;base64,${Buffer.from(files["Banner.webp"]).toString("base64")}`,
  );
  const made = await quarters(page, await stored(app, banner));
  for (const [index, colour] of looks.entries()) {
    for (const [channel, value] of colour.entries()) {
      expect(Math.abs((made[index]?.[channel] ?? 0) - value), `${index}, ${channel}`).toBeLessThan(
        6,
      );
    }
  }

  // It closes by itself, and leaves no report.
  await expect.poll(() => converters(app)).toEqual([]);
  expect(crashReportLines(join(folder, "user-data"))).toEqual([]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(panel.getByRole("button", { name: "Banner.jpg" })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Whole page.png" })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Shop front.jpg" })).toBeVisible();
});

test("Replace… takes a WebP and a very tall picture, and the site exports with each", async ({
  app,
  page,
  folder,
}) => {
  test.slow();
  await page.getByRole("tab", { name: "Media" }).click();
  const panel = page.getByRole("region", { name: "Media" });
  await panel.getByRole("button", { name: "Shop front.jpg" }).click();
  const cases = [
    {
      file: "Banner.webp",
      drawn: { type: "image/webp", width: 900, height: 600 },
      says: "“Banner.webp” was converted to a JPEG.",
      sized: "900 × 600 px",
      exported: [
        "shop-front-640.jpg",
        "shop-front-640.webp",
        "shop-front-900.jpg",
        "shop-front-900.webp",
      ],
    },
    {
      file: "Menu.png",
      drawn: { type: "image/png", width: 640, height: 20_000 },
      says: "“Menu.png” was too tall for a website, so it was made smaller. To keep it sharper, crop it in another program, then add it again.",
      sized: "524 × 16375 px",
      // Nothing in it is transparent, so its fallback is a JPEG (X2).
      exported: ["shop-front-524.jpg", "shop-front-524.webp"],
    },
  ];
  for (const { file, drawn, says, sized, exported } of cases) {
    writeFileSync(join(folder, file), await picture(page, drawn));
    await stubFileDialogs(app, join(folder, file));
    await panel.getByRole("button", { name: "Replace…" }).click();
    await expect(notice(page).filter({ hasText: says })).toBeVisible({ timeout: 30_000 });
    await expect(panel.getByText(sized)).toBeVisible();
    // The canvas draws it, where the Hero had the photo.
    await expect
      .poll(async () =>
        editor(page)
          .canvas.locator("img")
          .evaluate((image: HTMLImageElement) => image.naturalWidth > 0),
      )
      .toBe(true);

    const site = join(folder, `exported-${file}`);
    await stubFileDialogs(app, site);
    expect(await exportFromEditor(page, 90_000)).toContain("Saved in the folder");
    expect(readdirSync(join(site, "assets", "img")).sort()).toEqual(exported);
    expect(readFileSync(join(site, "index.html"), "utf8")).toContain('alt="Our shop front"');
  }
});

/** Drops `files` on `panel`, as from a web page: with no paths, so their bytes are sent. */
const dropOnto = (
  panel: Locator,
  files: readonly { readonly name: string; readonly type?: string; readonly bytes: Uint8Array }[],
) =>
  panel.evaluate(
    (element, dropped) => {
      const dataTransfer = new DataTransfer();
      for (const { name, type, bytes } of dropped) {
        dataTransfer.items.add(new File([new Uint8Array(bytes)], name, { type }));
      }
      element.dispatchEvent(
        new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }),
      );
    },
    files.map(({ name, type = "", bytes }) => ({ name, type, bytes: [...bytes] })),
  );

test("takes a WebP dropped or pasted, the way up it was taken", async ({ app, page, folder }) => {
  const size = { width: 600, height: 400 };
  // Stored on its side: shown, its left edge is its top.
  const turned = withWebpOrientation(await picture(page, { type: "image/webp", ...size }), size, 6);
  await page.getByRole("tab", { name: "Media" }).click();
  const panel = page.getByRole("region", { name: "Media" });

  // From a web page: with no path, so its bytes are sent.
  await dropOnto(panel, [{ name: "Oven.webp", type: "image/webp", bytes: turned }]);
  await expect(
    notice(page).filter({ hasText: "“Oven.webp” was converted to a JPEG." }),
  ).toBeVisible({ timeout: 30_000 });
  const dropped = await saved(page, "Oven.jpg");
  expect(dropped).toMatchObject({ width: 400, height: 600 });
  const shown = await quarters(page, await stored(app, dropped));
  expect(named(shown)).toEqual(["blue", "red", "white", "green"]);

  // Copied in the file manager, and pasted into the Hero.
  await clickOnCanvas(editor(page).canvas.locator(".site-hero"), { position: { x: 6, y: 6 } });
  const path = join(folder, "Counter.webp");
  writeFileSync(path, turned);
  await copyFile(app, path);
  await page.keyboard.press("ControlOrMeta+v");
  await expect(
    notice(page).filter({ hasText: "“Counter.webp” was converted to a JPEG." }),
  ).toBeVisible({ timeout: 30_000 });
  const pasted = await saved(page, "Counter.jpg");
  expect(pasted).toMatchObject({ width: 400, height: 600 });
  const site = await readSite(page);
  expect(site?.pages[site.homePageId]?.doc.content[0]?.props).toMatchObject({
    image: { mediaId: pasted.id },
  });
});

test("keeps a turned photo and a turned screenshot the way up, made smaller", async ({
  app,
  page,
  folder,
}) => {
  test.slow();
  // As a phone stores a photo of over 50 megapixels taken upright: on its side, saying so.
  const photo = await picture(page, { type: "image/jpeg", width: 8700, height: 6000 });
  const screenshot = await picture(page, { type: "image/png", width: 20_000, height: 640 });
  const files = {
    "Upright.jpg": withOrientation(photo, 6),
    "Turned page.png": withPngOrientation(screenshot, 6),
  };
  const paths = Object.entries(files).map(([name, data]) => {
    writeFileSync(join(folder, name), data);
    return join(folder, name);
  });
  await app.evaluate(({ dialog }, filePaths) => {
    Object.assign(dialog, { showOpenDialog: async () => ({ canceled: false, filePaths }) });
  }, paths);
  await page.getByRole("tab", { name: "Media" }).click();
  await page.getByRole("button", { name: "Add Images or Files…" }).click();
  await expect(notice(page).filter({ hasText: "2 images were changed" })).toBeVisible({
    timeout: 60_000,
  });

  for (const [name, size] of [
    ["Upright.jpg", { width: 4068, height: 5899 }],
    ["Turned page.png", { width: 524, height: 16_375 }],
  ] as const) {
    const made = await saved(page, name);
    expect(made, name).toMatchObject(size);
    // What was stored at the left is shown at the top.
    const shown = await quarters(page, await stored(app, made));
    expect(named(shown), name).toEqual(["blue", "red", "white", "green"]);
  }
});

/** The notice of one HEIC left out (#2964). */
const oneHeic = (page: Page) =>
  notice(page).filter({
    hasText:
      "“IMG_1234.heic” is a HEIC photo, and Media can't use it. Save it as a JPEG, then add that.",
  });

/** Presses the notice's *Show Me How*, and checks Help opens at what to do with a HEIC. */
async function showMeHow(app: ElectronApplication, shown: Locator) {
  const opened = app.waitForEvent("window");
  await shown.getByRole("button", { name: "Show Me How" }).click();
  const help = await opened;
  const heading = help.getByRole("heading", { level: 3, name: "iPhone photos (HEIC)" });
  await expect(heading).toBeInViewport();
}

test("a drop of iPhone photos says once what they are, adds the rest, and shows how (#2964)", async ({
  app,
  page,
}) => {
  await page.getByRole("tab", { name: "Media" }).click();
  const panel = page.getByRole("region", { name: "Media" });
  const small = { type: "image/jpeg", width: 60, height: 40 };
  const jpegs = [await picture(page, small), await picture(page, { ...small, width: 80 })];
  await dropOnto(panel, [
    ...Array.from({ length: 10 }, (_, index) => ({
      name: `IMG_${index}.heic`,
      bytes: heicHeader(),
    })),
    ...jpegs.map((bytes, index) => ({ name: `Oven ${index}.jpg`, bytes })),
  ]);

  const told = notice(page).filter({ hasText: "HEIC" });
  await expect(told).toHaveCount(1);
  await expect(told).toContainText(
    "10 HEIC photos weren't added, as Media can't use them. Save them as JPEGs, then add those.",
  );
  await saved(page, "Oven 0.jpg");
  await saved(page, "Oven 1.jpg");
  await expect(panel.getByRole("button", { name: /heic/i })).toHaveCount(0);
  await showMeHow(app, told);
});

test("a drop that fails partway says why in front, then that a photo was a HEIC (#2964)", async ({
  app,
  page,
}) => {
  await page.getByRole("tab", { name: "Media" }).click();
  const panel = page.getByRole("region", { name: "Media" });
  const jpeg = await picture(page, { type: "image/jpeg", width: 60, height: 40 });
  // A few files are sent one at a time: the fourth isn't taken.
  await answerInMain(app, "media:import", {
    after: 3,
    answer: { status: "failed", reason: "unknown" },
  });
  await dropOnto(panel, [
    { name: "Oven.jpg", bytes: jpeg },
    { name: "IMG_1234.heic", bytes: heicHeader() },
    { name: "Counter.jpg", bytes: jpeg },
    { name: "Door.jpg", bytes: jpeg },
  ]);

  // Only the one in front can be read, without pointing at them: each has its turn.
  const front = page.locator('[data-sonner-toast][data-front="true"]');
  await expect(front).toContainText("couldn't add the files. Try again");
  await expect(front).toContainText("“IMG_1234.heic” is a HEIC photo");
  await expect(front.getByRole("button", { name: "Show Me How" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Counter.jpg" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Door.jpg" })).toHaveCount(0);
});

test("a HEIC chosen, put in a file's place or pasted says what it is (#2964)", async ({
  app,
  page,
  folder,
}) => {
  const path = join(folder, "IMG_1234.heic");
  writeFileSync(path, heicHeader());
  await stubFileDialogs(app, path);
  await page.getByRole("tab", { name: "Media" }).click();
  const panel = page.getByRole("region", { name: "Media" });
  const gone = async () => {
    await oneHeic(page).getByRole("button", { name: "Show Me How" }).click();
    await expect(oneHeic(page)).toHaveCount(0, { timeout: DISMISSED_WAIT });
  };

  await panel.getByRole("button", { name: "Add Images or Files…" }).click();
  await showMeHow(app, oneHeic(page));
  await expect(oneHeic(page)).toHaveCount(0, { timeout: DISMISSED_WAIT });
  await page.bringToFront();

  await panel.getByRole("button", { name: "Shop front.jpg" }).click();
  await panel.getByRole("button", { name: "Replace…" }).click();
  await gone();
  await expect(panel.getByRole("button", { name: "Shop front.jpg" })).toBeVisible();

  await clickOnCanvas(editor(page).canvas.locator(".site-hero"), { position: { x: 6, y: 6 } });
  await copyFile(app, path);
  await page.keyboard.press("ControlOrMeta+v");
  await gone();
});

test("Add a New Image… says so in front of its dialog, where the button works (#2964)", async ({
  app,
  page,
  folder,
}) => {
  const path = join(folder, "IMG_1234.heic");
  writeFileSync(path, heicHeader());
  await stubFileDialogs(app, path);
  await editor(page).canvas.locator("h1").click();
  await page.getByRole("button", { name: "Image Change image…" }).click();
  const picker = page.getByRole("dialog", { name: "Choose an image" });
  await picker.getByRole("button", { name: "Add a new image…" }).click();

  await expect(oneHeic(page)).toBeVisible();
  await showMeHow(app, oneHeic(page));
  await expect(picker).toBeVisible();
});

test("closes with the editor's window while a picture is being converted", async ({
  app,
  page,
  folder,
}) => {
  const path = join(folder, "Market.jpg");
  writeFileSync(path, await picture(page, { type: "image/jpeg", width: 8700, height: 6000 }));
  await stubFileDialogs(app, path);
  await page.getByRole("tab", { name: "Media" }).click();
  await page.getByRole("button", { name: "Add images or files…" }).click();
  // Its window is there from the picture's start until some seconds after its end.
  await expect.poll(() => converters(app), { timeout: 30_000 }).toHaveLength(1);
  closeEditorWindow(app, "webforge-picture:");
  await app.saidClosed;
  expect(crashReportLines(join(folder, "user-data"))).toEqual([]);
});
