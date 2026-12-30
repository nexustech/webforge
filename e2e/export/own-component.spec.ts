import type { Locator, Page } from "@playwright/test";
import { boxOf } from "./exported-site.js";
import { OWN_COMPONENT_SITE } from "./sites/own-component.js";
import { RINGS_SITE } from "./sites/rings.js";
import { expect, openSite, test } from "./test.js";

// What components of the site's own drew, on an exported page opened from disk with the network
// blocked (C5, #2163): with each element's picture, text and link, inside its own place, and with
// nothing left that runs or loads.

const card = (page: Page, title: string) =>
  page.locator(".wf-own").filter({ has: page.getByRole("heading", { name: title }) });

test.beforeEach(({ page }) => openSite(page, OWN_COMPONENT_SITE, "index.html"));

test("shows each with its own picture, text and link", async ({ page }) => {
  for (const [title, alt, text] of [
    ["First", "Rosa at the counter", "Open today"],
    ["Second", "The shop", "Closed on Monday"],
  ] as const) {
    const picture = card(page, title).getByRole("img", { name: alt });
    await picture.scrollIntoViewIfNeeded();
    await expect
      .poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0);
    await expect(picture).toHaveCSS("object-fit", "cover");
    await expect(card(page, title).getByText(text)).toBeVisible();
  }
  await card(page, "First").getByRole("link", { name: "Read more" }).click();
  await expect(page).toHaveURL(/about\.html$/);
});

for (const [device, viewport] of [
  ["a computer", { width: 1280, height: 800 }],
  ["a phone", { width: 375, height: 700 }],
] as const) {
  test.describe(`a list's items on ${device} (#2942)`, () => {
    test.use({ viewport });

    test("show each its own picture, text and link", async ({ page }) => {
      const items = page.locator(".wf-own li");
      await expect(items).toHaveCount(2);
      const files: string[] = [];
      for (const [name, alt, text] of [
        ["Rosa", "Rosa kneading", "Up at four"],
        ["Tom", "Tom icing", "Makes the cakes"],
      ] as const) {
        const item = items.filter({ has: page.getByRole("heading", { name }) });
        const picture = item.getByRole("img", { name: alt });
        await picture.scrollIntoViewIfNeeded();
        await expect
          .poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth))
          .toBeGreaterThan(0);
        // From the site's own folder, as WebP where the browser takes it.
        const file = await picture.evaluate((image: HTMLImageElement) => image.currentSrc);
        expect(file).toMatch(/^file:.*\.webp$/);
        files.push(file);
        await expect(item.getByText(text)).toBeVisible();
      }
      expect(new Set(files).size).toBe(2);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);

      const link = items.first().getByRole("link", { name: "About Rosa" });
      await expect(link).toHaveAttribute("href", "about.html");
      await link.click();
      await expect(page).toHaveURL(/about\.html$/);
    });
  });
}

test("runs nothing one drew, and leaves out one that would break the page", async ({ page }) => {
  await expect(page).not.toHaveTitle("run");
  await expect(page.locator(".wf-own script, .wf-own [onerror]")).toHaveCount(0);
  await expect(page.locator(".wf-own")).toHaveCount(3);
  await expect(page.getByText("Broken")).toHaveCount(0);
});

test("keeps each inside its place, with ids of its own", async ({ page }) => {
  const ids = await page
    .locator(".wf-own [id]")
    .evaluateAll((elements) => elements.map((element) => element.id));
  expect(ids.length).toBeGreaterThan(2);
  expect(new Set(ids).size).toBe(ids.length);

  // What reaches out of its place is cut there, so the page never scrolls sideways.
  const [scrolls, window] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(scrolls).toBeLessThanOrEqual(window);
  await expect(card(page, "First")).toHaveCSS("overflow-x", "clip");
});

test.describe("on a short page of a theme that colours every second section", () => {
  test.use({ viewport: { width: 1280, height: 1600 } });
  test.beforeEach(({ page }) => openSite(page, OWN_COMPONENT_SITE, "short/index.html"));

  test("counts as a section, and the last one is on the Footer", async ({ page }) => {
    const sections = page.locator("#main > section");
    await expect(sections).toHaveCount(4);
    const [story, banner, place, order] = await sections.evaluateAll((all) =>
      all.map((each) => getComputedStyle(each).backgroundColor),
    );
    expect(banner).not.toBe(story);
    expect([place, order]).toEqual([story, banner]);

    const [last, footer, above] = await page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
      return [
        box("#main > section:last-child")?.bottom,
        box("footer.site-footer")?.top,
        [box("#main > section:nth-child(3)")?.bottom, box("#main > section:last-child")?.top],
      ] as const;
    });
    expect(last).toBeCloseTo(footer ?? 0, 0);
    expect((above[1] ?? 0) - (above[0] ?? 0)).toBeGreaterThan(20);
  });

  test("has the page's one main heading, and no button that goes nowhere", async ({ page }) => {
    await expect(page.locator("h1")).toHaveText(["Banner"]);
    await expect(page.getByText("Order now")).toHaveCount(0);
    await expect(page.getByText("Our menu")).toHaveCSS("text-decoration-line", "none");
  });
});

test.describe("a picture that opens larger (#2164)", () => {
  test.beforeEach(({ page }) => openSite(page, OWN_COMPONENT_SITE, "larger/index.html"));

  /** The link round the picture whose alt text is `alt`. */
  const linkOf = (page: Page, alt: string) =>
    page.getByRole("link", { name: `Open a larger image: ${alt}` });

  test("opens over the page with its own caption, by a click or a key, and closes", async ({
    page,
    browserName,
  }) => {
    // Quarantined in Chromium on macOS (#3106): the second picture's outline doesn't show there once
    // the keyboard is on it, for a reason not known yet.
    test.fixme(
      browserName === "chromium" && process.platform === "darwin",
      "#3106: a larger picture's keyboard outline doesn't show in Chromium on macOS",
    );
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveCount(0);
    for (const [alt, caption, open] of [
      ["Our shop", "The shop, in 1998", "click"],
      ["Rosa", "The baker, in 1998", "key"],
    ] as const) {
      const link = linkOf(page, alt);
      if (open === "click") await link.click();
      else {
        // With the keyboard in use, or its focus isn't shown. WebKit's Tab passes links by.
        await page.keyboard.press("Tab");
        await link.focus();
        // On the picture, inside its edge: this one is placed apart from its link, in a box that clips.
        const ring = link.getByRole("img");
        await expect(ring).toHaveCSS("outline-style", "solid");
        await expect(ring).toHaveCSS("outline-offset", /^-/);
        await page.keyboard.press("Enter");
      }
      await expect(dialog).toBeVisible();
      const large = dialog.getByRole("img", { name: alt });
      await expect
        .poll(() => large.evaluate((image: HTMLImageElement) => image.naturalWidth))
        .toBeGreaterThan(0);
      await expect(dialog.getByText(caption)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(link).toBeFocused();
    }
  });

  test("stays the size it is with the keyboard on it, its height its own or its width's (#3087)", async ({
    page,
  }) => {
    const link = linkOf(page, "Our shop");
    const picture = link.getByRole("img");
    for (const height of ["160px", "auto"]) {
      await picture.evaluate((image, height) => {
        image.setAttribute("class", "");
        image.style.cssText = `width: 400px; height: ${height}`;
      }, height);
      await page.keyboard.press("Tab");
      await link.blur();
      const before = await boxOf(picture);
      await link.focus();
      await expect(picture).toHaveCSS("border-top-width", "6px");
      const after = await boxOf(picture);
      expect(after.width).toBeCloseTo(before.width, 0);
      expect(after.height).toBeCloseTo(before.height, 0);
    }
  });

  test("stays the size it is with the keyboard on it, as wide as its file (#3087)", async ({
    page,
  }) => {
    await openSite(page, RINGS_SITE, "index.html");
    const link = linkOf(page, "As wide as it is");
    const picture = link.getByRole("img");
    await picture.scrollIntoViewIfNeeded();
    await expect.poll(async () => (await boxOf(picture)).width).toBeGreaterThan(100);
    const { width, height } = await boxOf(picture);
    await page.keyboard.press("Tab");
    await link.focus();
    await expect(picture).toHaveCSS("outline-style", "solid");
    expect(await boxOf(picture)).toMatchObject({ width, height });
  });

  test("rings the whole of a picture that a link in a line is round (#3087)", async ({ page }) => {
    // As a component's own logo: the link is as high as its line, whatever is in it.
    await page
      .locator(".wf-own img")
      .first()
      .evaluate((image) => {
        const link = document.createElement("a");
        link.href = "#";
        const logo = document.createElement("img");
        logo.src = (image as HTMLImageElement).currentSrc;
        logo.style.cssText = "display: inline; width: 150px; height: 90px";
        logo.alt = "Logo";
        link.append(logo);
        (image.closest(".wf-own") ?? document.body).append(link);
      });
    const link = page.getByRole("link", { name: "Logo", exact: true });
    const logo = link.getByRole("img");
    await expect(logo).toHaveCSS("outline-style", "none");
    await page.keyboard.press("Tab");
    await link.focus();
    await expect(logo).toHaveCSS("outline", /solid/);
    await expect(logo).toHaveCSS("box-shadow", /0px 0px 0px 6px/);
  });

  test("is laid out as one that doesn't, and isn't a link of its own in a link", async ({
    page,
  }) => {
    const own = card(page, "The shop");
    const [larger, plain] = [
      await boxOf(linkOf(page, "Our shop").getByRole("img")),
      await boxOf(own.locator("img.plain")),
    ];
    expect([larger.width, larger.height]).toEqual([plain.width, plain.height]);
    await expect(own.locator("a a")).toHaveCount(0);
    await own.locator("a.card").click();
    await expect(page).toHaveURL(/about\.html$/);
  });

  test("leaves nothing hand-written that Webforge's scripts read, and no button", async ({
    page,
  }) => {
    await expect(page.getByText("Hand-written")).toHaveCount(2);
    await expect(page.locator(".wf-own [data-wf-consent], .wf-own button")).toHaveCount(0);
    await expect(page.getByText("Order now")).toHaveCount(0);
    // One for each picture that opens larger: not the link to an email address.
    await expect(page.locator(".wf-own [data-wf-lightbox-item]")).toHaveCount(2);
    await expect(page.locator("dialog")).toHaveCount(1);
  });

  test.describe("without scripts", () => {
    test.use({ javaScriptEnabled: false });

    test("is a link to its file", async ({ page }) => {
      await linkOf(page, "Rosa").getByRole("img").click();
      await expect(page).toHaveURL(/^file:.*\/portrait[^/]*\.(?:png|jpe?g)$/);
    });
  });
});

test.describe("carousels and tabs (#2164)", () => {
  test.beforeEach(({ page }) => openSite(page, OWN_COMPONENT_SITE, "moving/index.html"));

  const carousel = (page: Page, name: string) => page.getByRole("region", { name });

  /** That `own`, which fades, is at slide `index`: Playwright counts the ones faded out as visible. */
  const isAt = (own: Locator, index: number, when?: string) =>
    expect(own, when).toHaveAttribute("data-current", String(index));

  test.describe("with motion", () => {
    test.use({ motion: true, reducedMotion: "no-preference" });

    test("move by Webforge's arrows, and one that moves by itself can be stopped", async ({
      page,
    }) => {
      const plain = carousel(page, "Plain slides");
      // No class of the component's hides or covers it.
      const stop = plain.getByRole("button", { name: "Stop the slides" });
      await stop.click();
      await expect(plain.getByRole("button", { name: "Play the slides" })).toBeVisible();
      await plain.getByRole("button", { name: "Next slide" }).click();
      await expect(plain.getByText("Plain Two")).toBeInViewport();
      await expect(plain.getByText("Plain One")).not.toBeInViewport();
      await plain.getByRole("button", { name: "Slide 3 of 3" }).click();
      await expect(plain.getByText("Plain Three")).toBeInViewport();
      // The other carousel on the page is where it was.
      await expect(carousel(page, "Own slides").getByText("Own One")).toBeInViewport();
    });
  });

  test("move by the component's own arrows, over the slides, with a link in one still a link", async ({
    page,
  }) => {
    const own = carousel(page, "Own slides");
    await expect(own.getByRole("button")).toHaveCount(2);
    const next = own.getByRole("button", { name: "Next slide" });
    const [arrow, strip] = [
      await boxOf(next),
      await boxOf(own.locator("[data-wf-carousel-track]")),
    ];
    expect(arrow.y).toBeGreaterThan(strip.y);
    expect(arrow.y + arrow.height).toBeLessThan(strip.y + strip.height);
    // Half way down the slides.
    expect(arrow.y + arrow.height / 2 - strip.y - strip.height / 2).toBeCloseTo(0, 0);
    await next.click();
    await isAt(own, 1);

    // With the keyboard in use, or its focus isn't shown. WebKit's Tab passes buttons by.
    await page.keyboard.press("Tab");
    await next.focus();
    // The browser's own two colours, so it shows on whatever is behind it (#3087).
    await expect(next).toHaveCSS("outline-style", "solid");
    await expect(next).toHaveCSS("outline-color", "rgb(0, 0, 0)");
    await expect(next).toHaveCSS("box-shadow", /rgb\(255, 255, 255\) 0px 0px 0px 6px/);
    await page.keyboard.press("Enter");
    const link = own.getByRole("link", { name: "Own link Three" });
    await isAt(own, 2);
    await link.click();
    await expect(page).toHaveURL(/about\.html$/);
  });

  for (const [device, viewport] of [
    ["a small window", { width: 960, height: 600 }],
    ["a phone", { width: 375, height: 700 }],
  ] as const) {
    test.describe(`on ${device}`, () => {
      test.use({ viewport });

      test("own arrows leave the button that stops the slides clear, half way down them", async ({
        page,
      }) => {
        const own = carousel(page, "Hover slides");
        const strip = await boxOf(own.locator("[data-wf-carousel-track]"));
        for (const name of ["Previous slide", "Next slide"]) {
          const arrow = await boxOf(own.getByRole("button", { name }));
          expect(arrow.y).toBeCloseTo(strip.y, 0);
          expect(arrow.height).toBeCloseTo(strip.height, 0);
          expect(arrow.width).toBe(48);
        }
        // Either way round, by a click where it is.
        const play = own.getByRole("button", { name: "Play the slides" });
        const stop = own.getByRole("button", { name: "Stop the slides" });
        await play.scrollIntoViewIfNeeded();
        const { x, y, width, height } = await boxOf(play);
        await page.mouse.click(x + width / 2, y + height / 2);
        await expect(stop).toBeVisible();
        await page.mouse.click(x + width / 2, y + height / 2);
        await expect(play).toBeVisible();
      });

      test("arrows that show under the pointer show to the keyboard", async ({ page }) => {
        const own = carousel(page, "Hover slides");
        const opacity = (name: string) =>
          own.getByRole("button", { name }).evaluate((button) => {
            let seen = 1;
            for (let each: Element | null = button; each !== null; each = each.parentElement) {
              seen *= Number(getComputedStyle(each).opacity);
            }
            return seen;
          });
        await page.mouse.move(0, 0);
        for (const name of ["Previous slide", "Next slide"]) {
          await expect.poll(() => opacity(name)).toBe(0);
          // With the keyboard in use, or its focus isn't shown. WebKit's Tab passes buttons by.
          await page.keyboard.press("Tab");
          await own.getByRole("button", { name }).focus();
          await expect.poll(() => opacity(name)).toBe(1);
        }
      });

      test("a tab not chosen leaves nothing to see, nor moves the next one down", async ({
        page,
      }) => {
        for (const [first, last] of [
          ["Bread", "Tea"],
          ["Monday", "Wednesday"],
        ] as const) {
          const tabs = page
            .locator("[data-wf-tabs]")
            .filter({ has: page.getByRole("tab", { name: first }) });
          const places: number[] = [];
          for (const tab of await tabs.getByRole("tab").all()) {
            await tab.click();
            const id = await tab.getAttribute("aria-controls");
            for (const panel of await tabs.locator("[data-wf-tab]").all()) {
              const box = await panel.boundingBox();
              if ((await panel.getAttribute("id")) !== id) expect(box?.height ?? 0).toBe(0);
              else places.push(Math.round((box?.y ?? 0) + (await page.evaluate(() => scrollY))));
            }
          }
          expect(places, `${first} to ${last}`).toEqual(places.map(() => places[0]));
          // And none leaves a space under the one that shows.
          await tabs.getByRole("tab", { name: first }).click();
          const [whole, panel] = [
            await boxOf(tabs),
            await boxOf(tabs.locator("[data-wf-tab]").first()),
          ];
          expect(whole.y + whole.height).toBeCloseTo(panel.y + panel.height, 0);
        }
      });
    });
  }

  test("show what the component's own link goes to, each time it's followed", async ({ page }) => {
    // As a browser older than "until-found" reads it, as in carousel.spec.ts: others show the tab.
    await page.addInitScript(() => {
      const set = Element.prototype.setAttribute;
      Element.prototype.setAttribute = function (name, value) {
        set.call(this, name, name === "hidden" ? "" : value);
      };
    });
    await page.reload();
    const own = carousel(page, "Own slides");
    const prices = page.getByText("Loaves from £4");
    for (const time of ["first", "second"]) {
      await page.getByRole("link", { name: "Go to the third" }).click();
      await isAt(own, 2, time);
      await own.getByRole("button", { name: "Next slide" }).click();
      await isAt(own, 0, time);
    }
    for (const time of ["first", "second"]) {
      await page.getByRole("link", { name: "See the prices" }).click();
      await expect(prices, time).toBeVisible();
      await page.getByRole("tab", { name: "Times" }).click();
      await expect(prices, time).toBeHidden();
    }
  });

  test("show one panel at a time, by a click or the arrow keys", async ({ page }) => {
    const [times, prices] = [page.getByText("Seven to three"), page.getByText("Loaves from £4")];
    await expect(times).toBeVisible();
    await expect(prices).toBeHidden();
    await page.getByRole("tab", { name: "Prices" }).click();
    await expect(prices).toBeVisible();
    await expect(times).toBeHidden();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("tab", { name: "Times" })).toBeFocused();
    await expect(times).toBeVisible();
  });

  test.describe("for a visitor who asked for less motion, on a phone", () => {
    test.use({
      viewport: { width: 375, height: 700 },
      contextOptions: { reducedMotion: "reduce" },
    });

    test("don't move by themselves, and never push the page sideways", async ({ page }) => {
      const plain = carousel(page, "Plain slides");
      await expect(plain.getByRole("button", { name: "Play the slides" })).toBeVisible();
      await expect(plain.getByText("Plain One")).toBeInViewport();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      for (const button of await page.locator("[data-wf-carousel-controls] button").all()) {
        const { width, height } = await boxOf(button);
        expect(Math.min(width, height)).toBeGreaterThanOrEqual(24);
      }
    });
  });

  test.describe("without scripts", () => {
    test.use({ javaScriptEnabled: false });

    test("scroll, with no buttons, and every panel under its label", async ({ page }) => {
      await expect(page.locator(".wf-own button:visible")).toHaveCount(0);
      const last = page.getByText("Plain Three");
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport();
      for (const words of ["Times", "Seven to three", "Prices", "Loaves from £4"]) {
        await expect(page.locator(".wf-own").getByText(words, { exact: true })).toBeVisible();
      }
    });
  });
});

test.describe("pictures that open larger in a row, and swapped by width (#2164)", () => {
  test.beforeEach(({ page }) => openSite(page, OWN_COMPONENT_SITE, "row/index.html"));

  test("are spaced and lined as ones that don't", async ({ page }) => {
    const placed = (row: string) =>
      page.locator(`.${row} img`).evaluateAll((images) => {
        const start = images[0]?.closest("div")?.getBoundingClientRect().x ?? 0;
        return images.map((image) => {
          const { x, width, height } = image.getBoundingClientRect();
          return [Math.round(x - start), width, height];
        });
      });
    const larger = await placed("larger-row");
    expect(larger).toEqual(await placed("plain-row"));
    // They overlap: each starts before the one before it ends.
    const [[first = 0, width = 0] = [], [second = 0] = []] = larger;
    expect(second).toBeLessThan(first + width);
    await expect(page.locator(".larger-row > a")).toHaveCount(3);
  });

  for (const [device, width, shown, size] of [
    ["a phone", 375, "on-phone", 96],
    ["a computer", 1280, "on-computer", 192],
  ] as const) {
    test.describe(`on ${device}`, () => {
      test.use({ viewport: { width, height: 700 } });

      test("the keyboard stops only on the one that shows", async ({ page, browserName }) => {
        const box = page.locator(".swap-box");
        const picture = box.locator(`img.${shown}`);
        // As tall as what it's in, whose height a link with a box of its own would lose.
        expect(await boxOf(picture)).toMatchObject({ width: size, height: 96 });
        await expect(box.locator("a:visible")).toHaveCount(1);
        // WebKit's Tab passes every link by, so what it can show is above.
        if (browserName === "webkit") return;
        await page.locator(".larger-row a").last().focus();
        await page.keyboard.press("Tab");
        await expect(box.locator("a", { has: page.locator(`img.${shown}`) })).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(page.getByRole("link", { name: "Read more" })).toBeFocused();
      });
    });
  }

  test("beside a button in a link, which goes where the link does", async ({ page }) => {
    await page.getByRole("link", { name: "Read more" }).getByText("Read more").click();
    await expect(page).toHaveURL(/about\.html$/);
  });
});
