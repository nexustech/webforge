import { EMPTY_DROP_ZONE } from "@webforge/engine/puck-dom";
import { siteComponents } from "../export/sites/site.js";
import { showDevice } from "./canvas-click.js";
import { asAdded, drawnSite, END, pageOf } from "./canvas-drawings.js";
import { styled } from "./canvas-parts.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { expect, test } from "./test.js";

// TEMPORARY: what #3052's rule moves. Taken out before the PR.
let components: Awaited<ReturnType<typeof siteComponents>>;
test.beforeAll(async () => {
  components = await siteComponents();
});
test.use({
  siteFile: drawnSite(
    () => components,
    () => pageOf(components, asAdded(components)),
    "empty",
  ),
});
test("empty places with the rule off and on", async ({ app, page }) => {
  await sizeWindow(app, page, { width: 1366, height: 768 });
  const { canvas } = editor(page);
  await expect(canvas.getByText(END)).toBeAttached({ timeout: 60_000 });
  const boxes = () =>
    canvas.locator(EMPTY_DROP_ZONE).evaluateAll((all) =>
      all.map((zone) => {
        const box = zone.getBoundingClientRect();
        return `${zone.getAttribute("data-puck-dropzone")} ${[box.x, box.y, box.width, box.height].map(Math.round).join(",")}`;
      }),
    );
  for (const device of ["Desktop", "Mobile"] as const) {
    await showDevice(page, device);
    let on: string[] = [];
    await expect
      .poll(
        async () => {
          const before = on;
          on = await boxes();
          return on.join() === before.join();
        },
        { intervals: [1000] },
      )
      .toBe(true);
    const off = await styled(
      canvas.locator("head"),
      `[data-puck-component]:has(> * > ${EMPTY_DROP_ZONE}) { justify-self: auto !important; }`,
    );
    const without = await boxes();
    await off.evaluate((style) => style.remove());
    console.log(`PLACES ${device} ${on.length}`);
    on.forEach((box, at) => {
      console.log(`PLACE ${box === without[at] ? "same" : "MOVED"} ${box} | ${without[at]}`);
    });
  }
});
