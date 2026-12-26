import type { FrameLocator, Locator, Page } from "@playwright/test";
import {
  type CollectionId,
  type MediaId,
  type NodeDoc,
  newCollection,
  type PageId,
  type SharedSectionId,
} from "@webforge/model";
import { heroPhoto } from "@webforge/test-utils";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { hoverUntilShown } from "./hover.js";
import { expect, type SiteFile, test } from "./test.js";

// The previews of the site's own items show its pictures (#2837): Style This…'s, and a shared
// section's card in the Add panel; and its blog posts (#2856) and the post on the page (#2904).
// Loaded for real, so the app's rules let each preview load them.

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
/** An Image on the page: taller than an element is drawn, so its preview is scaled down. */
const IMAGE: NodeDoc = {
  type: "Section",
  props: {
    id: "photo-section",
    content: [{ type: "Image", props: { id: "photo", image: { mediaId: SHOP } } }],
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

/** Puts the shop's picture in the site's Media. */
const addShopPicture: SiteFile["build"] = (site, store) => {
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
};

test.use({
  siteFile: {
    name: "Pictures",
    build: (site, store) => {
      const home = site.pages[site.homePageId];
      if (home !== undefined) home.doc.content = [FAQ, IMAGE];
      site.sharedSections = { [SHARED.id]: SHARED };
      addShopPicture(site, store);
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

test("Style This Image… shows its picture, its outline only as wide as it", async ({
  app,
  page,
}) => {
  await sizeWindow(app, page, { width: 1366, height: 768 });
  await (await editor(page).layersRow("Image")).click();
  const { right } = editor(page);
  await right.getByRole("tab", { name: "Style" }).click();
  await right.getByRole("button", { name: "Style This Image…" }).click();
  const desktop = page
    .getByRole("dialog", { name: "Style this Image" })
    .locator('iframe[title="Desktop"]');

  const picture = desktop.contentFrame().locator("img");
  await expect.poll(() => loadedWidth(picture)).toBeGreaterThan(0);
  // The frame starts at its outline's edge: no strip of the dialog shows beside the page.
  const strip = () =>
    desktop.evaluate(
      (frame) =>
        frame.getBoundingClientRect().left -
        (frame.parentElement?.getBoundingClientRect().left ?? Number.NaN),
    );
  await expect.poll(strip).toBeLessThanOrEqual(2);
});

/** `name`'s row under the Add panel's Shared sections, and the card it opens. */
async function sharedRow(page: Page, name: string) {
  const { left } = editor(page);
  await left.getByRole("tab", { name: "Add", exact: true }).click();
  return {
    row: left
      .getByRole("list", { name: "Shared sections" })
      .getByRole("button", { name, exact: true }),
    card: page.locator('[data-slot="hover-card-content"] > div'),
  };
}

test("a shared section holding only an Image has a card in the Add panel, with its picture", async ({
  page,
}) => {
  const { row, card } = await sharedRow(page, SHARED.name);
  await hoverUntilShown(row, card, editor(page).right);

  await expect.poll(() => loadedWidth(card.locator(".wf-preview img"))).toBeGreaterThan(0);
});

/** A shared section that is a Latest posts without a title: its posts are all it shows (#2856). */
const NEWS = {
  id: "shared-news" as SharedSectionId,
  name: "Our news",
  section: { type: "LatestPosts", props: { id: "shared-news-section" } } satisfies NodeDoc,
};

test.describe("a site with a Blog", () => {
  const BLOG = "blog" as CollectionId;
  const POST = "spring-menu" as PageId;
  test.use({
    siteFile: {
      name: "Blog",
      build: (site, store) => {
        addShopPicture(site, store);
        site.settings.address.url = "https://rosasbakery.co.uk/";
        const home = site.pages[site.homePageId];
        if (home !== undefined) {
          home.doc.content = [{ type: "LatestPosts", props: { id: "latest", title: "News" } }];
        }
        site.sharedSections = { [NEWS.id]: NEWS };
        site.collections[BLOG] = newCollection({
          id: BLOG,
          preset: "blog",
          name: "Blog",
          folder: "blog",
          labels: { date: "Date", summary: "Summary", picture: "Picture", tags: "Tags" },
          // As Add Page › Blog's own design ends: the post's tags and the links to share it.
          design: {
            before: [],
            after: [
              {
                type: "Section",
                props: {
                  id: "after",
                  content: [
                    { type: "PostTags", props: { id: "tags" } },
                    { type: "ShareButtons", props: { id: "share" } },
                  ],
                },
              },
            ],
          },
        });
        site.pages[POST] = {
          id: POST,
          kind: "page",
          slug: "spring-menu",
          folder: "blog",
          title: "Our spring menu",
          collection: BLOG,
          entry: { date: "2026-03-01", picture: SHOP, tags: "Menus, News" },
          settings: { hideHeader: false, hideFooter: false, hideFromNavigation: false },
          doc: { root: { props: {} }, content: [] },
        };
        site.pageOrder.push(POST);
      },
    },
  });

  /** Opens Style This `name`… for the row `name` in Layers, and gives its preview on each device. */
  async function stylePreviews(page: Page, name: string): Promise<FrameLocator[]> {
    const { layersRow, right } = editor(page);
    await (await layersRow(name)).click();
    await right.getByRole("tab", { name: "Edit", exact: true }).click();
    await right.getByRole("tab", { name: "Style" }).click();
    await right.getByRole("button", { name: `Style This ${name}…` }).click();
    const dialog = page.getByRole("dialog", { name: `Style this ${name}` });
    return ["Desktop", "Mobile"].map((device) => dialog.frameLocator(`iframe[title="${device}"]`));
  }

  test("Style This Latest posts… shows the site's posts, pictures and all (#2856)", async ({
    app,
    page,
  }) => {
    await sizeWindow(app, page, { width: 1366, height: 768 });
    for (const frame of await stylePreviews(page, "Latest posts")) {
      await expect(frame.getByText("Our spring menu")).toBeVisible();
      await expect.poll(() => loadedWidth(frame.locator("img"))).toBeGreaterThan(0);
    }
  });

  test("a shared Latest posts without a title has a card, with the site's posts (#2856)", async ({
    page,
  }) => {
    const { row, card } = await sharedRow(page, NEWS.name);
    await hoverUntilShown(row, card, editor(page).right);
    await expect(card.locator(".wf-preview").getByText("Our spring menu")).toBeVisible();
    await expect.poll(() => loadedWidth(card.locator(".wf-preview img"))).toBeGreaterThan(0);
  });

  test("Style This Post tags… and Share buttons… show the post on the page (#2904)", async ({
    app,
    page,
  }) => {
    await sizeWindow(app, page, { width: 1366, height: 768 });
    const { right, canvas } = editor(page);
    await right.getByRole("tab", { name: "Site", exact: true }).click();
    await right
      .getByRole("list", { name: "Pages" })
      .getByRole("button", { name: /^Our spring menu/ })
      .click();
    await expect(canvas.locator(".site-post-tags")).toBeVisible();

    for (const frame of await stylePreviews(page, "Post tags")) {
      await expect(frame.getByRole("link")).toHaveText(["Menus", "News"]);
    }
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    for (const frame of await stylePreviews(page, "Share buttons")) {
      await expect(frame.getByRole("link", { name: "Facebook" })).toHaveAttribute(
        "href",
        `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent("https://rosasbakery.co.uk/blog/spring-menu.html")}`,
      );
    }
  });
});

test.describe("a shared Latest posts on a site whose Blog comes and goes", () => {
  test.use({
    siteFile: {
      name: "No Blog",
      build: (site) => {
        site.sharedSections = { [NEWS.id]: NEWS };
      },
    },
  });

  test("has its card only while there's a Blog, with the Add panel open (#2856)", async ({
    page,
  }) => {
    const { right } = editor(page);
    const { row, card } = await sharedRow(page, NEWS.name);
    await expect(row).toBeVisible();
    // A row with a card is the card's trigger.
    const withCard = page
      .locator('[data-slot="hover-card-trigger"]')
      .filter({ hasText: NEWS.name });
    await expect(withCard).toHaveCount(0);

    await right.getByRole("tab", { name: "Site", exact: true }).click();
    await right.getByRole("button", { name: "Add Page" }).click();
    await page.getByRole("menuitem", { name: "Blog", exact: true }).click();
    await hoverUntilShown(row, card, right);
    await expect(card.locator(".wf-preview").getByText("Our first post")).toBeVisible();

    // The Blog taken away again, the panel still open: its row stays, without a card.
    await page.keyboard.press("ControlOrMeta+z");
    await expect(withCard).toHaveCount(0);
    await expect(row).toBeVisible();
  });
});
