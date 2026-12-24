import type { FrameLocator, Locator } from "@playwright/test";
import type { MediaId, NodeDoc, SharedSectionId } from "@webforge/model";
import { heroPhoto } from "@webforge/test-utils";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { hoverUntilShown } from "./hover.js";
import { expect, test } from "./test.js";

// The previews of the site's own items show its pictures (#2837): Style This…'s, and a shared
// section's card in the Add panel. Loaded for real, so the app's rules let each preview load them.

const SHOP = "shop" as MediaId;
/** The FAQ, whose background image is the shop's picture, under a Neutral overlay. */
const FAQ: NodeDoc = {
  type: "Faq",
  props: {
    id: "faq",
    title: "Questions",
    backgroundImage: { mediaId: SHOP },
    overlay: "60",
    overlayColor: "neutral",
  },
};
/** A shared section holding nothing but the shop's picture. */
const SHARED = {
  id: "shared-shop" as SharedSectionId,
  name: "Our shop",
  section: {
    type: "Section",
    props: {
      id: "shared-shop-section",
      content: [{ type: "Image", props: { id: "shared-image", image: { mediaId: SHOP } } }],
    },
  } satisfies NodeDoc,
};

test.use({
  siteFile: {
    name: "Pictures",
    build: (site, store) => {
      const home = site.pages[site.homePageId];
      if (home !== undefined) home.doc.content = [FAQ];
      site.sharedSections = { [SHARED.id]: SHARED };
      const { hash } = store.putAsset({
        mediaId: SHOP,
        data: heroPhoto(),
        mime: "image/jpeg",
        width: 1600,
        height: 1000,
        originalName: "Shop front.jpg",
      });
      site.media = {
        [SHOP]: {
          id: SHOP,
          hash,
          name: "shop-front",
          fileName: "Shop front.jpg",
          kind: "image",
          mimeType: "image/jpeg",
          width: 1600,
          height: 1000,
          alt: "Our shop front",
        },
      };
    },
  },
});

/** Whether `picture` has loaded its file, not only been drawn. */
const loadedWidth = (picture: Locator) =>
  picture.evaluate((image: HTMLImageElement) => image.naturalWidth);

test("Style This FAQ… shows its background image under the overlay, on each device", async ({
  app,
  page,
}) => {
  await sizeWindow(app, page, { width: 1366, height: 768 });
  const { left, right } = editor(page);
  await left.getByRole("tree", { name: "Layers" }).getByRole("treeitem", { name: /^FAQ/ }).click();
  await right.getByRole("tab", { name: "Style" }).click();
  await right.getByRole("button", { name: "Style This FAQ…" }).click();
  const dialog = page.getByRole("dialog", { name: "Style this FAQ" });

  for (const device of ["Desktop", "Mobile"]) {
    const frame: FrameLocator = dialog.frameLocator(`iframe[title="${device}"]`);
    await expect.poll(() => loadedWidth(frame.locator("picture img"))).toBeGreaterThan(0);
    await expect(frame.locator('picture + [class*="bg-neutral"]')).toBeVisible();
    // The frame is as tall as what it draws, so nothing of the section is cut off.
    const cut = () =>
      frame.locator("html").evaluate((root) => root.scrollHeight - window.innerHeight);
    await expect.poll(cut).toBeLessThanOrEqual(1);
  }
  // The overlay is set here, and the image in the Content tab only (#2747).
  await expect(dialog.locator('[data-field="overlay"]')).toBeVisible();
  await expect(dialog.locator('[data-field="backgroundImage"]')).toHaveCount(0);
});

test("a shared section holding only an Image has a card in the Add panel, with its picture", async ({
  page,
}) => {
  const { left, right } = editor(page);
  await left.getByRole("tab", { name: "Add" }).click();
  const card = page.locator('[data-slot="hover-card-content"] > div');
  await hoverUntilShown(
    left
      .getByRole("list", { name: "Shared sections" })
      .getByRole("button", { name: SHARED.name, exact: true }),
    card,
    right,
  );

  await expect.poll(() => loadedWidth(card.locator(".wf-preview img"))).toBeGreaterThan(0);
});
