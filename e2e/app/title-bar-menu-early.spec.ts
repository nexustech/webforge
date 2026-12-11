import { openTitleBarMenu } from "./menus.js";
import { expect, test } from "./test.js";

// The title bar's menus reached before the title bar is drawn (#2060): a spec that opens a menu
// straight after launch, in a window too narrow for the menus' titles. macOS has its menus in the
// system's menu bar (LF-13).

test.skip(process.platform === "darwin", "The menus are in the system's menu bar on macOS");

test("opens a menu straight after launch, in a window whose menus fold into Menu (#2060)", async ({
  app,
}) => {
  // The app's window itself, not the fixture's `page`, which waits for the canvas.
  const page = await app.firstWindow();
  // Under 1280 px, before the editor is drawn: nothing waits for the canvas or the title bar.
  await app.evaluate(({ BrowserWindow }) => {
    const main = BrowserWindow.getAllWindows()[0];
    main?.unmaximize();
    main?.setContentSize(960, 600);
  });
  await openTitleBarMenu(page, "Help");
  await expect(page.getByRole("menu", { name: "Help" })).toBeVisible();
});
