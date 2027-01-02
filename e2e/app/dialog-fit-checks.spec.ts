import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { expect, type Locator, test } from "@playwright/test";
import { caseNamed, type KnownFault, nameIn, shown } from "./dialog-fit/cases.js";
import { tabRoundFaults } from "./dialog-fit/keyboard.js";
import { checkCases, type RoundRun } from "./dialog-fit/round.js";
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
import { heldAnswer } from "./model-server.js";

// dialog-fit's own checks (#1433): every rule it holds fails when broken on purpose, a known fault
// holds only where it's filed, an unchecked case says why, and every round has its spec file
// (#2739). Split out of dialog-fit.spec.ts (#1984).
// Its test and expect are Playwright's own, not app/test.ts's: like the rounds, it launches the
// app through dialog-fit's start(), whose seeded site, user data and window size a fixture can't
// give (dialog-fit/run.ts).

test.afterAll(removeFolders);

test("every round in ROUNDS has one spec file, and every round file runs its own round (#2739)", () => {
  // Each round's file is dialog-fit/<slug>.spec.ts, the same two lines in each (dialog-fit/round.ts).
  const folder = join(import.meta.dirname, "dialog-fit");
  const files = readdirSync(folder).filter((file) => file.endsWith(".spec.ts"));
  const wrong: string[] = [];
  for (const round of ROUNDS) {
    if (!files.includes(`${round.slug}.spec.ts`)) {
      wrong.push(`${round.name} has no file: add dialog-fit/${round.slug}.spec.ts`);
    }
  }
  for (const file of files) {
    if (!ROUNDS.some((round) => `${round.slug}.spec.ts` === file)) {
      wrong.push(
        `dialog-fit/${file} has no round in ROUNDS with the slug "${basename(file, ".spec.ts")}"`,
      );
    }
    if (
      !/\bfitRound\(\s*import\.meta\.filename\s*\)/.test(readFileSync(join(folder, file), "utf8"))
    ) {
      wrong.push(
        `dialog-fit/${file} doesn't run its round: it needs test(...fitRound(import.meta.filename))`,
      );
    }
  }
  const slugs = new Set(ROUNDS.map((round) => round.slug));
  expect(slugs.size, "each round's slug is its own").toBe(ROUNDS.length);
  // The one round Windows runs on a pull request (#3030, `FIT_ROUND` in tools/src/e2e-groups.ts) is
  // the one with the keyboard's rules.
  for (const rule of [7, 8] as const) {
    const having = ROUNDS.filter((round) => round.rules.includes(rule)).map((round) => round.slug);
    expect(having, `the rounds with rule ${rule}`).toEqual(["960-dark"]);
  }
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

test("a fault known in the editor doesn't cover the same dialog on the start screen (#2370)", () => {
  const round = ROUNDS[0];
  if (round === undefined) throw new Error("no rounds");
  const known: readonly KnownFault[] = [{ case: "Settings", rule: 3, issue: 1 }];
  const wide: FitFault = { rule: 3, says: "scrolls sideways" };
  const inEditor = faultReport(nameIn("Settings", "editor"), round, [wide], known);
  expect(inEditor.unexpected, inEditor.message).toEqual([]);
  const onStart = faultReport(nameIn("Settings", "start"), round, [wide], known);
  expect(onStart.unexpected, onStart.message).toEqual([3]);
  expect(onStart.message).toBe(
    "Settings, on the start screen, 960 × 600, Dark: rule 3: scrolls sideways",
  );
  // Nor does its being gone from the start screen say the editor's is fixed.
  expect(faultReport(nameIn("Settings", "start"), round, [], known).fixed).toEqual([]);
});

test("a held answer waits each time it's asked for, as a worker runs one round after another", async () => {
  const held = heldAnswer({ text: "Warm bread" });
  for (const round of ["the first round", "the next"]) {
    let came = false;
    const answer = held.answer().then((given) => {
      came = true;
      return given;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(came, `answered before it's let go, in ${round}`).toBe(false);
    held.letGo();
    expect(await answer).toEqual({ text: "Warm bread" });
  }
});

test("a case that can't put back what it changed has the app started again, showing the same window (#2657, #2370)", async () => {
  const round = ROUNDS[0];
  if (round === undefined) throw new Error("no rounds");
  // On the start screen, whose own way back is the longer: a fresh site, closed again. Clear Recent
  // is off there with nothing on the Recent list, so it also shows that site is on it.
  const first = await start(round, "start");
  const run: RoundRun = { round, context: first, unchecked: [] };
  try {
    const goesOn = await checkCases(run, [
      { ...caseNamed("About"), after: () => Promise.reject(new Error("the setting stayed on")) },
      caseNamed("Confirm: clear the recent sites"),
    ]);
    expect(run.unchecked).toEqual([
      "About, on the start screen: couldn't be put back (Error: the setting stayed on), so the app was started again",
    ]);
    expect(goesOn).toBe(true);
    expect(run.context?.window).toBe("start");
    expect(run.context?.app === first.app, "the next case opened in the same app").toBe(false);
  } finally {
    await run.context?.app.close();
  }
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

test("rule 2 measures a scaled round against the window's exact size (#2639)", () => {
  const unmeasured: Fit = {
    top: 100,
    left: 100,
    right: 860,
    bottom: 653,
    titleBar: 40,
    bar: 40,
    window: { width: 1229, height: 653 },
    sideways: [],
    ownScroll: 0,
    innerScrolls: [],
  };
  const fit: Fit = { ...unmeasured, exact: { width: 1228.8, height: 652.8 } };
  const past = (bottom: number, exact: boolean) =>
    fitFaults({ ...fit, bottom }, [2], 0, exact).map((fault) => fault.rule);
  // 0.2 px past the exact edge is within its allowance; 0.3 and 0.4 aren't.
  expect(past(653, true)).toEqual([]);
  expect(past(653.1, true)).toEqual([2]);
  expect(past(653.2, true)).toEqual([2]);
  // Whole px, half a pixel's allowance: what every other round measures, which passes both.
  expect(past(653.1, false)).toEqual([]);
  expect(past(653.2, false)).toEqual([]);
  // A Fit with no exact size, as if `readFit` stopped measuring it, fails rather than passing on
  // whole px.
  expect(fitFaults(unmeasured, [2], 0, true)).toEqual([
    { rule: 2, says: "no exact window size measured" },
  ]);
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
  // In colour, as on CI.
  expect(
    firstLines(
      new Error("not visible\n\nCall log:\n\u001b[2m  - waiting for the dialog\u001b[22m"),
    ),
  ).toBe("Error: not visible (waiting for the dialog)");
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

    // 6: a title bar control over another, in either row: the second row's never count against the
    // first's, which is above it.
    for (const [row, [over, under]] of [
      ["title-bar", ["Export", "Publish"]],
      ["tool-row", ["Undo", "Redo"]],
    ] as const) {
      const moved = page.locator(`[data-slot="${row}"] button[data-command]`, { hasText: over });
      const button =
        (await moved.count()) > 0
          ? moved
          : page.locator(`[data-slot="${row}"]`).getByRole("button", { name: over, exact: true });
      await button.evaluate((element) => {
        element.style.transform = "translateX(20px)";
      });
      expectCaught(
        titleBarFaults(await titleBarLayout(page, "99 to fix")),
        6,
        new RegExp(`rule 6: controls over each other: ${over} × ${under}`),
      );
      await button.evaluate((element) => element.style.removeProperty("transform"));
    }
    // And one put on a line of its own, under the control beside it (PR 3064).
    const redo = page
      .locator('[data-slot="tool-row"]')
      .getByRole("button", { name: "Redo", exact: true });
    await redo.evaluate((element) => {
      element.style.transform = `translate(${-element.getBoundingClientRect().width}px, 40px)`;
    });
    expectCaught(
      titleBarFaults(await titleBarLayout(page, "99 to fix")),
      6,
      /rule 6: controls over each other: Undo × Redo/,
    );
    await redo.evaluate((element) => element.style.removeProperty("transform"));
    expect(titleBarFaults(await titleBarLayout(page, "99 to fix"))).toEqual([]);

    // 6: a title bar control reaching under the window's own buttons on the right, and one the
    // canvas toolbar has no room for.
    for (const [place, fault] of [
      ['[data-slot="title-bar"]', /rule 6: .*Too wide/],
      ['[role="toolbar"][aria-label="Canvas"]', /rule 6: wider than its room: .*Canvas: \d+ in/],
    ] as const) {
      await page.locator(place).evaluate((row) => {
        const wide = document.createElement("button");
        wide.dataset.testBreak = "";
        wide.textContent = "Too wide";
        wide.style.cssText = "width: 3000px; flex: none";
        row.append(wide);
      });
      expectCaught(titleBarFaults(await titleBarLayout(page, "99 to fix")), 6, fault);
      await page.locator("[data-test-break]").evaluate((wide) => wide.remove());
    }
  } finally {
    await app.close();
  }
});

test("rule 8 waits for the tooltip of a button that's off, and catches the focus thrown to the dialog as it closes, however late (#1672, #2827)", async () => {
  const round = ROUNDS[0];
  if (round === undefined) throw new Error("no rounds");
  const { app, page } = await start(round);
  try {
    await chooseFromMenu(app, page, "Site", "Theme Studio…");
    const studio = await shown(page.getByRole("dialog", { name: "Theme Studio" }));
    await studio.getByRole("tab", { name: "Sections and elements" }).click();
    // Off, as no look is set: its own `data-slot` takes the place of its tooltip's (#2266).
    const reset = await shown(studio.getByRole("button", { name: /^Reset .* to Default$/ }));
    await expect(reset).toHaveAttribute("aria-disabled", "true");
    expect(await tabRoundFaults(page, studio)).toEqual([]);

    // As #1672 did, for this button alone: its tooltip open as the focus leaves it, the focus goes
    // to the dialog. One left before its tooltip opens is passed, so that comes late here, as on a
    // slow machine: only a check that waits for the tooltip sees the fault. The focus is thrown
    // `data-throw-after` ms after it left, as a slow machine's timer is.
    await reset.evaluate((button) => {
      let late = false;
      button.addEventListener("focusin", (event) => {
        if (late) return;
        event.stopPropagation();
        setTimeout(() => {
          if (document.activeElement !== button) return;
          late = true;
          // With a key behind it, or its tooltip wouldn't open (#2836).
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
          button.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
          late = false;
        }, 200);
      });
      button.addEventListener("focusout", () => {
        const ids = button.getAttribute("aria-describedby")?.split(" ") ?? [];
        if (!ids.some((id) => document.getElementById(id)?.role === "tooltip")) return;
        const dialog = button.closest<HTMLElement>('[role="dialog"]');
        setTimeout(() => dialog?.focus(), Number(button.dataset.throwAfter));
      });
    });
    const cdp = await page.context().newCDPSession(page);
    for (const { after, slowed } of [
      { after: 0, slowed: 1 },
      { after: 150, slowed: 1 },
      { after: 400, slowed: 1 },
      { after: 0, slowed: 6 },
    ]) {
      const how = `thrown after ${after} ms, the page ${slowed} times slower`;
      await reset.evaluate((button, ms) => {
        button.dataset.throwAfter = String(ms);
      }, after);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: slowed });
      const faults = await tabRoundFaults(page, studio);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      expect(
        faults.map((fault) => fault.rule),
        how,
      ).toEqual([8]);
      expect(faults[0]?.says, how).toMatch(/went to the dialog itself at key \d+, past .*"Reset /);
    }

    // The dialog's last control: Tab has come round before the focus is thrown, with no next key.
    await reset.evaluate((button) => {
      const dialog = button.closest('[role="dialog"]');
      for (const each of dialog?.querySelectorAll<HTMLElement>("*") ?? []) {
        const after = button.compareDocumentPosition(each) & Node.DOCUMENT_POSITION_FOLLOWING;
        if (after !== 0 && !button.contains(each) && each.tabIndex >= 0) each.tabIndex = -1;
      }
      button.dataset.throwAfter = "400";
    });
    const faults = await tabRoundFaults(page, studio);
    expect(faults[0]?.says).toMatch(
      /went to the dialog itself after key \d+, past .*"Reset [^"]*"$/,
    );
  } finally {
    await app.close();
  }
});
