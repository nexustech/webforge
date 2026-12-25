import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isAway, requested } from "./net-log.js";
import { expect, test as fixture } from "./test.js";

// What the app asks the network for from its launch to its end, with a site open and nothing done:
// nothing beyond this computer (#2888). Electron downloads a spelling dictionary from Google within
// milliseconds of making a session: on Linux always, on Windows for a language the system's checker
// lacks. So the app starts in German, which GitHub's Windows runners have no checker for.

/** What the test has main ask for, to show that a request is seen: a port nothing listens on. */
const CONTROL = "http://127.0.0.1:9/control";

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
  await app.evaluate(({ net }, url) => net.fetch(url).catch(() => undefined), CONTROL);
  await app.close();
  const asked = requested(readFileSync(join(folder, "network.json"), "utf8"));
  expect(asked).toContain(CONTROL);
  // Set once the preferences are read, as it was, the address comes too late on Linux, and this
  // fails. On Windows it was in time unless the disk was slow, so this would most likely pass:
  // `app.test.ts` is what holds that it's set as each session is made.
  expect(asked.filter(isAway)).toEqual([]);
});

test("a net log cut off anywhere after its first event is read up to there", () => {
  const constants = { logEventTypes: { URL_REQUEST_START_JOB: 2 }, logSourceType: {} };
  const event = (url: string) =>
    JSON.stringify({ params: { url }, phase: 1, source: { id: 1, type: 1 }, type: 2 });
  const start = `{"constants":${JSON.stringify(constants)},\n"events": [\n${event("a:1")},\n`;
  const log = `${start}${event("a:2")}],\n"polledData": [{}]\n}\n`;
  expect(requested(log)).toEqual(["a:1", "a:2"]);
  for (let end = start.length; end < log.length - 2; end += 1) {
    expect(requested(log.slice(0, end)), `cut at ${end}`).toEqual(["a:1"]);
  }
});
