import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ProjectStore } from "@webforge/storage";
import { clickOnCanvas } from "./canvas-click.js";
import { editor } from "./editor.js";
import { chooseFromMenu } from "./menus.js";
import { answerQuestion, questionReady } from "./questions.js";
import { saveStatus } from "./save-status.js";
import { exportFromEditor, stubFileDialogs } from "./sites.js";
import { expect, test as fixture } from "./test.js";

// Site Settings (1.17, F-SET-1): opened from the File menu, checked on Save, saved as one undo
// step, and kept in the site file; elements bound to a value show it on the canvas and in the
// export.

let dir: string;
let sitePath: string;

/**
 * The fixture (test.ts), each test given Settings, a new, empty site, in the test's folder, which
 * the fixture removes once the app has closed; the app opens Settings when `opensSettings` says so,
 * else a new site of its own.
 */
const test = fixture.extend<{ readonly opensSettings: boolean }>({
  opensSettings: [false, { option: true }],
  launch: async ({ launch, opensSettings, folder }, use) => {
    dir = folder;
    sitePath = join(folder, "Settings.wforge");
    ProjectStore.create(sitePath, { name: "Settings" }).close();
    const args = [...(launch.args ?? []), ...(opensSettings ? [sitePath] : [])];
    await use({ ...launch, args });
  },
});

// Its window taken as it opens, the canvas not waited for: these wait for the site to be saved.
test.describe(() => {
  test.use({ opensSettings: true });

  test("edits Site Settings from the File menu, fixing what Save points at, as one undo step", async ({
    app,
  }) => {
    const page = await app.firstWindow();
    const status = saveStatus(page);
    await expect(status).toHaveText("Saved", { timeout: 30_000 });

    await chooseFromMenu(app, page, "Site", "Site Settings…");
    const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
    await dialog.getByLabel("Site name").fill("Rosa's Bakery");
    await dialog.getByRole("tab", { name: "Contact & hours" }).click();
    await dialog.getByLabel("Phone number").fill("call us");
    await dialog.getByRole("tab", { name: "General" }).click();
    await dialog.getByRole("button", { name: "Save" }).click();

    // Save points at the phone number, on its own section, in words a person can act on.
    await expect(dialog.getByText("Use a phone number such as +44 1234 567890.")).toBeVisible();
    await dialog.getByLabel("Phone number").fill("+44 1234 567890");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toHaveCount(0);

    await page.getByRole("tab", { name: "Undo History" }).click();
    await expect(editor(page).undoSteps.first()).toHaveText(
      "Changed Site Settings: General and Contact & hours",
    );
    await expect(status).toHaveText("Saved");

    // Closed before the file is read; the fixture's close after the test waits for this one.
    await app.close();
    const store = ProjectStore.open(sitePath, { readOnly: true });
    try {
      expect(store.readSite().settings).toMatchObject({
        general: { name: "Rosa's Bakery" },
        contact: { phone: "+44 1234 567890" },
      });
    } finally {
      store.close();
    }
  });

  test("Ctrl/Cmd+Z in Site Settings' text undoes the text, not the site's last step (#421 review)", async ({
    app,
  }) => {
    const page = await app.firstWindow();
    await expect(saveStatus(page)).toHaveText("Saved", {
      timeout: 30_000,
    });
    const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
    const name = dialog.getByLabel("Site name");
    // A step of the site's own to undo, if the keys went to the site.
    await chooseFromMenu(app, page, "Site", "Site Settings…");
    await name.fill("Rosa's");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toHaveCount(0);

    await chooseFromMenu(app, page, "Site", "Site Settings…");
    await name.click();
    await name.press("End");
    await name.pressSequentially(" Bakery", { delay: 20 });
    await expect(name).toHaveValue("Rosa's Bakery");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(name).not.toHaveValue("Rosa's Bakery");
    // Windows' second Undo is the text's own too (#3094).
    if (process.platform === "win32") {
      await name.fill("Rosa's");
      await name.press("End");
      await name.pressSequentially(" Bakery", { delay: 20 });
      await expect(name).toHaveValue("Rosa's Bakery");
      await page.keyboard.press("Alt+Backspace");
      await expect(name).not.toHaveValue("Rosa's Bakery");
    }
    // An email field too, whose caret browsers don't report (#425 review).
    await dialog.getByRole("tab", { name: "Contact & hours" }).click();
    const email = dialog.getByLabel("Email address (optional)", { exact: true });
    await email.click();
    await email.pressSequentially("hi@rosas.co", { delay: 20 });
    await page.keyboard.press("ControlOrMeta+z");
    await expect(email).not.toHaveValue("hi@rosas.co");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);

    // The site kept its step: its name is still the saved one.
    await chooseFromMenu(app, page, "Site", "Site Settings…");
    await expect(name).toHaveValue("Rosa's");
  });

  test("Undo's and Redo's keys do nothing behind Settings or its question, and work as it closes (#3262)", async ({
    app,
  }) => {
    const page = await app.firstWindow();
    await expect(saveStatus(page)).toHaveText("Saved", { timeout: 30_000 });
    await page.getByRole("tab", { name: "Undo History" }).click();
    const steps = editor(page).undoSteps;
    /** Where the history stands: 0 at the newest step, counting back to "Opened page". */
    const at = () =>
      steps.evaluateAll((all) =>
        all.findIndex((step) => step.getAttribute("aria-current") === "step"),
      );
    const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
    const name = dialog.getByLabel("Site name");
    const cancel = dialog.getByRole("button", { name: "Cancel" });
    // Two steps, one of them undone: one to undo and one to redo, if the keys went to the site.
    for (const each of ["Rosa's", "Rosa's Bakery"]) {
      await chooseFromMenu(app, page, "Site", "Site Settings…");
      await name.fill(each);
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(dialog).toHaveCount(0);
    }
    await expect(steps).toHaveCount(3);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(at).toBe(1);

    /** Presses every key of Undo and Redo; the history, read after, has not moved. */
    const pressAll = async () => {
      for (const keys of ["ControlOrMeta+z", "ControlOrMeta+Shift+z", "ControlOrMeta+y"]) {
        await page.keyboard.press(keys);
        expect(await at(), keys).toBe(1);
      }
    };
    await chooseFromMenu(app, page, "Site", "Site Settings…");
    await name.fill("Rosa");
    await cancel.focus();
    await pressAll();
    await page.keyboard.press("Escape");
    const question = page.getByRole("alertdialog");
    await questionReady(question, "The question to discard changes");
    await pressAll();
    await answerQuestion(question, "Keep Editing", "The question to discard changes");
    await expect(name).toHaveValue("Rosa");

    // The same key straight after Cancel, while Settings fades: the site's, so it wasn't just late.
    await cancel.click();
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(at).toBe(2);
  });
});

test("shows Site Settings values in bound elements, on the canvas and in the export", async ({
  app,
  page,
}) => {
  const { canvas, right: panel, left } = editor(page);
  // Undo History is the left column's second tab, after Add.
  await left.getByRole("tab", { name: "Undo History" }).click();

  // Select the heading by clicking past the end of its text (clicking the text edits it).
  const heading = canvas.locator(".site-heading");
  const box = await heading.boundingBox();
  if (box === null) throw new Error("Heading not visible");
  await clickOnCanvas(heading, { position: { x: box.width * 0.97, y: 2 } });
  await panel.getByLabel("Text shows").selectOption("contact.phone");

  // Until the phone number is added, the canvas says where to add it.
  await page.getByRole("tab", { name: "Undo History" }).click();
  await expect(editor(page).undoSteps.first()).toHaveText("Heading shows Phone number");
  await expect(heading).toHaveText("Add your phone number in Site Settings");

  await chooseFromMenu(app, page, "Site", "Site Settings…");
  const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
  await dialog.getByLabel("Site name").fill("Hightown Bakery");
  await dialog.getByRole("tab", { name: "Contact & hours" }).click();
  await dialog.getByLabel("Phone number").fill("+44 1234 567890");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);

  await expect(heading).toHaveText("+44 1234 567890");

  const folder = join(dir, "export");
  await stubFileDialogs(app, folder);
  await exportFromEditor(page);
  const index = readFileSync(join(folder, "index.html"), "utf8");
  // A new site's Header shows the site name (the canvas doesn't show the Header yet).
  expect(index).toMatch(/<header class="site-header[\s\S]*Hightown Bakery[\s\S]*<\/header>/);
  expect(index).toContain("+44 1234 567890");
  expect(index).not.toContain("Welcome to our business");
  expect(index).not.toContain("Site Settings");
});

test("lists Site Settings' opening hours and contact details, on the canvas and in the export (2.8)", async ({
  app,
  page,
}) => {
  const { canvas, left } = editor(page);
  await left.getByRole("button", { name: "Opening hours and contact", exact: true }).click();
  const section = canvas.locator(".site-contact");
  // Until Site Settings have them, the canvas says where to add them.
  await expect(section).toContainText("Add your phone number in Site Settings");

  await chooseFromMenu(app, page, "Site", "Site Settings…");
  const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
  await dialog.getByRole("tab", { name: "Contact & hours" }).click();
  await dialog.getByLabel("Phone number").fill("+44 1234 567890");
  await dialog.getByRole("button", { name: "Add opening hours" }).click();
  // Each day is a button-like label around a hidden checkbox, clicked as people do.
  for (const day of ["Sat", "Sun"]) {
    await dialog.locator("label", { hasText: new RegExp(`^${day}$`) }).click();
    await expect(dialog.getByRole("checkbox", { name: day })).toBeChecked();
  }
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);

  // The section follows Site Settings at once: the hours, and the phone number as a link.
  await expect(section.locator("dt")).toHaveText(["Saturday and Sunday"]);
  // In the site's language: this test's site is in English (en), so 12-hour times.
  await expect(section.locator("dd")).toHaveText([/^9:00\sAM–5:00\sPM$/]);
  await expect(section.getByRole("link", { name: "+44 1234 567890" })).toBeVisible();

  const folder = join(dir, "export");
  await stubFileDialogs(app, folder);
  await exportFromEditor(page);
  const index = readFileSync(join(folder, "index.html"), "utf8");
  expect(index).toContain('<dt class="font-medium">Saturday and Sunday</dt>');
  expect(index).toContain('href="tel:+441234567890"');
  // An empty email address leaves its line out, and no hint reaches the site.
  expect(index).not.toContain("Email:");
  expect(index).not.toContain("Site Settings");
});
