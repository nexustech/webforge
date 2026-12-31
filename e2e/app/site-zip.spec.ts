import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { MediaId } from "@webforge/model";
import { ProjectStore, writeSiteZip } from "@webforge/storage";
import { heroPhoto } from "@webforge/test-utils";
import { OPEN_WAIT } from "./budget.js";
import { editor } from "./editor.js";
import { type WebforgeApp, waitForCanvas } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { type RendererWindow, stubFileDialogs } from "./sites.js";
import { expect, test as fixture, writeSite } from "./test.js";

// A site's ZIP (4.7, F-SITE-5): File › Save a Copy as ZIP… saves the whole site, its Media and
// versions, and File › Open Site from ZIP… opens it again as a new site, with nothing lost.

let original: string;

/** Rosa's Bakery: its home page titled "Fresh bread", a photo in Media, and a saved version. */
function bakery(path: string): void {
  writeSite(path, {
    name: "Rosa's Bakery",
    homeTitle: "Fresh bread",
    notFoundTitle: "Not found",
    build: (site, store) => {
      const { hash } = store.putAsset({
        mediaId: "shop",
        data: heroPhoto(),
        mime: "image/jpeg",
        width: 1600,
        height: 1000,
        originalName: "Shop front.jpg",
      });
      site.media = {
        ["shop" as MediaId]: {
          id: "shop" as MediaId,
          kind: "image",
          hash,
          name: "shop-front",
          fileName: "Shop front.jpg",
          mimeType: "image/jpeg",
          width: 1600,
          height: 1000,
          alt: "Our shop front",
        },
      };
    },
  });
  // A version of the site as saved: writeSite's build runs before the save.
  const store = ProjectStore.open(path);
  try {
    store.saveVersion("Before the redesign", "manual");
  } finally {
    store.close();
  }
}

/**
 * The fixture (test.ts), each test given Rosa's Bakery, which the app opens, in the test's folder,
 * which the fixture removes once the app has closed.
 */
const test = fixture.extend({
  launch: async ({ launch, folder }, use) => {
    original = join(folder, "Rosa's Bakery.wforge");
    bakery(original);
    await use({ ...launch, args: [...(launch.args ?? []), original] });
  },
});

/**
 * Holds the building of a new site from a ZIP until the function it returns lets it go (#2751), as
 * a slow disk would: the message that asks the thread for it waits in main.
 */
async function holdBuild(app: WebforgeApp): Promise<() => Promise<void>> {
  await app.evaluate(() => {
    const { Worker } = process.getBuiltinModule("node:worker_threads");
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: InstanceType<typeof Worker>, message, transfer) {
      const send = () => post.call(this, message, transfer);
      if ((message as { type?: unknown }).type === "build-read-site") {
        Object.assign(globalThis, { e2eHeldBuild: send });
      } else send();
    };
  });
  return async () => {
    const held = () =>
      app.evaluate(() => typeof (globalThis as { e2eHeldBuild?: unknown }).e2eHeldBuild);
    await expect.poll(held).toBe("function");
    await app.evaluate(() => (globalThis as { e2eHeldBuild?: () => void }).e2eHeldBuild?.());
  };
}

/** The open site's name and file, as the renderer knows them. */
const current = (page: Page) =>
  page
    .evaluate(async () => {
      const summary = await (window as unknown as RendererWindow).webforge.project.getCurrent();
      return summary === null ? null : `${summary.name} (${summary.fileName})`;
    })
    // While the window starts over with another site, there is no page to ask.
    .catch(() => undefined);

test("saves a copy of the site as a ZIP and opens it again as a new site", async ({
  app,
  page,
  folder,
}) => {
  // In the test's own folder (test.ts), removed once the app has closed (#2342).
  const zip = join(folder, "Rosa's Bakery.zip");
  const copy = join(folder, "Copy.wforge");

  // Saved where the save dialog says.
  await stubFileDialogs(app, zip);
  await chooseFromMenu(app, page, "File", "Save a Copy as ZIP");
  await expect(page.getByText("Saved a copy of your site as “Rosa's Bakery.zip”.")).toBeVisible();
  expect(existsSync(zip)).toBe(true);

  // Opened from the ZIP the open dialog gives, as a new site where the save dialog says.
  await app.evaluate(
    ({ dialog }, paths) => {
      Object.assign(dialog, {
        showOpenDialog: async () => ({ canceled: false, filePaths: [paths.zip] }),
        showSaveDialog: async () => ({ canceled: false, filePath: paths.copy }),
      });
    },
    { zip, copy },
  );
  await chooseFromMenu(app, page, "File", "Open Site from ZIP");
  await expect
    .poll(() => current(page), { timeout: OPEN_WAIT })
    .toBe("Rosa's Bakery (Copy.wforge)");
  await waitForCanvas(page);
  // Closed before the files are read; the fixture's close after the test waits for this one.
  await app.close();

  // The new site holds what the original did: its pages, its photo and its version.
  const [before, after] = [original, copy].map((path) =>
    ProjectStore.open(path, { readOnly: true }),
  );
  if (before === undefined || after === undefined) throw new Error("A site didn't open");
  try {
    expect(after.readDocuments()).toEqual(before.readDocuments());
    expect(after.listAssets()).toEqual(before.listAssets());
    expect(after.listVersions()).toEqual(before.listVersions());
    expect(after.readSite().pages[after.readSite().homePageId]?.title).toBe("Fresh bread");
  } finally {
    before.close();
    after.close();
  }
});

test("saves what's changed in the open site while the one from the ZIP is made (#2751)", async ({
  app,
  page,
  folder,
}) => {
  const zip = join(folder, "Rosa's Bakery.zip");
  const store = ProjectStore.open(original, { readOnly: true });
  try {
    await writeSiteZip(store, zip);
  } finally {
    store.close();
  }
  await app.evaluate(
    ({ dialog }, paths) => {
      Object.assign(dialog, {
        showOpenDialog: async () => ({ canceled: false, filePaths: [paths.zip] }),
        showSaveDialog: async () => ({ canceled: false, filePath: paths.copy }),
      });
    },
    { zip, copy: join(folder, "Copy.wforge") },
  );
  const letGo = await holdBuild(app);
  await chooseFromMenu(app, page, "File", "Open Site from ZIP");
  await expect(page.getByText(/Opening your site/).first()).toBeVisible();

  // The window still works; the build ends before autosave would have saved this by itself.
  await editor(page).addFromPanel("Sections", "Hero");
  await letGo();

  await expect
    .poll(() => current(page), { timeout: OPEN_WAIT })
    .toBe("Rosa's Bakery (Copy.wforge)");
  await app.close();
  const heroes = (path: string) => {
    const closed = ProjectStore.open(path, { readOnly: true });
    try {
      return JSON.stringify(closed.readSite()).split('"type":"Hero"').length - 1;
    } finally {
      closed.close();
    }
  };
  // The ZIP's site, as it was before the change.
  expect(heroes(original)).toBe(heroes(join(folder, "Copy.wforge")) + 1);
});
