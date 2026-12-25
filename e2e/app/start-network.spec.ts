import { readFileSync } from "node:fs";
import { join } from "node:path";
import { requestsAway } from "./net-log.js";
import { expect, test as fixture } from "./test.js";

// What the app asks the network for from its launch to its end, with a site open and nothing done:
// nothing beyond this computer (#2888). Electron downloads a spelling dictionary from Google within
// milliseconds of making a session: on Linux always, on Windows for a language the system's checker
// lacks. So the app starts in German, which GitHub's Windows runners have no checker for.

const test = fixture.extend({
  launch: async ({ launch, folder }, use) => {
    const log = `--log-net-log=${join(folder, "network.json")}`;
    await use({ ...launch, args: [...(launch.args ?? []), "--lang=de", log] });
  },
});

test("a launch asks for no spelling dictionary, nor anything else beyond this computer (#2888)", async ({
  app,
  page,
  folder,
}) => {
  await expect(page.getByRole("banner")).toBeVisible();
  await app.close();
  // Set once the preferences are read, as it was, the address comes too late on Linux, and this
  // fails. On Windows it was in time unless the disk was slow, so this would most likely pass:
  // `app.test.ts` is what holds that it's set as each session is made.
  expect(requestsAway(readFileSync(join(folder, "network.json"), "utf8"))).toEqual([]);
});
