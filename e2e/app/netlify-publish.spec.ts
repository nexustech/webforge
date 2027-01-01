import type { Page } from "@playwright/test";
import { insertPage, newId } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { timeForRun } from "./budget.js";
import { clickOnCanvas } from "./canvas-click.js";
import { editor } from "./editor.js";
import { needsKeychain } from "./launch.js";
import { type MockNetlify, netlifyTest, publishable } from "./netlify-mock.js";
import { storedOwn, trustSources } from "./own-components.js";
import { answerQuestion } from "./questions.js";
import { addShopPicture, SHOP } from "./shop-front.js";
import { expect, type SiteFile } from "./test.js";

// Publishing to Netlify (4.2, #70) through 4.5's flow, against a mock of Netlify's API on this
// computer (`netlify-mock.ts`), which only an unpackaged app is pointed at. The destination is
// saved through 4.2's own calls, as 4.4b's form saves it: a pasted token, and the site. Each publish
// is the call the dialog and Version History make (`publish.publish`): main reads, gates and records
// it, and the export worker builds and sends it, as for any destination. The same done through the
// Publish dialog itself is `netlify-destination.spec.ts` (4.4b).

/** What these tests call of `window.webforge`. */
type Webforge = {
  readonly project: { getCurrent(): Promise<{ sessionId: string } | null> };
  readonly netlify: {
    signInWithToken(token: string): Promise<{ status: string; handle?: string }>;
    saveDestination(
      sessionId: string,
      draft: { name: string; site: { id: string; name: string } },
      signIn: { handle: string },
    ): Promise<{ status: string; destination?: { id: string } }>;
    checkAccess(
      sessionId: string,
      account: { saved: string },
      siteId: string,
    ): Promise<{ status: string; protected?: boolean }>;
  };
  readonly versions: {
    list(sessionId: string): Promise<{
      status: string;
      versions?: { id: string; reason: string; createdAt: string }[];
    }>;
  };
  readonly publish: {
    publish(
      sessionId: string,
      destinationId: string,
      operationId: string,
      options: { replaceOtherSite: boolean; versionId?: string },
    ): Promise<{
      status: string;
      drawings?: Record<string, object>;
      restored?: boolean;
      uploaded?: number;
      unchanged?: number;
      removed?: number;
      leftOut?: { warnings: { code: string; detail: string }[]; warningCount: number };
    }>;
  };
};

/**
 * The fixture (test.ts), each test given the mock of Netlify's API, which the app is pointed at,
 * stopped after the app has closed. Its sign-in is kept in the OS keychain, so a system without one
 * skips the test before anything starts.
 */
const test = netlifyTest;

// Its sign-in is kept in the OS keychain, so a system without one skips the file before
// anything starts.
needsKeychain("the sign-in is kept in the OS keychain, Windows' and macOS's (ADR 0006 §5)");

/** Rosa's Bakery, with its web address, as `build` changes it (the fixture's `siteFile`). */
const rosasWithAddress = (build: SiteFile["build"]): SiteFile => ({
  name: "Rosa's Bakery",
  build: (site, store) => {
    site.settings.address.url = "https://rosas-bakery.netlify.app";
    build(site, store);
  },
});

// A site with a contact form sending through Netlify Forms.
test.use({
  siteFile: rosasWithAddress((site) => {
    site.settings.forms.service = { kind: "netlify" };
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content.push({ type: "ContactForm", props: { id: "write", title: "Write to us" } });
  }),
});

/** Saves the mock's site `siteId` as destination "Netlify", signed in with its token. */
async function addNetlify(page: Page, mock: MockNetlify, siteId: string) {
  return page.evaluate(
    async ({ token, siteId: id }) => {
      const { project, netlify: calls } = (window as unknown as { webforge: Webforge }).webforge;
      const sessionId = (await project.getCurrent())?.sessionId ?? "";
      const signedIn = await calls.signInWithToken(token);
      if (signedIn.handle === undefined) throw new Error(`not signed in: ${signedIn.status}`);
      const saved = await calls.saveDestination(
        sessionId,
        { name: "Netlify", site: { id, name: "rosas-bakery" } },
        { handle: signedIn.handle },
      );
      if (saved.destination === undefined) throw new Error(`not saved: ${saved.status}`);
      return { sessionId, destinationId: saved.destination.id };
    },
    { token: mock.token, siteId },
  );
}

/**
 * Publishes the open site to destination `destinationId`, as it is or as saved version
 * `versionId` is: Publish's own call, which the dialog and Version History make.
 */
function publish(page: Page, sessionId: string, destinationId: string, versionId?: string) {
  return page.evaluate(
    ({ session, destination, version }) =>
      (window as unknown as { webforge: Webforge }).webforge.publish.publish(
        session,
        destination,
        crypto.randomUUID(),
        version === undefined
          ? { replaceOtherSite: false }
          : { replaceOtherSite: false, versionId: version },
      ),
    { session: sessionId, destination: destinationId, version: versionId },
  );
}

test("publishes to Netlify sending only what changed, with its forms named, and republishes by restoring a deploy it keeps (4.2)", async ({
  page,
  netlify,
}) => {
  const siteId = await netlify.addSite("rosas-bakery");
  await publishable(page);
  const { sessionId, destinationId } = await addNetlify(page, netlify, siteId);

  // The first publish sends every file, and Netlify finds the contact form by its name. The mock
  // refuses a file that isn't whole, by its digest, or comes without its length (#2850).
  const first = await publish(page, sessionId, destinationId);
  const sentFirst = netlify.uploads();
  expect(first).toEqual({
    status: "published",
    url: netlify.addressOf("rosas-bakery"),
    check: "live",
    uploaded: sentFirst.length,
    unchanged: 0,
    removed: 0,
    versionSaved: true,
    // What a phone downloads for each page, for Site Check (#2286).
    sizes: {
      pages: expect.arrayContaining([expect.objectContaining({ path: "index" })]),
      leftOut: { untrusted: false, other: false },
    },
  });
  expect(sentFirst).toContain("index.html");
  expect(sentFirst).toContain("thank-you.html");
  const firstDeploy = await netlify.live(siteId);
  expect(netlify.file(siteId, "index.html")).toContain('data-netlify="true"');
  expect((await netlify.forms(siteId)).map(({ name }) => name)).toEqual(["Contact form"]);

  // A change to the home page alone, its description: only what it changed goes up again.
  await editor(page).right.getByRole("tab", { name: "Site" }).click();
  await page
    .getByRole("list", { name: "Pages" })
    .getByRole("button", { name: "Actions for “Home”" })
    .click();
  await page.getByRole("menuitem", { name: "Page Settings…" }).click();
  const settings = page.getByRole("dialog", { name: "Settings for “Home”" });
  await settings.getByRole("tab", { name: "Search engines" }).click();
  await settings.getByRole("textbox", { name: "Description" }).fill("Fresh bread every morning");
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings).toHaveCount(0);
  const second = await publish(page, sessionId, destinationId);
  expect(second).toMatchObject({ status: "published", check: "live" });
  const sentSecond = netlify.uploads().slice(sentFirst.length);
  expect(sentSecond).toContain("index.html");
  expect(sentSecond).not.toContain("thank-you.html");
  expect(sentSecond.length).toBeLessThan(sentFirst.length);
  expect(second).toMatchObject({ status: "published", check: "live", uploaded: sentSecond.length });
  expect(second.unchanged).toBeGreaterThan(0);
  const secondDeploy = await netlify.live(siteId);
  expect(secondDeploy).not.toBe(firstDeploy);
  expect(netlify.file(siteId, "index.html")).toContain("Fresh bread every morning");

  // Each publish kept its version. Republishing the first: Netlify still has its deploy, so it
  // goes live again as it was, nothing built or sent.
  const [firstVersion, secondVersion] = await page.evaluate(async (id) => {
    const { versions } = (window as unknown as { webforge: Webforge }).webforge;
    const listed = await versions.list(id);
    return (listed.versions ?? [])
      .filter(({ reason }) => reason === "on-publish")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map(({ id: versionId }) => versionId);
  }, sessionId);
  if (firstVersion === undefined || secondVersion === undefined) {
    throw new Error("no version for each publish");
  }
  const republish = (versionId: string) => publish(page, sessionId, destinationId, versionId);
  const sentBefore = netlify.uploads().length;
  const restored = await republish(firstVersion);
  expect(restored).toMatchObject({ status: "published", restored: true });
  expect(restored).not.toHaveProperty("sizes");
  expect(await netlify.live(siteId)).toBe(firstDeploy);
  expect(netlify.uploads()).toHaveLength(sentBefore);
  expect(netlify.file(siteId, "index.html")).not.toContain("Fresh bread every morning");

  // Once Netlify no longer keeps a version's deploy, republishing it builds and sends it.
  netlify.dropDeploy(secondDeploy ?? "");
  const rebuilt = await republish(secondVersion);
  expect(rebuilt).toMatchObject({ status: "published" });
  expect(rebuilt).not.toHaveProperty("restored");
  // Nor are a saved version's sizes given, though it was built: Site Check is about the open site.
  expect(rebuilt).not.toHaveProperty("sizes");
  const rebuiltDeploy = await netlify.live(siteId);
  expect([firstDeploy, secondDeploy]).not.toContain(rebuiltDeploy);
  expect(netlify.file(siteId, "index.html")).toContain("Fresh bread every morning");
});

test("says whether visitors reach the Netlify site or Netlify's login (4.4b's warning, #723)", async ({
  page,
  netlify,
}) => {
  const siteId = await netlify.addSite("rosas-bakery");
  await publishable(page);
  const { sessionId, destinationId } = await addNetlify(page, netlify, siteId);
  const check = () =>
    page.evaluate(
      ({ session, destination, site }) =>
        (window as unknown as { webforge: Webforge }).webforge.netlify.checkAccess(
          session,
          { saved: destination },
          site,
        ),
      { session: sessionId, destination: destinationId, site: siteId },
    );

  expect(await check()).toEqual({ status: "checked", protected: false });
  netlify.protect(siteId);
  expect(await check()).toEqual({ status: "checked", protected: true });
});

test.describe(() => {
  // A site with an About us page.
  test.use({ siteFile: rosasWithAddress((site) => insertPage(site, newId("page"), "About us")) });

  test("keeps a renamed page's old address working on Netlify, as one undo step with the rename (#862)", async ({
    page,
    netlify,
  }) => {
    const siteId = await netlify.addSite("rosas-bakery");
    await publishable(page);
    const { sessionId, destinationId } = await addNetlify(page, netlify, siteId);
    expect(await publish(page, sessionId, destinationId)).toMatchObject({ status: "published" });
    expect(netlify.file(siteId, "about-us.html")).toContain("About us");

    // Renamed, its file name follows: the old address is kept, in the same undo step.
    await editor(page).right.getByRole("tab", { name: "Site" }).click();
    await page
      .getByRole("list", { name: "Pages" })
      .getByRole("button", { name: "Actions for “About us”" })
      .click();
    await page.getByRole("menuitem", { name: "Rename…" }).click();
    const rename = page.getByRole("dialog", { name: "Rename Page" });
    await rename.getByRole("textbox", { name: "Page name" }).fill("About");
    await rename.getByRole("checkbox", { name: "Keep the old address working" }).check();
    await rename.getByRole("button", { name: "Rename" }).click();
    await expect(rename).toHaveCount(0);

    expect(await publish(page, sessionId, destinationId)).toMatchObject({ status: "published" });
    expect(netlify.file(siteId, "about.html")).toContain("About");
    expect(netlify.file(siteId, "about-us.html")).toContain(
      '<meta http-equiv="refresh" content="0; url=about.html">',
    );
    expect(netlify.file(siteId, "about-us.html")).toContain(
      '<link rel="canonical" href="https://rosas-bakery.netlify.app/about.html">',
    );
    expect(netlify.file(siteId, "_redirects")).toContain("/about-us.html /about.html 301!");
  });
});

test.describe(() => {
  /** A section of the site's own; with "loose" its markup is one a browser would move about. */
  const CARD = storedOwn(
    "pricecard0000000",
    "Price card",
    `if (photo) return <Picture value={photo} className="h-40" />;
    if (title !== "loose") return <h2 className="p-4">{title}</h2>;
    const row = <table><tbody><tr><td>{title}</td></tr></tbody></table>;
    return <table><main>{row}</main></table>;`,
  );
  test.use({
    siteFile: rosasWithAddress((site, store) => {
      site.components[CARD.id] = CARD;
      addShopPicture(site, store);
      const link = { kind: "page", pageId: site.homePageId, anchor: "prices" };
      const props = { title: "Cakes from £10", advanced: { anchorId: "prices" } };
      site.pages[site.homePageId]?.doc.content.unshift(
        testNode(CARD.type, "price", props),
        testNode(CARD.type, "photo", { photo: { mediaId: SHOP } }),
        testNode("Section", "holder", {
          content: [testNode("Button", "to-prices", { label: "See our prices", link })],
        }),
      );
    }),
  });

  test("publishes a section made for the site, and nothing while a link goes to one a build leaves out (#2163)", async ({
    page,
    netlify,
  }) => {
    const siteId = await netlify.addSite("rosas-bakery");
    await publishable(page);
    const { sessionId, destinationId } = await addNetlify(page, netlify, siteId);
    await trustSources(page, [CARD.source]);
    expect(await publish(page, sessionId, destinationId)).toMatchObject({ status: "published" });
    expect(netlify.file(siteId, "index.html")).toMatch(
      /<h2 class="p-4">\s*Cakes from £10\s*<\/h2>/,
    );
    expect(netlify.file(siteId, "index.html")).toMatch(/<img[^>]*alt="Our shop front"/);

    // The editor hasn't heard that its code is trusted, so a notice is in each one's place.
    const { canvas, right } = editor(page);
    const notice = canvas.getByText("You haven’t chosen to keep the code in “Price card”");
    await clickOnCanvas(notice.first());
    await right.getByLabel("Title").fill("loose");
    const sent = netlify.uploads().length;
    const refused = await publish(page, sessionId, destinationId);
    expect(refused).toMatchObject({ status: "must-fix", count: 1 });
    // Only the worker reads the markup as a browser does.
    expect(Object.values(refused.drawings ?? {})).toContainEqual({ problem: "loose-in-table" });
    expect(netlify.uploads()).toHaveLength(sent);
    expect(netlify.file(siteId, "index.html")).toContain("Cakes from £10");
  });
});

test.describe(() => {
  /** A section of the site's own that can't be drawn with its values, on a page nobody has opened. */
  const FAULTY = storedOwn("pricecard0000000", "Price card", `throw new Error("no prices");`);
  test.use({
    siteFile: rosasWithAddress((site) => {
      site.components[FAULTY.id] = FAULTY;
      const about = newId("page");
      insertPage(site, about, "About us");
      site.pages[site.homePageId]?.doc.content.push(
        testNode("Heading", "welcome", { text: "Fresh bread" }),
      );
      site.pages[about]?.doc.content.push(testNode(FAULTY.type, "prices"));
    }),
  });

  test("names what a publish leaves out, before the upload and once it's live (#2937)", async ({
    page,
    netlify,
  }) => {
    const siteId = await netlify.addSite("rosas-bakery");
    await publishable(page);
    const { sessionId, destinationId } = await addNetlify(page, netlify, siteId);
    await trustSources(page, [FAULTY.source]);
    const publishButton = page.getByRole("banner").getByRole("button", { name: "Publish" });

    // Counted before anything is sent, though its page has never been opened.
    await publishButton.click();
    const dialog = page.getByRole("dialog", { name: "Publish", exact: true });
    await expect(dialog.getByText("1 item will be left out of your website.")).toBeVisible({
      // The first drawing starts the compiler and the hidden view, and a fault is tried twice.
      timeout: timeForRun(30_000),
    });
    expect(netlify.uploads()).toEqual([]);

    // Site Check lists it, with why, and shows it on its page.
    await dialog.getByRole("button", { name: "Show in Site Check" }).click();
    await expect(dialog).toHaveCount(0);
    const found = page.getByRole("button", { name: "Show Price card on “About us”" });
    // Scrolled to, whatever else is listed first.
    await expect(found).toBeInViewport();
    await expect(page.getByText("It shows nothing with what's in its fields")).toBeVisible();
    await found.click();
    await expect(
      editor(page).right.getByRole("heading", { name: "Price card", exact: true }),
    ).toBeVisible();

    // It doesn't stop the publish, which says what it was published without.
    await publishButton.click();
    await dialog.getByRole("button", { name: /^Publish/ }).click();
    const live = page.getByRole("dialog", { name: "Your Site Is Live" });
    const line =
      "On “About us”, “Price card” was left out: it shows nothing with what’s in its fields.";
    await expect(live.getByRole("listitem")).toHaveText([line], { timeout: timeForRun(30_000) });
    expect(netlify.uploads()).toContain("about-us.html");

    // So does a version saved earlier, republished once Netlify no longer keeps its deploy.
    const versionId = await page.evaluate(async (id) => {
      const { versions } = (window as unknown as { webforge: Webforge }).webforge;
      return (await versions.list(id)).versions?.find(({ reason }) => reason === "on-publish")?.id;
    }, sessionId);
    netlify.dropDeploy((await netlify.live(siteId)) ?? "");
    expect(await publish(page, sessionId, destinationId, versionId)).toMatchObject({
      status: "published",
      leftOut: {
        warningCount: 1,
        warnings: [{ code: "item-nothing-shown", detail: "Price card" }],
      },
    });
  });
});

test("a publish cancelled as Netlify finishes stops, or says it came too late (#3144)", async ({
  page,
  netlify,
}) => {
  const siteId = await netlify.addSite("rosas-bakery");
  await publishable(page);
  const { sessionId } = await addNetlify(page, netlify, siteId);
  const published = () =>
    page.evaluate(async (id) => {
      const { versions } = (window as unknown as { webforge: Webforge }).webforge;
      return (await versions.list(id)).versions?.filter(({ reason }) => reason === "on-publish");
    }, sessionId);
  const cancelAsItFinishes = async () => {
    await page.getByRole("banner").getByRole("button", { name: "Publish" }).click();
    const dialog = page.getByRole("dialog", { name: "Publish", exact: true });
    await dialog.getByRole("button", { name: /^Publish/ }).click();
    const notice = page.locator("[data-sonner-toast]").filter({ hasText: "Publishing…" });
    await expect(notice.getByText("Waiting for Netlify to finish")).toBeVisible({
      timeout: timeForRun(30_000),
    });
    await notice.getByRole("button", { name: "Cancel" }).click();
  };
  const live = page.getByRole("dialog", { name: "Your Site Is Live" });

  netlify.holdDeploy("stops");
  await cancelAsItFinishes();
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
  await expect(live).toHaveCount(0);
  expect(netlify.file(siteId, "index.html")).toBeUndefined();
  expect(await published()).toEqual([]);

  netlify.holdDeploy("too-late");
  await cancelAsItFinishes();
  await expect(live).toBeVisible();
  await expect(
    live.getByText(/^Cancel came too late, so your website has changed\./),
  ).toBeVisible();
  expect(netlify.file(siteId, "index.html")).toContain("Write to us");
  // It did happen, so it's in Version History as any other.
  expect(await published()).toHaveLength(1);
});

test.describe(() => {
  /** A section of the site's own with nothing wrong, whose code its owner hasn't been asked about. */
  const CARD = storedOwn("pricecard0000000", "Price card", `return <h2>Fresh rolls</h2>;`);
  test.use({
    siteFile: rosasWithAddress((site) => {
      site.components[CARD.id] = CARD;
      site.pages[site.homePageId]?.doc.content.push(testNode(CARD.type, "prices"));
    }),
  });

  test("says nothing is left out for code that's kept as the publish asks (#2937)", async ({
    page,
    netlify,
  }) => {
    const siteId = await netlify.addSite("rosas-bakery");
    await publishable(page);
    await addNetlify(page, netlify, siteId);

    // Whether it'll be left out isn't known until its owner answers, so nothing is said of it.
    await page.getByRole("banner").getByRole("button", { name: "Publish" }).click();
    const dialog = page.getByRole("dialog", { name: "Publish", exact: true });
    await dialog.getByRole("button", { name: /^Publish/ }).click();
    const asked = page.getByRole("alertdialog", {
      name: "This site contains code that will run for your visitors",
    });
    await expect(asked).toBeVisible();
    await expect(page.getByText(/will be left out of your website/)).toHaveCount(0);
    await answerQuestion(asked, "Keep the code", "The question about the site's code");

    const live = page.getByRole("dialog", { name: "Your Site Is Live" });
    await expect(live).toBeVisible({ timeout: timeForRun(30_000) });
    await expect(live.getByText("Left out of your website")).toHaveCount(0);
    expect(netlify.file(siteId, "index.html")).toMatch(/<h2>\s*Fresh rolls\s*<\/h2>/);
  });
});
