import { join } from "node:path";
import type { Page } from "@playwright/test";
import { crashReportLines } from "../app-output.js";
import { askAiBridge } from "./ai-bridge.js";
import { timeForRun } from "./budget.js";
import { hiddenWindows, watchHiddenWindows } from "./hidden-windows.js";
import type { WebforgeApp } from "./launch.js";
import { checkOwn, codeView, drawOwn, ownComponent, trustSources } from "./own-components.js";
import { expect, test as fixture } from "./test.js";

// The type check of a site's own component (#2167, ADR 0028 point 8), as it's built: TypeScript in a
// process of its own, there only while the code view is. No window opens that view yet (#2168), so
// each test makes its calls. What each mistake is told as is `check-types.test.ts`'s.

const CARD = ownComponent("return <h2 id={useId()}>{title}<RichText value={blurb} /></h2>;");

/** One with a name nothing has, which no draw of it comes to. */
const UNKNOWN = ownComponent("return <p>{title}{false && nope}</p>;");

/**
 * Types that fill 256 MB long before TypeScript is done with them. Each is just small enough that
 * TypeScript doesn't give up on it, which it does on a larger one, and there are enough of them
 * that the memory runs out wherever it's that much.
 */
const HUNG = `${CARD}
type E<N extends 0[], U> =
  N extends [0, ...infer R extends 0[]] ? E<R, U> | E<R, [U]> | E<R, { a: U }> : U;
${[1, 2, 3, 4, 5, 6].map((n) => `const a${n}: E<[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], ${n}> = 0;`).join("\n")}
`;

/** How long a process may take to start, or to be gone. */
const SOON = { timeout: timeForRun(30_000) };

const test = fixture.extend({
  launch: async ({ launch, folder }, use) => {
    await use({ ...launch, userDataDir: join(folder, "user-data") });
  },
});

/** The type check's processes there are now. */
const processes = (app: WebforgeApp) =>
  app.evaluate(
    ({ app: main }) =>
      main.getAppMetrics().filter(({ name }) => name === "Webforge component type check").length,
  );

const noneOf = (app: WebforgeApp) => expect.poll(() => processes(app), SOON).toBe(0);
const oneOf = (app: WebforgeApp) => expect.poll(() => processes(app), SOON).toBe(1);

/** The line of `source` that has `text`. */
const lineOf = (source: string, text: string) =>
  source.split("\n").findIndex((line) => line.includes(text)) + 1;

const NOPE = { code: "type-unknown", name: "nope", line: lineOf(UNKNOWN, "nope") };

/** Checks `source` with its types, and how long that took, in milliseconds. */
async function timed(page: Page, source: string) {
  const began = performance.now();
  const answer = await checkOwn(page, source, "with-check");
  return { answer, ms: Math.round(performance.now() - began) };
}

test("checks types beside the rest, in a process that's there only while the code view is", async ({
  app,
  page,
  folder,
}, info) => {
  // As an import does: none of what has no code view starts one.
  expect(await checkOwn(page, UNKNOWN)).toMatchObject({ status: "passed", warnings: [] });
  const made = await askAiBridge(app, {
    kind: "command",
    name: "createComponent",
    input: { source: UNKNOWN, examples: [] },
    app: "Claude",
  });
  expect(made).toMatchObject({ status: "done" });
  expect(await processes(app)).toBe(0);

  await codeView(page, "opened");
  await oneOf(app);
  const first = await timed(page, UNKNOWN);
  expect(first.answer).toMatchObject({ status: "passed", warnings: [NOPE] });
  const later = await timed(page, `${UNKNOWN}\n`);
  expect(later.answer).toMatchObject({ status: "passed", warnings: [NOPE] });
  info.annotations.push({
    type: "Checks with types",
    description: `${first.ms} ms the first, ${later.ms} ms the next`,
  });
  // A mistake with its types, and one without.
  expect(await checkOwn(page, `${UNKNOWN}\nfetch("/a");`, "with-check")).toMatchObject({
    status: "refused",
    problems: [{ code: "network" }, NOPE],
  });

  await codeView(page, "closed");
  await noneOf(app);
  expect(crashReportLines(join(folder, "user-data"))).toEqual([]);
});

test("goes with its site, code view open or not", async ({ app, page }) => {
  await codeView(page, "opened");
  await oneOf(app);
  await page.reload();
  await noneOf(app);
});

test("asked for alone, runs none of the code", async ({ app, page }) => {
  const opened = await watchHiddenWindows(app, "webforge-component:");
  await codeView(page, "opened");
  const only = (source: string) => checkOwn(page, source, "only");
  expect(await only(CARD)).toEqual({ status: "read", problems: [] });
  expect(await only(UNKNOWN)).toEqual({ status: "read", problems: [NOPE] });
  expect(await only(ownComponent("return title;", "while (true);"))).toMatchObject({
    status: "read",
  });
  expect(await opened()).toEqual([]);
  expect(await hiddenWindows(app, "webforge-component:")).toEqual([]);
});

test("ends one that never finishes, while the site's own components are still drawn", async ({
  app,
  page,
  folder,
}) => {
  await trustSources(page, [CARD]);
  await codeView(page, "opened");
  await oneOf(app);
  let ended = false;
  const hung = checkOwn(page, HUNG, "with-check").finally(() => {
    ended = true;
  });
  // Each a new drawing, not one that's kept.
  for (const title of ["One", "Two", "Three"]) {
    expect(await drawOwn(page, CARD, { title })).toMatchObject({ status: "drawn" });
  }
  expect(ended).toBe(false);

  // Its types are its own business: the rest of the check has passed.
  expect(await hung).toMatchObject({ status: "passed", types: "unchecked" });
  // At once, as it isn't tried again until it changes.
  expect(await checkOwn(page, HUNG, "only")).toMatchObject({ types: "unchecked" });
  expect(await checkOwn(page, UNKNOWN, "only")).toEqual({ status: "read", problems: [NOPE] });
  expect(crashReportLines(join(folder, "user-data"))).toEqual([]);
});
