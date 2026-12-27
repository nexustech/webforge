import { describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { sessionWith } from "../testing/fixtures.js";
import { groupsDrawn, type ItemCssApi, itemCssApi, itemCssOf, tokensIn } from "./item-css.js";

/** The canvas styles worker, answering with `html` and a rule for each class but `none`. */
function fakeApi(html: string | null | "failed"): ItemCssApi {
  return {
    itemHtml: vi.fn(async () =>
      html === "failed" ? { status: "failed" as const } : { status: "html" as const, html },
    ),
    classCss: vi.fn(async (_theme, classes: readonly string[]) => ({
      status: "css" as const,
      css: classes.map((name) =>
        name === "none" ? null : `.${name} { color: var(--color-${name}); }`,
      ),
    })),
  };
}

describe("itemCssOf (3.14)", () => {
  const site = starterSite();
  const page = site.homePageId;

  it("gives the item's markup and each class's rule, in the markup's order, once each", async () => {
    const api = fakeApi(
      '<section class="p-4 none">\n  <h2 class="text-primary p-4">Hi</h2>\n</section>\n',
    );

    const css = await itemCssOf(site, page, "hero", api);

    expect(css).toEqual({
      status: "ready",
      html: '<section class="p-4 none">\n  <h2 class="text-primary p-4">Hi</h2>\n</section>\n',
      rules: [
        { className: "p-4", css: ".p-4 { color: var(--color-p-4); }" },
        { className: "text-primary", css: ".text-primary { color: var(--color-text-primary); }" },
      ],
    });
    expect(api.itemHtml).toHaveBeenCalledWith(
      expect.objectContaining({ pageId: page, nodeId: "hero", sizes: expect.any(Object) }),
    );
  });

  it("asks for at most 200 classes at once", async () => {
    const many = Array.from({ length: 450 }, (_, n) => `c${n}`).join(" ");
    const api = fakeApi(`<div class="${many}"></div>`);

    const css = await itemCssOf(site, page, "hero", api);

    expect(vi.mocked(api.classCss).mock.calls.map(([, classes]) => classes.length)).toEqual([
      200, 200, 50,
    ]);
    expect(css.status === "ready" && css.rules).toHaveLength(450);
  });

  it("says when the item is hidden, gone or couldn't be written", async () => {
    expect(await itemCssOf(site, page, "hero", fakeApi(""))).toEqual({ status: "hidden" });
    expect(await itemCssOf(site, page, "hero", fakeApi(null))).toEqual({ status: "failed" });
    expect(await itemCssOf(site, page, "hero", fakeApi("failed"))).toEqual({ status: "failed" });
  });
});

describe("groupsDrawn (#2974)", () => {
  const groups = [
    { field: "lookBackground", classes: "bg-primary!", fromLook: true },
    { field: "lookOpacity", classes: "opacity-50!" },
    { field: "lookBackground", classes: "text-primary-content!", byPlace: true },
    { field: "lookBackground", classes: "wf-links-as-text", byPlace: true },
  ] as const;

  it("puts the text's colour with the Background it goes with", () => {
    const drawn = '<h2 class="bg-primary! text-primary-content! wf-links-as-text">Hello</h2>';
    expect(groupsDrawn(groups, drawn)).toEqual([
      {
        field: "lookBackground",
        classes: "bg-primary! text-primary-content! wf-links-as-text",
        fromLook: true,
      },
      { field: "lookOpacity", classes: "opacity-50!" },
    ]);
  });

  it("leaves out what the item's place did, never a control's own classes", () => {
    const left = (html: string) => groupsDrawn(groups, html).map(({ classes }) => classes);
    const own = ["bg-primary!", "opacity-50!"];
    expect(left('<h2 class="bg-primary! opacity-50!">Hello</h2>')).toEqual(own);
    // Nor what an item inside has, on a Background of its own.
    const inside = '<h2 class="bg-primary! text-primary-content! wf-links-as-text">Hello</h2>';
    expect(left(`<section class="bg-primary! opacity-50!">${inside}</section>`)).toEqual(own);
  });

  it("finds an Icon's inside its row", () => {
    const icon = '<div class="site-icon"><i class="bg-primary! text-primary-content!"></i></div>';
    expect(groupsDrawn(groups, icon)[0]?.classes).toBe("bg-primary! text-primary-content!");
  });
});

describe("tokensIn (3.14)", () => {
  it("lists the theme tokens a rule uses, once each", () => {
    expect(
      tokensIn(
        ".x { color: var(--color-primary); border-color: var(--color-primary); padding: var(--spacing) }",
      ),
    ).toEqual(["--color-primary", "--spacing"]);
    expect(tokensIn(".x { display: flex }")).toEqual([]);
  });
});

describe("itemCssApi (C5, #2163)", () => {
  it("asks with what the site's own components drew on that page", async () => {
    const site = starterSite();
    const api = fakeApi("<p>Cakes</p>");
    const drawn = { card: { html: "<p>Cakes</p>" } };
    const drawnOn = vi.fn(() => drawn);

    await itemCssOf(site, site.homePageId, "hero", itemCssApi(api, sessionWith(site), { drawnOn }));

    expect(drawnOn).toHaveBeenCalledWith(site, site.homePageId);
    expect(vi.mocked(api.itemHtml).mock.calls[0]?.[0].snapshot.drawings).toEqual(drawn);
  });
});
