import { readFileSync } from "node:fs";
import { join } from "node:path";
import { copyWforgeFixture } from "@webforge/test-utils";
import { LOOK_WAIT } from "./budget.js";
import { editor } from "./editor.js";
import { stubFileDialogs } from "./sites.js";
import { expect, test as fixture } from "./test.js";

// A site from an older Webforge (#1525, UC-2): its first change keeps the file as it was, which the
// toast and File › Save the Copy from Before the Update… save as a site file of its own, byte for
// byte, for the older version to open.

/** The site the app opens: a copy of the format 2 fixture. */
let sitePath: string;
/** The copy's bytes before the app opened it. */
let original: Buffer;

/**
 * The fixture (test.ts), the app opening a copy of the format 2 fixture: a site saved in an older
 * site format, which this version brings up to date with the first change it saves. Made in the
 * test's folder before the launch, which the fixture removes once the app has closed.
 */
const test = fixture.extend({
  launch: async ({ launch, folder }, use) => {
    sitePath = copyWforgeFixture(2, folder);
    original = readFileSync(sitePath);
    await use({ ...launch, args: [...(launch.args ?? []), sitePath] });
  },
});

test("keeps a site from an older Webforge as it was at its first change, and saves it out (#1525)", async ({
  app,
  page,
  folder,
}) => {
  // Opened, not changed: nothing kept, nothing offered.
  const toasts = page.locator("[data-sonner-toast]");
  await expect(toasts.filter({ hasText: "kept a copy" })).toHaveCount(0, {
    timeout: LOOK_WAIT,
  });

  // A change: a section added, which autosave saves.
  await editor(page).left.getByRole("button", { name: "Hero", exact: true }).click();
  const kept = toasts.filter({ hasText: /kept a copy of this site as it was/ });
  await expect(kept).toBeVisible();

  // Saved out, byte for byte: the site as the older version wrote it.
  const saved = join(folder, "For the older version.wforge");
  await stubFileDialogs(app, saved);
  await kept.getByRole("button", { name: "Save…" }).click();
  await expect(toasts.filter({ hasText: "Saved “For the older version.wforge”" })).toBeVisible();
  expect(readFileSync(saved).equals(original)).toBe(true);
  // The site itself was brought up to date with the change.
  expect(readFileSync(sitePath).equals(original)).toBe(false);
});
