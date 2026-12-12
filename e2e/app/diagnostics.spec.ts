import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chooseFromMenu } from "./menus.js";
import { stubFileDialogs } from "./sites.js";
import { expect, test as fixture } from "./test.js";

// Help › Diagnostics… (5.41, BD-2): the usage summary in words, saved as one file with the newest
// crash reports, to attach to a report. Nothing is sent.

let dir: string;

/**
 * The fixture (test.ts), each test's app given its user data in the test's folder, where the report
 * is saved too, which the fixture removes once the app has closed: the report must name neither.
 */
const test = fixture.extend({
  launch: async ({ launch, folder }, use) => {
    dir = folder;
    await use({ ...launch, userDataDir: join(folder, "user-data") });
  },
});

test("shows the usage summary in words and saves it as one file, nothing of the site in it (BD-2)", async ({
  app: launched,
  page,
}) => {
  const saved = join(dir, "diagnostics.json");
  await stubFileDialogs(launched, saved);

  await chooseFromMenu(launched, page, "Help", "Diagnostics…");
  const window = page.getByRole("dialog", { name: "Diagnostics" });
  // The summary has loaded once the window shows the install number.
  await expect(window.getByText("Install number")).toBeVisible();
  await expect(window.getByText(/^Starting .*: /)).toBeVisible();

  await window.getByRole("button", { name: "Save Report…" }).click();
  await expect(window.getByText(/Report saved/)).toBeVisible();
  const text = readFileSync(saved, "utf8");
  const report = JSON.parse(text) as Record<string, unknown>;
  expect(Object.keys(report)).toEqual(["summary", "crashReports"]);
  // Nothing of where it's kept, nor of the site open.
  expect(text).not.toContain(dir);
  expect(text).not.toContain("Bakery");
});
