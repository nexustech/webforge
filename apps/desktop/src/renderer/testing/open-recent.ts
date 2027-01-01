import { userEvent, within } from "storybook/test";

/** A story's play: opens File › Open Recent, from the keyboard as the arrow key opens a submenu. */
export async function openRecent({ canvasElement }: { canvasElement: HTMLElement }) {
  await userEvent.click(within(canvasElement).getByRole("menuitem", { name: "File" }));
  // The menus are in a portal on the body; the arrow key opens a submenu.
  const page = within(canvasElement.ownerDocument.body);
  (await page.findByRole("menuitem", { name: "Open Recent" })).focus();
  await userEvent.keyboard("{ArrowRight}");
  await page.findByRole("menu", { name: "Open Recent" });
}
