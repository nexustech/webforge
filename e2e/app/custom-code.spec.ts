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
