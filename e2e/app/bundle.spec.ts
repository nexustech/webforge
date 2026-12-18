import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { editor } from "./editor.js";
import type { WebforgeApp } from "./launch.js";
import { answerQuestion } from "./questions.js";
import { exportFromEditor, stubFileDialogs } from "./sites.js";
import { expect, test } from "./test.js";

// Download and bundle (C8, 3.9): Site Check stops the export for a stylesheet the site's code
// loads from another website, and its Fix keeps a copy with the site, the font it names too, once
// the person says yes. The network is stood in for (WEBFORGE_E2E_BUNDLE): no test reaches another
// website.

const KIT = "https://cdn.example.com/kit.css";

// Rosa's Bakery, whose code loads a stylesheet from another website (the fixture's `siteFile`).
test.use({
  siteFile: {
    name: "Rosa's Bakery",
    build: (site) => {
      site.code = { ...site.code, head: `<link rel="stylesheet" href="${KIT}">` };
    },
  },
});

/** The stylesheet and the font it names, as the website would answer, and what was asked for. */
async function standInForTheWebsite(app: WebforgeApp): Promise<void> {
  await app.evaluate(() => {
    const asked: string[] = [];
    const files: Record<string, [string, string]> = {
      "https://cdn.example.com/kit.css": [
        "@font-face { font-family: Kit; src: url(fonts/kit.woff2); }\n.kit { font-family: Kit; }",
        "text/css",
      ],
      "https://cdn.example.com/fonts/kit.woff2": ["wOF2", "font/woff2"],
    };
    Object.assign(globalThis, {
      bundleAsked: asked,
      // No DNS query either: every host is another website's.
      webforgeBundleResolve: async () => ["93.184.215.14"],
      webforgeBundleFetch: async (url: string) => {
        asked.push(url);
        const file = files[url];
        return file === undefined
          ? new Response("Not found", { status: 404 })
          : new Response(file[0], { headers: { "content-type": file[1] } });
      },
    });
  });
}

const rule = (page: Page) => editor(page).drawer.locator('[data-rule="externalResources"]');
const asked = (app: WebforgeApp) =>
  app.evaluate(() => (globalThis as unknown as { bundleAsked: string[] }).bundleAsked.slice());

test("keeps a copy of a file from another website with the site, once the person says yes", async ({
  app,
  page,
  folder,
}) => {
  // Stood in for once the canvas shows, before Site Check is opened.
  await standInForTheWebsite(app);
  await page.getByRole("button", { name: "Show or Hide Bottom Panel" }).click();
  await expect(rule(page)).toHaveAttribute("data-status", "fail");
  await expect(rule(page)).toContainText(KIT);

  // Nothing is downloaded until the person says yes, and the licence is theirs to check.
  await rule(page).getByRole("button", { name: "Fix" }).click();
  const question = page.getByRole("alertdialog", {
    name: "Keep a copy of this file with your site?",
  });
  await expect(question).toContainText("Make sure its licence lets you share it with your site.");
  expect(await asked(app)).toEqual([]);
  await answerQuestion(question, "Download and Bundle", "The question to keep a copy");

  await expect(rule(page)).toHaveAttribute("data-status", "pass");
  expect(await asked(app)).toEqual([KIT, "https://cdn.example.com/fonts/kit.woff2"]);

  // The export loads its own copies, the font beside its stylesheet. In the test's own folder
  // (test.ts), removed once the app has closed (#2342).
  const exported = join(folder, "exported");
  await stubFileDialogs(app, exported);
  // The stylesheet's link came with the site's file: the owner keeps it (#649).
  await exportFromEditor(page, 30_000, "Keep the code");
  const vendor = readdirSync(join(exported, "assets", "vendor")).sort();
  expect(vendor).toEqual([
    expect.stringMatching(/^kit-[0-9a-f]{8}\.css$/),
    expect.stringMatching(/^kit-[0-9a-f]{8}\.woff2$/),
  ]);
  const [css = "", font = ""] = vendor;
  expect(readFileSync(join(exported, "index.html"), "utf8")).toContain(
    `<link rel="stylesheet" href="assets/vendor/${css}">`,
  );
  expect(readFileSync(join(exported, "assets", "vendor", css), "utf8")).toContain(`url(${font})`);
});
