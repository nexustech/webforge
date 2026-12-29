import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Locator } from "@playwright/test";
import { SELECTED_OUTLINE } from "@webforge/engine/puck-dom";
import type { MediaId, NodeDoc, SiteDoc, StoredComponent } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { heroPhoto } from "@webforge/test-utils";
import { TRY_WAIT } from "./budget.js";
import { clickOnCanvas, showDevice } from "./canvas-click.js";
import { boxOf } from "./drag.js";
import { editor } from "./editor.js";
import { watchHiddenWindows } from "./hidden-windows.js";
import { storedOwn, trustSources } from "./own-components.js";
import { CANVAS_AREA, CANVAS_COVER } from "./selectors.js";
import { exportFromEditor, stubFileDialogs } from "./sites.js";
import { expect, test as fixture, writeSite } from "./test.js";

// A site's own components drawn on the canvas (C4, #2162), each by main in its hidden view: with
// an element's values, again as they change, and only once its code is trusted. What one draws
// stays inside its place on the page, and is in the website as it's exported (C5, #2163).

const CARD = storedOwn(
  "pricecard0000000",
  "Price card",
  `if (title === "break") throw new Error("no such price");
  return <h2 className="my-8 p-4 text-4xl">{title}</h2>;`,
);
/** One that fills all it can reach, one that reaches past it, and one that fills the window. */
const PLACED = storedOwn(
  "placed0000000000",
  "Placed",
  'return <div className="h-40"><p className="absolute inset-0">Placed</p></div>;',
);
const LARGER = storedOwn(
  "larger0000000000",
  "Larger",
  'return <div className="h-40"><p className="absolute -inset-[1000px]">Larger</p></div>;',
);
const FIXED = storedOwn(
  "fixed00000000000",
  "Fixed",
  'return <div className="h-40"><p className="fixed inset-0">Fixed</p></div>;',
);
/** One as tall as the window. */
const TALL = storedOwn("tall000000000000", "Tall", 'return <p className="min-h-screen">Tall</p>;');
const ALL = [CARD, PLACED, LARGER, FIXED, TALL];
const SOURCES = ALL.map(({ source }) => source);

const own = (component: StoredComponent, id: string, title: string) =>
  testNode(component.type, id, { title });

const contentOf = (site: SiteDoc): NodeDoc[] => {
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  return home.doc.content;
};

/** The test's app opens a site with each component on its home page, and code of its owner's. */
const test = fixture.extend({
  launch: async ({ launch, folder }, use) => {
    const sitePath = join(folder, "Rosa's Bakery.wforge");
    writeSite(sitePath, {
      name: "Rosa's Bakery",
      build: (site) => {
        for (const component of ALL) site.components[component.id] = component;
        site.code.js = "window.fromTheOwner = true;";
        contentOf(site).unshift(
          own(CARD, "price", "Cakes from £10"),
          own(PLACED, "placed", ""),
          own(LARGER, "larger", ""),
          own(FIXED, "fixed", ""),
          own(TALL, "tall", ""),
        );
      },
    });
    await use({ ...launch, args: [...(launch.args ?? []), sitePath] });
  },
});

/** `inner`'s box, which must be inside `outer`'s, to a pixel's rounding. */
async function expectInside(inner: Locator, outer: Locator): Promise<void> {
  const [box, around] = [await boxOf(inner, "what's inside"), await boxOf(outer, "its place")];
  expect(box.x).toBeGreaterThanOrEqual(around.x - 1);
  expect(box.y).toBeGreaterThanOrEqual(around.y - 1);
  expect(box.x + box.width).toBeLessThanOrEqual(around.x + around.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(around.y + around.height + 1);
}

test("is drawn once its code is trusted, follows edits and Undo, and is in an export", async ({
  app,
  page,
  folder,
}) => {
  const { canvas, right } = editor(page);
  const unconfirmed = canvas.getByText("You haven’t chosen to keep the code in “Price card”");
  await expect(unconfirmed).toBeVisible();

  // Trusted in main alone, the canvas doesn't know until the editor hears that more code is: here
  // from the export's question about the site's own script.
  await trustSources(page, SOURCES);
  const exported = join(folder, "exported");
  await stubFileDialogs(app, exported);
  const report = await exportFromEditor(page, 30_000, "Keep the code");
  const drawn = canvas.getByRole("heading", { name: "Cakes from £10" });
  await expect(drawn).toBeVisible();
  await expect(unconfirmed).toHaveCount(0);
  // On the canvas, and in the website, in the same words (C5, #2163).
  expect(report).not.toContain("left out");
  expect(readFileSync(join(exported, "index.html"), "utf8")).toMatch(
    /<h2 class="my-8 p-4 text-4xl">\s*Cakes from £10\s*<\/h2>/,
  );

  // Its classes are compiled for the canvas: text-4xl, the site's own size for it.
  await expect
    .poll(() => drawn.evaluate((heading) => Number.parseFloat(getComputedStyle(heading).fontSize)))
    .toBeGreaterThan(30);

  await clickOnCanvas(drawn);
  const title = right.getByLabel("Title");
  await expect(title).toHaveValue("Cakes from £10");
  const outline = canvas.locator(SELECTED_OUTLINE);
  await expect(outline).toBeVisible();

  // Values it can't be drawn with: a notice in its place, which its outline goes round, and back.
  await title.fill("break");
  const cant = canvas.getByText("“Price card” can’t be shown with what’s in it now.");
  await expect(cant).toBeVisible();
  await expect(outline).toHaveCount(1);
  await expect(async () => expectInside(cant, outline)).toPass();
  await title.fill("Cakes from £12");
  const edited = canvas.getByRole("heading", { name: "Cakes from £12" });
  await expect(edited).toBeVisible();
  await expect(async () => expectInside(edited, outline)).toPass();

  await title.blur();
  await page.locator(CANVAS_AREA).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(drawn).toBeVisible();

  // A duplicate has a drawing of its own at once.
  await clickOnCanvas(drawn);
  await page.keyboard.press("ControlOrMeta+d");
  await expect(drawn).toHaveCount(2);
});

test("keeps what it draws inside its place on the page", async ({ page, relaunch }) => {
  await expect(editor(page).canvas.getByText("keep the code in “Placed”")).toBeVisible();
  await trustSources(page, SOURCES);
  // Opened again, its code is trusted from the start.
  const { page: again } = await relaunch();
  const { canvas } = editor(again);
  // In the drawing alone: the selected element's name is on its toolbar, on the canvas too.
  const inOwn = (text: string) => {
    const place = canvas
      .locator(".wf-own")
      .filter({ has: canvas.getByText(text, { exact: true }) });
    return { part: place.getByText(text, { exact: true }), place };
  };
  for (const { part, place } of [inOwn("Placed"), inOwn("Fixed")]) {
    await expect(part).toBeVisible();
    // Once its classes are compiled: it fills its place, 10 rem of it, and no more.
    await expect(async () => {
      const box = await place.boundingBox();
      expect(box?.height).toBeGreaterThan(20);
      await expect(part).toHaveCSS("inset", "0px", { timeout: TRY_WAIT });
      await expectInside(part, place);
    }).toPass();
  }
  // One that reaches past its place doesn't cover the one before it, which is drawn first. Puck lets
  // no click through to what's drawn, so both take one here, to say which is on top.
  const [larger, placed] = [inOwn("Larger"), inOwn("Placed")];
  await expect(larger.part).toHaveCSS("position", "absolute");
  for (const { part } of [larger, placed]) {
    await part.evaluate((element) => {
      element.style.pointerEvents = "auto";
    });
  }
  const above = await placed.place.evaluate((element) => {
    element.scrollIntoView({ block: "start" });
    const { top, left, width } = element.getBoundingClientRect();
    return element.ownerDocument.elementFromPoint(left + width / 2, top + 80)?.textContent;
  });
  expect(above).toBe("Placed");

  // One as tall as the window is so at every device's size, and the page doesn't grow with it.
  const tall = inOwn("Tall").part;
  const heights = () =>
    tall.evaluate((element) => ({
      tall: Math.round(element.getBoundingClientRect().height),
      window: element.ownerDocument.defaultView?.innerHeight,
      page: element.ownerDocument.documentElement.scrollHeight,
    }));
  for (const device of ["Desktop", "Tablet", "Mobile"] as const) {
    await showDevice(again, device);
    await expect(async () => {
      const now = await heights();
      expect(now.tall, device).toBe(now.window);
      await again.waitForTimeout(600);
      expect(await heights(), device).toEqual(now);
    }).toPass();
  }
  await showDevice(again, "Desktop");

  // Its margins too: the space above its heading is in its own place.
  const heading = inOwn("Cakes from £10");
  await expect(async () => {
    const [text, place] = [await heading.part.boundingBox(), await heading.place.boundingBox()];
    expect((text?.y ?? 0) - (place?.y ?? 0)).toBeGreaterThan(4);
  }).toPass();
});

fixture.describe("What a component has only a place for", () => {
  const PHOTO_CARD = storedOwn(
    "photocard0000000",
    "Photo card",
    `return (
      <div className="p-4">
        <Picture value={photo} className="h-40 w-full object-cover" sizes="50vw" enlarge />
        <h2>{title}</h2>
        {blurb && <RichText value={blurb} />}
        <Link value={more} className="btn">Read more</Link>
        <button className="btn">Order now</button>
        {title === "Second" && (
          <>
            <Carousel
              label="Cakes"
              controls={<CarouselButton goes="next" className="btn">On</CarouselButton>}
            >
              {["Lemon", "Ginger", "Plum"].map((cake) => (
                <Slide key={cake} className="basis-80">{cake}</Slide>
              ))}
            </Carousel>
            <Tabs>
              <Tab label="Times">Seven to three</Tab>
              <Tab label="Prices">From four pounds</Tab>
            </Tabs>
          </>
        )}
      </div>
    );`,
  );
  const PHOTO = "photo" as MediaId;
  fixture.use({
    siteFile: {
      name: "Rosa's Bakery",
      build: (site, store) => {
        const { hash } = store.putAsset({
          mediaId: PHOTO,
          data: heroPhoto(),
          mime: "image/jpeg",
          width: 1200,
          height: 800,
          originalName: "shop.jpg",
        });
        site.media[PHOTO] = {
          id: PHOTO,
          kind: "image",
          hash,
          name: "shop",
          fileName: "shop.jpg",
          mimeType: "image/jpeg",
          width: 1200,
          height: 800,
          alt: "Our shop",
        };
        site.components[PHOTO_CARD.id] = PHOTO_CARD;
        contentOf(site).unshift(
          testNode(PHOTO_CARD.type, "first", {
            title: "First",
            blurb: '<p>Open <span class="bg-secondary/30">today</span></p>',
            photo: { mediaId: PHOTO, alt: "Rosa at the counter" },
            more: { kind: "page", pageId: site.homePageId },
          }),
          testNode(PHOTO_CARD.type, "second", { title: "Second", blurb: "" }),
        );
      },
    },
  });

  fixture(
    "shows the picture, the link and the text it has now (#2163)",
    async ({ page, relaunch }) => {
      const kept = editor(page).canvas.getByText("keep the code in “Photo card”");
      await expect(kept.first()).toBeVisible();
      await trustSources(page, [PHOTO_CARD.source]);
      const { page: again } = await relaunch();
      const { canvas, right } = editor(again);
      const card = (title: string) =>
        canvas.locator(".wf-own").filter({ has: canvas.getByRole("heading", { name: title }) });

      const picture = card("First").getByRole("img", { name: "Rosa at the counter" });
      await expect
        .poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth))
        .toBeGreaterThan(0);
      await expect(picture).toHaveCSS("object-fit", "cover");
      await expect(card("First").getByText("Read more")).toHaveAttribute("href", /./);
      // A highlight's class is in the text alone, not in what the component drew.
      const highlighted = card("First").getByText("today");
      await expect(highlighted).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

      // The other has the same component, and nothing in those fields yet.
      await expect(card("Second").getByText("No image yet")).toBeVisible();
      await expect(card("Second").getByText("Read more")).not.toHaveAttribute("href", /./);

      // One that opens larger doesn't here, and a button of its own is greyed: a click on either
      // selects the component (#2164).
      const button = card("First").getByText("Order now");
      await expect(button).toHaveAttribute("aria-disabled", "true");
      const [grey, plain] = await Promise.all(
        [button, card("First").getByText("Read more")].map((each) =>
          each.evaluate((element) => getComputedStyle(element).backgroundColor),
        ),
      );
      expect(grey).not.toBe(plain);
      await clickOnCanvas(picture);
      await expect(right.getByLabel("Title")).toHaveValue("First");
      await expect(canvas.getByRole("dialog")).toHaveCount(0);
      await expect(picture).toBeVisible();
      // By the mouse: `clickOnCanvas` waits for what it clicks to be enabled.
      const other = card("Second").getByText("Order now");
      await other.scrollIntoViewIfNeeded();
      const box = await boxOf(other, "the greyed button");
      await again.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(right.getByLabel("Title")).toHaveValue("Second");

      // Every slide and every panel shows, as no script runs here to bring one into view (#2164).
      const [lemon, plum] = [card("Second").getByText("Lemon"), card("Second").getByText("Plum")];
      await expect(async () => {
        const [first, last] = [await boxOf(lemon, "a slide"), await boxOf(plum, "the last slide")];
        expect(last.x).toBe(first.x);
        // Its own width is no height.
        expect(first.height).toBeLessThan(100);
        expect(last.y).toBeGreaterThan(first.y + first.height);
      }).toPass();
      for (const words of ["Times", "Seven to three", "Prices", "From four pounds"]) {
        await expect(card("Second").getByText(words)).toBeVisible();
      }

      // A change to another of its fields draws it again, with its picture still in its place.
      await clickOnCanvas(card("First").getByRole("heading"));
      await right.getByLabel("Title").fill("Changed");
      await expect(card("Changed").getByRole("img", { name: "Rosa at the counter" })).toBeVisible();
    },
  );
});

fixture.describe("Components that never finish drawing", () => {
  const HANGING = ["one", "two", "three"].map((name, index) =>
    storedOwn(`hangs${index}`.padEnd(16, "0"), `Hangs ${name}`, "for (;;) {}"),
  );
  fixture.use({
    siteFile: {
      name: "Hanging",
      build: (site) => {
        contentOf(site).unshift({
          type: "Section",
          props: {
            id: "ours",
            content: [{ type: "Heading", props: { id: "heading", text: "Open today" } }],
          },
        });
        for (const component of HANGING) {
          site.components[component.id] = component;
          contentOf(site).push(own(component, `on-${component.id}`, ""));
        }
      },
    },
  });

  /** Notes, as the app starts, when its canvas shows. */
  const watchCover = async (app: ElectronApplication) => {
    const page = await app.firstWindow();
    await page.evaluate(
      ([area, cover]) => {
        const look = () => {
          if (document.querySelector(area) === null || document.querySelector(cover) !== null) {
            requestAnimationFrame(look);
          } else document.documentElement.dataset.canvasShown = `${Date.now()}`;
        };
        look();
      },
      [CANVAS_AREA, CANVAS_COVER] as const,
    );
  };

  fixture(
    "hold up neither the site's opening nor its editing (S42)",
    async ({ page, relaunch }) => {
      // Each is given 3 s beside the others, then 10 s alone.
      fixture.slow();
      await expect(editor(page).canvas.getByText("keep the code in “Hangs one”")).toBeVisible();
      await trustSources(
        page,
        HANGING.map(({ source }) => source),
      );

      let views: Awaited<ReturnType<typeof watchHiddenWindows>> | undefined;
      const { page: again } = await relaunch({
        afterStart: async (app) => {
          views = await watchHiddenWindows(app, "webforge-component:");
          await watchCover(app);
        },
      });
      const { canvas, right } = editor(again);
      const heading = canvas.getByRole("heading", { name: "Open today" });
      await expect(heading).toBeVisible();
      const waiting = HANGING.map(({ descriptor }) =>
        canvas.getByText(`“${descriptor.label}” isn’t ready to show yet.`),
      );
      for (const notice of waiting) await expect(notice).toBeVisible();

      // The first is being drawn. The canvas showed the site before there was a view to draw it in.
      const firstView = async () => (await views?.())?.[0]?.at ?? 0;
      await expect.poll(firstView).toBeGreaterThan(0);
      const shown = Number(await again.locator("html").getAttribute("data-canvas-shown"));
      expect(shown).toBeGreaterThan(0);
      expect(shown).toBeLessThanOrEqual(await firstView());

      // An edit and its undo, while they hang.
      await clickOnCanvas(waiting[2] ?? heading);
      const title = right.getByLabel("Title");
      await title.fill("Changed");
      await title.blur();
      await again.locator(CANVAS_AREA).focus();
      await again.keyboard.press("ControlOrMeta+z");
      await expect(title).toHaveValue("");
      await expect(waiting[2] ?? heading).toBeVisible();

      // Each is found out, and says so.
      for (const { descriptor } of HANGING) {
        await expect(
          canvas.getByText(`“${descriptor.label}” can’t be shown, because something is wrong`),
        ).toBeVisible({ timeout: 60_000 });
      }
      await expect(heading).toBeVisible();
    },
  );
});
