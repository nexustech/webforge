import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, test } from "@playwright/test";
import { type KnownFault, shown } from "./dialog-fit/cases.js";
import { ROUNDS } from "./dialog-fit/rounds.js";
import { faultReport, firstLines, start } from "./dialog-fit/run.js";
import { closeAll, removeFolders } from "./dialog-fit/state.js";
import {
  type Fit,
  type FitFault,
  type FitRule,
  fitFaults,
  fitOf,
  movedFaults,
  titleBarFaults,
  titleBarLayout,
} from "./fits.js";
import { chooseFromMenu } from "./menus.js";

// dialog-fit's own checks (#1433): every rule it holds fails when broken on purpose, a known fault
// holds only where it's filed, an unchecked case says why, and every round has its spec file
// (#2739). Split out of dialog-fit.spec.ts (#1984).
// Its test and expect are Playwright's own, not app/test.ts's: like the rounds, it launches the
// app through dialog-fit's start(), whose seeded site, user data and window size a fixture can't
// give (dialog-fit/run.ts).

test.afterAll(removeFolders);

/** A round's spec file: `dialog-fit-<slug>.spec.ts`, beside this one and the Link dialog's. */
const ROUND_FILE = /^dialog-fit-(?!checks\.|link\.)(.+)\.spec\.ts$/;

test("every round in ROUNDS has one spec file, and every round file runs its own round, once (#2739)", () => {
  const files = readdirSync(import.meta.dirname).flatMap((file) => {
    const slug = ROUND_FILE.exec(file)?.[1];
    return slug === undefined ? [] : [{ file, slug }];
  });
  const slugs = ROUNDS.map((round) => round.slug);
  const wrong: string[] = [];
  for (const round of ROUNDS) {
    if (!files.some((each) => each.slug === round.slug)) {
      wrong.push(`${round.name} has no file: add dialog-fit-${round.slug}.spec.ts`);
    }
  }
  for (const { file, slug } of files) {
    const text = readFileSync(join(import.meta.dirname, file), "utf8");
    const calls = [...text.matchAll(/fitRound\("([^"]*)"\)/g)].map((call) => call[1]);
    if (!slugs.includes(slug)) wrong.push(`${file} has no round in ROUNDS with the slug "${slug}"`);
    if (!text.includes("\ntest(round.title, round.check);\n")) {
      wrong.push(`${file} doesn't run its round: it needs test(round.title, round.check)`);
    }
    if (calls.length !== 1 || calls[0] !== slug) {
      wrong.push(
        `${file} calls ${calls.length === 0 ? "no fitRound()" : calls.map((call) => `fitRound("${call}")`).join(", ")}, not only fitRound("${slug}")`,
      );
    }
  }
  expect(new Set(slugs).size, "each round's slug is its own").toBe(slugs.length);
  expect(wrong).toEqual([]);
});

test("a known fault holds only after its change, and says when it's fixed (#1433)", () => {
  const round = ROUNDS[0];
  if (round === undefined) throw new Error("no rounds");
  // Theme Studio's known faults as they were until #1535 was fixed: rule 3 and rule 4 after the
  // Colours tab, in this round.
  const studio: readonly KnownFault[] = [
    { case: "Theme Studio", rule: 3, issue: 1535, change: "the Colours tab" },
    { case: "Theme Studio", rule: 4, issue: 1535, change: "the Colours tab" },
  ];
  const scrolls = (rule: 3 | 4, change: string): FitFault => ({
    rule,
    says: `${change}: it scrolls as well as its contents`,
    change,
  });
  const colours = [scrolls(3, "the Colours tab"), scrolls(4, "the Colours tab")];
  // Still there, after its change: nothing to report.
  const still = faultReport("Theme Studio", round, colours, studio);
  expect(still.unexpected, still.message).toEqual([]);
  expect(still.fixed).toEqual([]);
  // The same rule broken after another change in the same dialog: a new fault.
  const other = faultReport(
    "Theme Studio",
    round,
    [...colours, scrolls(3, "the Fonts tab")],
    studio,
  );
  expect(other.unexpected, other.message).toEqual([3]);
  // Gone: fixed, and the message says to remove the entry.
  const fixed = faultReport("Theme Studio", round, [scrolls(4, "the Colours tab")], studio);
  expect(fixed.unexpected).toEqual([]);
  expect(fixed.fixed.map((entry) => entry.issue)).toEqual([1535]);
  expect(fixed.message).toBe(
    "Theme Studio, 960 × 600, Dark: rule 4: the Colours tab: it scrolls as well as its contents (known); rule 3 after the Colours tab passes: fixed, so remove its KNOWN_FAULTS entry (#1535)",
  );
  // An entry for any change holds whichever change shows it, as the View menu's did (#1536).
  const over: FitFault = {
    rule: 2,
    says: "a submenu: it opens over the title bar",
    change: "a submenu",
  };
  const anyChange: KnownFault = { case: "the View menu", rule: 2, issue: 1536 };
  expect(faultReport("the View menu", round, [over], [anyChange]).unexpected).toEqual([]);
});

test("rule 2 fails when no title bar is measured (#1433)", () => {
  const fit: Fit = {
    top: 100,
    left: 100,
    right: 860,
    bottom: 500,
    titleBar: 40,
    bar: 40,
    window: { width: 960, height: 600 },
    sideways: [],
    ownScroll: 0,
    innerScrolls: [],
  };
  expect(fitFaults(fit, [2, 3, 4])).toEqual([]);
  expect(fitFaults({ ...fit, titleBar: 0, bar: 0 }, [2, 3, 4])).toEqual([
    { rule: 2, says: 'no title bar measured: no [data-slot="title-bar"] drawn' },
  ]);
  expect(fitFaults({ ...fit, titleBar: 0, bar: 0 }, [3, 4])).toEqual([]);
});

test("an unchecked case says what it was waiting for (#1433)", () => {
  expect(
    firstLines(
      new Error(
        "locator.click: Timeout 10000ms exceeded.\nCall log:\n  - waiting for getByRole(“button”, { name: “Add Page” })",
      ),
    ),
  ).toBe(
    "Error: locator.click: Timeout 10000ms exceeded. (waiting for getByRole(“button”, { name: “Add Page” }))",
  );
  expect(firstLines(new Error("no address or key shown"))).toBe("Error: no address or key shown");
});

/** Breaks `dialog` in the page by running `breaking` on it, as a fault would. */
const breakIt = (dialog: Locator, breaking: (element: HTMLElement) => void) =>
  dialog.evaluate(breaking);

test("each rule fails when broken on purpose, naming the dialog, the window and what it measured (#1433)", async () => {
  const round = ROUNDS[0];
  if (round === undefined) throw new Error("no rounds");
  const context = await start(round);
  const { app, page } = context;
  const open = async () => {
    await closeAll(page);
    await chooseFromMenu(app, page, "Help", "Keyboard Shortcuts");
    return shown(page.getByRole("dialog", { name: "Keyboard Shortcuts" }));
  };
  /** The report for Keyboard Shortcuts' `faults`, which must break `rule` alone. */
  const expectCaught = (faults: readonly FitFault[], rule: FitRule, measured: RegExp) => {
    const { unexpected, fixed, message } = faultReport("Keyboard Shortcuts", round, faults);
    expect(unexpected, message).toEqual([rule]);
    expect(fixed).toEqual([]);
    expect(message).toContain("Keyboard Shortcuts, 960 × 600, Dark:");
    expect(message).toMatch(measured);
  };
  try {
    // 2: pushed up under the title bar.
    let dialog = await open();
    await breakIt(dialog, (element) => {
      element.style.marginTop = "-2000px";
    });
    expectCaught(
      fitFaults(await fitOf(dialog), [2, 3, 4]),
      2,
      /rule 2: box .* the title bar ending at \d/,
    );

    // 3: something in it wider than it, where it scrolls sideways.
    dialog = await open();
    await breakIt(dialog, (element) => {
      const wide = document.createElement("div");
      wide.style.cssText = "overflow-x: auto; width: 100px";
      wide.ariaLabel = "Too wide";
      wide.append(
        Object.assign(document.createElement("div"), { style: "width: 3000px; height: 1px" }),
      );
      element.append(wide);
    });
    expectCaught(
      fitFaults(await fitOf(dialog), [2, 3, 4]),
      3,
      /rule 3: scrolls sideways: Too wide \(\d+ in 100\)/,
    );

    // 4: scrolling itself while a list inside it scrolls.
    dialog = await open();
    await breakIt(dialog, (element) => {
      element.style.overflowY = "auto";
      const inner = document.createElement("div");
      inner.style.cssText = "overflow-y: auto; height: 40px";
      inner.ariaLabel = "Inner list";
      inner.append(Object.assign(document.createElement("div"), { style: "height: 400px" }));
      element.append(
        inner,
        Object.assign(document.createElement("div"), { style: "height: 3000px" }),
      );
    });
    expectCaught(
      fitFaults(await fitOf(dialog), [2, 3, 4]).filter((fault) => fault.rule !== 2),
      4,
      /rule 4: scrolls \d+ px itself while .*Inner list/,
    );

    // 5: its top moving as its content changes, as a centred dialog's did before they hung from
    // their tops (#1441): moved here by hand.
    dialog = await open();
    const before = await fitOf(dialog);
    await breakIt(dialog, (element) => {
      element.style.top = `${element.getBoundingClientRect().top + 40}px`;
    });
    expectCaught(
      movedFaults(before, await fitOf(dialog), "an error shown"),
      5,
      /rule 5: an error shown: its top moved from [\d.]+ to [\d.]+/,
    );

    // 6: a title bar control starting under the window's own buttons on the left, as macOS's
    // traffic lights are (#1549). On every system, the area's left edge set past the leftmost
    // control, as Windows' and Linux's start at 0; on macOS, a control placed under them too.
    await closeAll(page);
    const bar = await titleBarLayout(page, "99 to fix");
    expectCaught(
      titleBarFaults({ ...bar, start: bar.furthestLeft + 10 }),
      6,
      /rule 6: .* starts at [\d.]+, left of the window controls' area at [\d.]+/,
    );
    // And on macOS, no area measured at all, which would leave the left edge at 0 checking nothing.
    expectCaught(
      titleBarFaults({ ...bar, area: false }, "darwin"),
      6,
      /rule 6: no window controls' area measured/,
    );
    if (process.platform === "darwin") {
      await page.getByRole("banner").evaluate((header) => {
        const under = document.createElement("button");
        under.dataset.testBreak = "";
        under.textContent = "Under the lights";
        under.style.cssText = "position: fixed; left: 0; top: 0; width: 20px; overflow: hidden";
        header.append(under);
      });
      expectCaught(
        titleBarFaults(await titleBarLayout(page, "99 to fix")),
        6,
        /rule 6: Under the lights starts at 0, left of the window controls' area/,
      );
      await page
        .getByRole("banner")
        .evaluate((header) => header.querySelector("[data-test-break]")?.remove());
    }

    // 6: a title bar control reaching under the window's own buttons on the right.
    await page.getByRole("banner").evaluate((header) => {
      const wide = document.createElement("button");
      wide.textContent = "Too wide";
      wide.style.cssText = "width: 3000px; flex: none";
      header.append(wide);
    });
    expectCaught(titleBarFaults(await titleBarLayout(page, "99 to fix")), 6, /rule 6: .*Too wide/);
  } finally {
    await app.close();
  }
});
