import { editor } from "./editor.js";
import { chooseFromMenu } from "./menus.js";
import { expect, test } from "./test.js";

// Custom Code (2.11, F-ED-15): offered in Advanced mode only, its HTML shown on the canvas without
// its scripts, and still there to select in Simple mode.

// The test takes the fixture's app and window (test.ts), launched and closed for it.

test("adds Custom Code in Advanced mode, shows its HTML without scripts, keeps it in Simple", async ({
  app,
  page,
}) => {
  const { canvas, left, right: panel } = editor(page);
  const item = (name: string) => left.getByRole("button", { name, exact: true });
  const useMode = async (name: string) => {
    await chooseFromMenu(app, page, "View", name);
  };
  await left.getByRole("tab", { name: "Elements" }).click();
  await expect(item("Heading")).toBeVisible();
  await expect(item("Custom Code")).toHaveCount(0);

  await useMode("Use Advanced Mode");
  await left.getByRole("tab", { name: "Add" }).click();
  await left.getByRole("tab", { name: "Elements" }).click();
  await item("Custom Code").click();
  const html = panel.getByLabel("HTML");
  await html.fill('<p class="promo">Sale on today</p><script>window.customRan = true</script>');
  await html.blur();

  const custom = canvas.locator(".site-custom-code");
  await expect(custom.locator("p.promo")).toHaveText("Sale on today");
  await expect(custom.locator("script")).toHaveCount(0);
  expect(await custom.evaluate(() => "customRan" in window)).toBe(false);

  // Opened in Simple mode, it stays on the page, selectable; only adding another is Advanced.
  await useMode("Use Simple Mode");
  await expect(custom).toBeVisible();
  await expect(item("Custom Code")).toHaveCount(0);
});

/** A drawing with a gradient by attribute, one in a style by way of another, and a clip. */
const DRAWING =
  '<svg id="drawing" viewBox="0 0 90 30" width="90"><defs>' +
  '<linearGradient id="a" gradientUnits="userSpaceOnUse" x2="30"><stop stop-color="red"/>' +
  '<stop offset="1" stop-color="blue"/></linearGradient><radialGradient id="b" href="#a"/>' +
  '<clipPath id="c" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5"/></clipPath>' +
  '</defs><rect width="30" height="30" fill="url(#a)" clip-path="url(#c)"/>' +
  '<rect x="30" width="30" height="30" style="fill:url(#b);stroke:url(#a);clip-path:url(#c)"/></svg>';

test.describe(() => {
  test.use({
    siteFile: {
      name: "Drawing",
      build: (site) => {
        const home = site.pages[site.homePageId];
        if (home === undefined) throw new Error("no home page");
        home.doc.content.push({ type: "CustomCode", props: { id: "drawing-code", code: DRAWING } });
      },
    },
  });

  test("shows an SVG's gradients and clips, which ask for nothing (#2833, #2892)", async ({
    page,
  }) => {
    const { canvas } = editor(page);
    const drawing = canvas.locator("#drawing");
    await expect(drawing).toBeVisible();

    // What the browser made of the cleaned code: SVG's own elements, their attributes read.
    const read = await drawing.evaluate((svg) => {
      const byId = (id: string) => svg.querySelector(`#${id}`);
      const [linear, radial, clip] = [byId("a"), byId("b"), byId("c")];
      return {
        kinds: [linear, radial, clip].map((element) => element?.constructor.name),
        units: linear?.getAttribute("gradientUnits"),
        clipUnits: clip?.getAttribute("clipPathUnits"),
        from: radial?.getAttribute("href"),
        fills: [...svg.querySelectorAll(":scope > rect")].map((rect) => {
          const { fill, stroke, clipPath } = getComputedStyle(rect);
          return [fill, stroke, clipPath];
        }),
      };
    });
    expect(read).toEqual({
      kinds: ["SVGLinearGradientElement", "SVGRadialGradientElement", "SVGClipPathElement"],
      units: "userSpaceOnUse",
      clipUnits: "objectBoundingBox",
      from: "#a",
      fills: [
        ['url("#a")', "none", 'url("#c")'],
        ['url("#b")', 'url("#a")', 'url("#c")'],
      ],
    });

    // What the canvas asks for from here, and the web addresses its content policy refuses.
    const requests: string[] = [];
    page.on("request", (request) => {
      if (request.frame() !== page.mainFrame()) requests.push(request.url());
    });
    const body = canvas.locator("body");
    await body.evaluate(({ ownerDocument }) => {
      ownerDocument.addEventListener("securitypolicyviolation", ({ blockedURI }) => {
        ownerDocument.body.dataset.refused = `${ownerDocument.body.dataset.refused ?? ""}${blockedURI} `;
      });
    });
    /** Puts `html` at the end of the canvas's page, and waits until it's drawn. */
    const draw = (html: string) =>
      body.evaluate(async (element, code) => {
        const holder = element.ownerDocument.createElement("div");
        holder.innerHTML = code;
        element.append(holder);
        for (const _ of [1, 2]) await new Promise((drawn) => requestAnimationFrame(drawn));
      }, html);
    const picture = (address: string) =>
      draw(`<div style="height:20px;background-image:url(${address})"></div>`);

    // Drawn afresh, then a picture of the app's own and one on the web: once those are told of,
    // anything the drawing asked for would have been too.
    await draw(await drawing.evaluate((svg) => svg.outerHTML));
    await picture("after-the-drawing.png");
    await picture("https://example.com/a.png");
    await expect(body).toHaveAttribute("data-refused", "https://example.com/a.png ");
    const controls = [
      expect.stringMatching(/after-the-drawing\.png$/),
      // Told of though it's refused.
      "https://example.com/a.png",
    ];
    await expect.poll(() => requests).toEqual(controls);

    // Where `url(#a)` does ask, for the page's own address, it's told of: the reason a style may
    // have one only in what paints and clips.
    await picture("#a");
    await expect.poll(() => requests).toEqual([...controls, expect.any(String)]);
  });
});
