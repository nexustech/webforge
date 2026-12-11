import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { createSite } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { needsKeychain, removeWhenFree, type WebforgeApp } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { type MockNetlify, withMockNetlify } from "./netlify-mock.js";
import { expect, test as fixture } from "./test.js";

// A Netlify destination added in the Publish dialog (4.4b, #723), against the mock of Netlify's
// API on this computer (`netlify-mock.ts`, 4.2 part 3): signed in with a pasted token, its site
// chosen or made, Netlify Forms offered once it's there, and published through 4.5's flow. The mock
// serves its sites at http:// addresses, which the app doesn't keep (only https://), so here they
// are listed by name alone.

let sitePath: string;

/** A site with a contact form that has nowhere to send yet, saved at a new path in `dir`. */
function siteWithContactForm(dir: string): string {
  const path = join(dir, "Rosa's Bakery.wforge");
  const created = ProjectStore.create(path, { name: "Rosa's Bakery" });
  const site = createSite({
    name: "Rosa's Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Not found",
  });
  site.settings.address.url = "https://rosas-bakery.netlify.app";
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  home.doc.content.push({ type: "ContactForm", props: { id: "write", title: "Write to us" } });
  created.saveSite(site);
  created.close();
  return path;
}

/**
 * The fixture (test.ts), each test given the mock of Netlify's API, which the app is pointed at,
 * and a folder of its own holding the site with a contact form, which the app opens; removed and
 * stopped after the app has closed. Its sign-in is kept in the OS keychain, so a system without one
 * skips the test before anything starts.
 */
const test = fixture.extend<{ readonly netlify: MockNetlify }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's needs from its first parameter, and this one needs none.
  netlify: ({}, use) => withMockNetlify(use),
  launch: async ({ launch, netlify }, use) => {
    const dir = mkdtempSync(join(tmpdir(), "webforge-netlify-ui-"));
    try {
      sitePath = siteWithContactForm(dir);
      await use({
        ...launch,
        args: [...(launch.args ?? []), sitePath],
        env: { ...launch.env, WEBFORGE_E2E_NETLIFY_API: netlify.apiBase },
      });
    } finally {
      void removeWhenFree(dir);
    }
  },
});

// Its sign-in is kept in the OS keychain, so a system without one skips the file before
// anything starts.
needsKeychain("the sign-in is kept in the OS keychain, Windows' and macOS's (ADR 0006 §5)");

/** Waits for the app's window, open on the site, to let the person publish. */
async function publishable(page: Page): Promise<void> {
  await expect(
    page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }),
  ).toBeEnabled();
}

/** Site Settings' Forms section, open on `page`. */
async function formSettings(app: WebforgeApp, page: Page) {
  await chooseFromMenu(app, page, "Site", "Site Settings…");
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("tab", { name: "Forms" }).click();
  return settings;
}

/** The Publish dialog's *Netlify* card, the site's first destination, signed in with the mock's token. */
async function addNetlify(page: Page, mock: MockNetlify) {
  await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
  const publish = page.getByRole("dialog", { name: "Publish" });
  // The card, as a person clicks it: its radio is visually hidden (#1750).
  await publish.getByText("Netlify", { exact: true }).click();
  await expect(publish.getByRole("radio", { name: "Netlify", exact: true })).toBeChecked();
  await publish.getByRole("button", { name: "Next", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Add a Netlify Destination" });
  // Netlify's own sign-in waits for the app's client ID: only the token until then.
  await expect(form.getByRole("button", { name: "Sign In with Netlify" })).toHaveCount(0);
  await form.getByLabel("Personal access token").fill(mock.token);
  await form.getByRole("button", { name: "Connect" }).click();
  await expect(form.getByText("Signed in to Netlify.")).toBeVisible();
  return { publish, form };
}

test("adds a Netlify destination by token, offers Netlify Forms, and publishes to it (4.4b)", async ({
  app,
  page,
  netlify,
}) => {
  const siteId = await netlify.addSite("rosas-bakery");
  const staging = await netlify.addSite("rosas-staging");
  netlify.protect(staging);
  await publishable(page);

  // No Netlify destination yet: no Netlify Forms.
  let settings = await formSettings(app, page);
  await expect(
    settings.getByLabel("Form service").locator("option", { hasText: "Netlify Forms" }),
  ).toHaveCount(0);
  await settings.getByRole("button", { name: "Cancel" }).click();
  await expect(settings).toHaveCount(0);

  const { publish, form } = await addNetlify(page, netlify);
  const site = form.getByLabel("Netlify site");
  // A site whose visitors must sign in to Netlify is warned about; the other isn't.
  await site.selectOption({ label: "rosas-staging" });
  await expect(form.getByText("Visitors have to sign in to see this site")).toBeVisible();
  await site.selectOption({ label: "rosas-bakery" });
  await expect(form.getByText("Visitors have to sign in to see this site")).toHaveCount(0);
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form).toBeHidden();

  // Listed, named after its site, and tested with the sign-in main keeps.
  const row = publish.getByRole("listitem").filter({ hasText: "rosas-bakery" });
  await expect(row.getByText("Netlify", { exact: true })).toBeVisible();
  await publish.getByRole("button", { name: "Test the connection to “rosas-bakery”" }).click();
  await expect(row.getByText(/Connected/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(publish).toHaveCount(0);

  // Netlify Forms is offered now, and chosen for the contact form.
  settings = await formSettings(app, page);
  await settings.getByLabel("Form service").selectOption({ label: "Netlify Forms" });
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings).toHaveCount(0);

  // Published through 4.5's flow: Netlify finds the form by its name.
  await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
  await publish.getByRole("button", { name: "Publish to “rosas-bakery”" }).click();
  const live = page.getByRole("dialog", { name: "Your site is live" });
  await expect(live).toBeVisible({ timeout: 60_000 });
  await expect(live.getByText(/^Sent: \d+ · Unchanged: 0 · Removed: 0$/)).toBeVisible();
  expect(netlify.uploads()).toContain("index.html");
  expect(netlify.file(siteId, "index.html")).toContain('data-netlify="true"');
  expect((await netlify.forms(siteId)).map(({ name }) => name)).toEqual(["Contact form"]);
  await expect(live.getByText(/Make public/)).toHaveCount(0);
  await live.getByRole("button", { name: "Done" }).click();

  // Made private on Netlify since: published again, Your site is live says visitors can't see it.
  netlify.protect(siteId);
  await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
  await publish.getByRole("button", { name: "Publish to “rosas-bakery”" }).click();
  await expect(live.getByRole("alert")).toContainText("Visitors have to sign in to see this site", {
    timeout: 60_000,
  });
  await live.getByRole("button", { name: "Done" }).click();
  // Closed before the file is read; the fixture's close after the test waits for this one.
  await app.close();

  // The token never reaches the site's file; the destination names its site.
  expect(readFileSync(sitePath).includes(netlify.token)).toBe(false);
  const store = ProjectStore.open(sitePath, { readOnly: true });
  try {
    expect(store.readMeta("publishDestinations")).toEqual([
      expect.objectContaining({ name: "rosas-bakery", kind: "netlify", siteId }),
    ]);
  } finally {
    store.close();
  }
});

test("makes a new Netlify site for the destination, named as asked (4.4b)", async ({
  app,
  page,
  netlify,
}) => {
  await publishable(page);

  const { publish, form } = await addNetlify(page, netlify);
  await form.getByLabel("Netlify site").selectOption({ label: "A new site" });
  await form.getByLabel("New site's name").fill("rosas-new");
  await form.getByLabel("Name (optional)", { exact: true }).fill("Rosa's shop");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form).toBeHidden();

  // Made on Netlify, as named, and the destination's site.
  await expect(publish.getByRole("button", { name: "Publish to “Rosa's shop”" })).toBeEnabled();
  const made = netlify.siteNamed("rosas-new");
  expect(made).toBeDefined();
  // Closed before the file is read; the fixture's close after the test waits for this one.
  await app.close();
  const store = ProjectStore.open(sitePath, { readOnly: true });
  try {
    expect(store.readMeta("publishDestinations")).toEqual([
      expect.objectContaining({ name: "Rosa's shop", kind: "netlify", siteId: made }),
    ]);
  } finally {
    store.close();
  }
});
