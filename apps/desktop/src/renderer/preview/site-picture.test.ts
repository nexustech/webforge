import { newId } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { describe, expect, it, vi } from "vitest";
import type { PreviewApi, SitePictureContent } from "../../shared/ipc/preview.js";
import { starterSite } from "../../shared/starter-site.js";
import { contentToDraw } from "./preview-commands.js";
import { giveSitePictures } from "./site-picture.js";

const SESSION = "11111111-1111-4111-8111-111111111111";

/** The starter site with an About page in a folder, and a Draft page beside it. */
function siteOf() {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  const about = newId("page");
  site.pages[about] = { ...structuredClone(home), id: about, slug: "about", folder: "services" };
  const draft = newId("page");
  site.pages[draft] = { ...structuredClone(home), id: draft, slug: "draft" };
  const draftPage = site.pages[draft];
  if (draftPage !== undefined) draftPage.settings.draft = true;
  site.pageOrder.push(about, draft);
  return { site, about };
}

/** The `preview` API's `onSitePicture`, whose `give` the test calls as main's request would. */
function fakeApp() {
  let give: (() => Promise<SitePictureContent | null>) | undefined;
  const stop = vi.fn();
  const app: Pick<PreviewApi, "onSitePicture"> = {
    onSitePicture: (given) => {
      give = given;
      return stop;
    },
  };
  return { app, stop, ask: () => give?.() };
}

describe("contentToDraw (#2129)", () => {
  it("is the site as it is published, and the page's file as the build names it", () => {
    const { site, about } = siteOf();

    const drawn = contentToDraw(site, siteLibrary, about);

    expect(drawn.page).toBe("services/about.html");
    // Draft pages are left out, as the export leaves them out.
    const paths = drawn.content.snapshot.pages.map((page) => page.path);
    expect(paths).toContain("services/about");
    expect(paths).not.toContain("draft");
    expect(paths).toHaveLength(Object.keys(site.pages).length - 1);
  });
});

describe("giveSitePictures (#1175, #2129)", () => {
  it("gives the open site's home page, as it stands, with its opening", async () => {
    const { site } = siteOf();
    // The site as it stands when asked, not as it was when the window opened.
    let now = structuredClone(site);
    const { app, ask } = fakeApp();
    giveSitePictures(app, {
      site: () => now,
      library: () => siteLibrary,
      sessionId: () => SESSION,
    });
    now = structuredClone(site);
    now.settings.general.name = "Renamed Bakery";

    const given = await ask();

    expect(given).toEqual({
      sessionId: SESSION,
      ...contentToDraw(now, siteLibrary, now.homePageId),
    });
    expect(given?.page).toBe("index.html");
    expect(given?.content.snapshot.name).toBe("Renamed Bakery");
  });

  it("stops listening with the function it returns", () => {
    const { site } = siteOf();
    const { app, stop } = fakeApp();
    const stopGiving = giveSitePictures(app, {
      site: () => site,
      library: () => siteLibrary,
      sessionId: () => SESSION,
    });

    stopGiving();
    expect(stop).toHaveBeenCalledOnce();
  });
});
