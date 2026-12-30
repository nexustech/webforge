import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { THEME_PRESETS } from "@webforge/themes";
import { z } from "zod";
import { colourReader } from "../drawn-colour.js";
import { controlEdgeFaults } from "./control-edges.js";
import { type CutTextFault, cutTextFaults } from "./cut-text-faults.js";
import { DESKTOP, type Device, MOBILE, TABLET, WIDE } from "./devices.js";

// Every story of the editor UI in both themes, and of the site components in each theme on Desktop
// and Mobile (standards §5): no serious or critical axe violations, and (in CI's Linux container)
// a screenshot that matches the committed one. The site components are shown in Webforge's own
// presets (2.16): the three development presets on every pull request, and with
// VISUAL_ALL_THEMES=1 (the nightly run) in every preset, screenshots kept for the first three. The site components' colour contrast is reported,
// not enforced: their colours come from the site's theme, which the site owner controls, and
// contrast is a warning they may override (product owner, #312). The editor's own UI stays strict.

const indexSchema = z.object({
  entries: z.record(
    z.string(),
    z.object({
      id: z.string(),
      title: z.string(),
      name: z.string(),
      type: z.string(),
      tags: z.array(z.string()).default([]),
    }),
  ),
});

/** A package's Storybook build, served by playwright.visual.config.ts, and how to test it. */
type Build = {
  readonly package: string;
  readonly port: number;
  readonly themes: readonly string[];
  /** The widths to test at; the config's viewport when there are none. */
  readonly devices: readonly Device[];
  /** Whether axe's colour contrast is only reported (the site's theme decides it), not enforced. */
  readonly contrastReported: boolean;
};

/** A footer's button, as the story draws it: its words, its variant and whether it's the way out. */
type FooterButton = { readonly text: string; readonly variant: string; readonly wayOut: boolean };

/** The words of a way out drawn without `DialogCancel`, `DialogCloseButton` or `AlertDialogCancel`. */
const WAY_OUT_WORDS = new Set(["Cancel", "Close"]);

/**
 * What breaks the footer rule (#1444) in `buttons`, in order: a way out (Cancel or Close) not in
 * the filled grey `secondary`; one followed by anything but Back and the primary; a last button
 * that's neither the primary (`default` or `destructive`) nor a way out. While You Were Away's
 * **Keep** is its primary, an answer, not a way out, so it passes as one.
 */
function footerFaults(buttons: readonly FooterButton[]): string[] {
  const faults: string[] = [];
  const primary = (button: FooterButton | undefined) =>
    button?.variant === "default" || button?.variant === "destructive";
  buttons.forEach((button, at) => {
    const wayOut = button.wayOut || WAY_OUT_WORDS.has(button.text);
    if (!wayOut) return;
    if (button.variant !== "secondary") faults.push(`${button.text} is ${button.variant}`);
    const after = buttons.slice(at + 1);
    const allowed =
      after.length === 0 ||
      (after.length === 1 && primary(after[0])) ||
      (after.length === 2 && after[0]?.text === "Back" && primary(after[1]));
    if (!allowed) faults.push(`${button.text} is followed by ${after.map((each) => each.text)}`);
  });
  const last = buttons.at(-1);
  if (last !== undefined && !primary(last) && !last.wayOut && !WAY_OUT_WORDS.has(last.text)) {
    faults.push(`it ends with ${last.text} (${last.variant}), not the primary or a way out`);
  }
  return faults;
}

/**
 * Every editor story that shows a confirmation, by its id, and whether what it confirms is outside
 * Undo (#1445, T6 in research/product/01-terminology.md). Its confirming button is red only when
 * it is. A story showing one that isn't listed fails, so each new confirmation is decided here.
 *
 * It sees AlertDialog confirmations only (`[data-slot="alert-dialog-content"]`): a question that
 * confirms an action is always an AlertDialog in this editor (the site-wide confirmation, Discard,
 * Delete Page and the rest), as `docs/extending.md`'s footer rule has it (`AlertDialogCancel` in a
 * confirmation). One built on a plain `Dialog` with a red button in its footer would slip past.
 */
const CONFIRMATIONS: ReadonlyMap<string, boolean> = new Map([
  ["base-alertdialog--a-choice", false],
  ["base-confirmdialog--undoable", false],
  ["base-confirmdialog--cant-be-undone", true],
  ["base-confirmdialog--paragraphs", false],
  ["base-confirmdialog--apps-plan", false],
  ["base-dialog--unsaved-changes", true],
  ["ai-mediarequestdialog--asking", false],
  ["edit-apply-look-to-every--confirmation", false],
  ["edit-apply-look-to-every--confirmation-on-this-page", false],
  ["dialogs-ai-apps--removing", true],
  ["dialogs-assistant-settings--costlier-model", false],
  ["dialogs-assistant-settings--models-that-keep-requests", false],
  ["dialogs-clear-recent--asking", true],
  ["dialogs-code-question--made-for-the-site", false],
  ["dialogs-diagnostics--clearing", true],
  ["dialogs-keep-the-code--asked", false],
  ["dialogs-keep-the-code--long-name", false],
  ["dialogs-my-themes--delete-in-use", true],
  ["dialogs-publish--remove-destination", true],
  ["dialogs-publish-outcome--replace-other-site", true],
  ["dialogs-theme-studio-your-colours--deleting-one-in-use", false],
  ["panels-media--deleting-one-in-use", false],
  ["panels-media--deleting-one-in-shared-sections", false],
  ["panels-pages--delete-blog", false],
  ["panels-registered-versionhistory--restore-asked", false],
  ["panels-registered-versionhistory--delete-asked", true],
  ["shell-sitewideconfirmdialog--delete-page", false],
  ["shell-sitewideconfirmdialog--delete-made-for-site", false],
  ["shell-sitewideconfirmdialog--ai-app-offers-unasked", false],
  ["shell-sitewideconfirmdialog--shared-footer-element", false],
  ["shell-sitewideconfirmdialog--long-plan", false],
  ["shell-sitewideconfirmdialog--small-plan", false],
  ["shell-sitewideconfirmdialog--few-pages", false],
  ["shell-sitewideconfirmdialog--ai-app-sets-logo", false],
  ["shell-sitewideconfirmdialog--ai-app-changes-settings", false],
]);

/** The development presets (S3) every pull request checks the site components in (2.16). */
const PR_PRESETS: readonly string[] = ["light", "dark", "high-contrast-rounded"];

/** Every preset, checked nightly (2.16); a pull request checks {@link PR_PRESETS}. */
const SITE_THEMES: readonly string[] =
  process.env.VISUAL_ALL_THEMES === "1" ? THEME_PRESETS.map((preset) => preset.preset) : PR_PRESETS;

/** Keep the ports in step with playwright.visual.config.ts. */
const BUILDS: readonly Build[] = [
  {
    package: "editor-ui",
    port: 6107,
    themes: ["dark", "light"],
    devices: [],
    contrastReported: false,
  },
  {
    package: "site-components",
    port: 6108,
    themes: SITE_THEMES,
    devices: [DESKTOP, MOBILE],
    contrastReported: true,
  },
];

/** The stories of `build`, from its index. */
function storiesOf(build: Build) {
  const index = resolve(
    import.meta.dirname,
    `../../packages/${build.package}/storybook-static/index.json`,
  );
  if (!existsSync(index)) {
    throw new Error(
      `No Storybook build at ${index}. Run \`pnpm visual\` from the repository root.`,
    );
  }
  return Object.values(indexSchema.parse(JSON.parse(readFileSync(index, "utf8"))).entries)
    .filter((entry) => entry.type === "story")
    .toSorted((a, b) => a.id.localeCompare(b.id));
}

const SCREENSHOTS = process.env.VISUAL_SCREENSHOTS === "1";

/** The tag of the stories whose plays fail on purpose, for the self-test only (#1835). */
const FAILS_ON_PURPOSE = "fails-on-purpose";

/** What each of their plays' messages starts with (`packages/editor-ui/src/fixtures`). */
const FAILS_ON_PURPOSE_MESSAGE = "Fails on purpose (#1835)";

/** The title of the stories whose plays fail on purpose, among {@link FAILS_ON_PURPOSE}'s. */
const FAILING_PLAYS = "Tests/Failing play";

/** The title of the cut-text check's own stories (#1865), among {@link FAILS_ON_PURPOSE}'s. */
const CUT_TEXT_STORIES = "Tests/Cut text";

/**
 * Stories that show text cut short with no tooltip today (#1865), by id.
 * An entry gives the texts that may be cut (a date as a pattern, as the time zone decides its
 * hour), and the issue that fixes them. A text squeezed narrower than its first letter is listed as
 * "squeezed: " and its text ({@link faultKey}), so a tooltip added later can't make it look fixed
 * (#1880). Each text the check finds must be listed, and at least one must still be found: a story that cuts something new fails, and so does one fixed, until its
 * entry comes out. Not every listed text need be cut on every system, as one that only just doesn't
 * fit here fits in CI's fonts ("Before a change to every page", 180 px in 173 on Windows). Nothing
 * is skipped silently.
 */
const KNOWN_CUT: ReadonlyMap<
  string,
  { readonly issue: number; readonly texts: readonly (string | RegExp)[] }
> = new Map();

/**
 * Screenshots quarantined while a fault that comes and goes is found out (CLAUDE.md, _Tests_), by
 * file name, each with its issue. Only the screenshot is skipped: the story's other checks run,
 * and the report and the log note the skip. `--update` (`changed` or `all`) still takes it, so a
 * change to the story can redraw it. An entry comes out with the fix.
 */
const QUARANTINED_SCREENSHOTS: ReadonlyMap<string, number> = new Map([
  // Once, on Linux's runner, its list was scrolled a pixel off. The light one is still taken.
  ["dialogs-theme-studio--colours-adding-while-saving-first--dark.png", 2958],
]);

/** The file name of a story's screenshot in `theme`, on `device` when it's drawn on one. */
const screenshotName = (id: string, theme: string, device?: Device) =>
  device === undefined ? `${id}--${theme}.png` : `${id}--${theme}--${device.name}.png`;

/**
 * Each way the spec draws `story` of `build`: in each of its themes (one, for a story that shows
 * its own theme, such as the themes' pages (2.13), as it looks the same in every one), on each of
 * its devices, or on none. A story tagged `wide` is drawn on {@link WIDE} in the first theme only:
 * what a wide window changes is the layout, which every theme shares (#2638).
 */
function drawsOf(build: Build, story: { readonly tags: readonly string[] }) {
  const themes = story.tags.includes("own-theme") ? build.themes.slice(0, 1) : build.themes;
  const devices =
    build.devices.length > 0 && story.tags.includes("tablet")
      ? [...build.devices, TABLET]
      : build.devices;
  const draws = themes.flatMap((theme) =>
    (devices.length === 0 ? [undefined] : devices).map((device) => ({ theme, device })),
  );
  const wide = build.devices.length > 0 && story.tags.includes("wide");
  return wide ? [...draws, ...themes.slice(0, 1).map((theme) => ({ theme, device: WIDE }))] : draws;
}

/**
 * Whether a story of `build` drawn in `theme` is screenshotted: in the development presets; the
 * curated themes' look is the theme stories' own screenshots (2.13), and the nightly run checks
 * them with axe.
 */
const screenshotted = (build: Build, theme: string) =>
  build.package !== "site-components" || PR_PRESETS.includes(theme);

/** Whether `found`, the texts a story cuts, are some of its known ones, `texts`, and not none. */
const cutAsKnown = (found: readonly string[], texts: readonly (string | RegExp)[]) =>
  found.length > 0 &&
  found.every((each) =>
    texts.some((text) => (typeof text === "string" ? each === text : text.test(each))),
  );

/** A fault as KNOWN_CUT and the self-test name it: its text, after "squeezed: " if it's squeezed. */
const faultKey = (fault: CutTextFault) =>
  fault.squeezed === false ? fault.text : `squeezed: ${fault.text}`;

/** A fault as the check's failure names it: its text, how wide it is and its box. */
const describeCut = ({ text, width, box, squeezed, clippedBy }: CutTextFault) =>
  (squeezed === false
    ? `"${text}" (${width} px in ${box})`
    : `squeezed, "${text}" (${squeezed.room} px of room, its first letter and "…" need ${squeezed.needs})`) +
  (clippedBy === undefined ? "" : `, cut by ${clippedBy}`);

/** Opens the story `id` of `build` in `theme`, once Storybook has drawn it and run its play. */
async function showStory(page: Page, build: Build, id: string, theme: string): Promise<void> {
  await page.goto(
    `http://127.0.0.1:${build.port}/iframe.html?id=${id}&viewMode=story&globals=theme:${theme}`,
  );
  // Wait until Storybook has rendered the story and run its play function (the Edit panel's
  // menu stories open their menus there); dialogs render outside #storybook-root, so don't look
  // there.
  await page.waitForFunction(
    () =>
      (window as { __STORYBOOK_PREVIEW__?: { currentRender?: { phase?: string } } })
        .__STORYBOOK_PREVIEW__?.currentRender?.phase === "finished",
  );
}

/**
 * Whether the story shown throws its play's failures, so Storybook shows them (#1835): the
 * `throwPlayFunctionExceptions` it used, merged from the preview, the story's file, the story and
 * any addon or decorator. Each build's preview sets it; a story that sets it back (#1858) would
 * pass a failing play unseen.
 */
function playsThrow(page: Page): Promise<unknown> {
  return page.evaluate(
    () =>
      (
        window as {
          __STORYBOOK_PREVIEW__?: {
            currentRender?: { story?: { parameters?: Record<string, unknown> } };
          };
        }
      ).__STORYBOOK_PREVIEW__?.currentRender?.story?.parameters?.throwPlayFunctionExceptions,
  );
}

/**
 * Why the story shown failed its play, or the keyboard check every site component's story ends
 * with (2.16): Storybook's error display, shown in place of the story. Null when it didn't.
 */
function playFailure(page: Page): Promise<string | null> {
  return page.evaluate(() =>
    document.body.classList.contains("sb-show-errordisplay")
      ? (document.querySelector("#error-message")?.textContent ?? "an error")
      : null,
  );
}

// Every screenshot QUARANTINED_SCREENSHOTS names is one a story of some build can take (#2175):
// one renamed or gone would stay skipped unseen.
test("quarantines only screenshots there are", () => {
  const names = new Set(
    BUILDS.flatMap((build) =>
      storiesOf(build)
        .filter((story) => !story.tags.includes(FAILS_ON_PURPOSE))
        .flatMap((story) =>
          drawsOf(build, story)
            .filter(({ theme }) => screenshotted(build, theme))
            .map(({ theme, device }) => screenshotName(story.id, theme, device)),
        ),
    ),
  );
  expect([...QUARANTINED_SCREENSHOTS.keys()].filter((name) => !names.has(name))).toEqual([]);
});

for (const build of BUILDS) {
  const all = storiesOf(build);
  const stories = all.filter((story) => !story.tags.includes(FAILS_ON_PURPOSE));
  const failing = all.filter((story) => story.tags.includes(FAILS_ON_PURPOSE));

  test(`finds the ${build.package} stories`, () => {
    expect(stories.length).toBeGreaterThan(0);
  });

  // The suite's own check of plays fails a play that fails (#1835): Storybook's component
  // testing turns its error display off, so a failing play passed with a screenshot of wherever
  // it stopped. Each build's preview turns it back on; editor-ui's stories that fail on purpose
  // show the check still catches both kinds of failure.
  test(`fails a story of ${build.package} whose play fails (#1835)`, async ({ page }) => {
    const first = stories[0];
    if (first === undefined) throw new Error(`No ${build.package} stories`);
    await showStory(page, build, first.id, build.themes[0] ?? "light");
    expect(
      await playsThrow(page),
      `${build.package}'s preview sets throwPlayFunctionExceptions`,
    ).toBe(true);
    if (build.package !== "editor-ui") return;
    const plays = failing.filter((story) => story.title === FAILING_PLAYS);
    expect(plays.map((story) => story.name).toSorted()).toEqual([
      "Failed Check",
      "Throwing Off",
      "Throws",
    ]);
    for (const story of plays) {
      await showStory(page, build, story.id, "dark");
      const shown = `${story.title} › ${story.name}`;
      if (story.name === "Throwing Off") {
        // Its play fails, unseen (#1858): what the check on every story's parameter is for.
        expect(await playFailure(page), shown).toBeNull();
        expect(await playsThrow(page), shown).toBe(false);
      } else {
        expect(await playFailure(page), shown).toContain(FAILS_ON_PURPOSE_MESSAGE);
      }
    }
  });

  // The suite's check of text cut short fails one with no tooltip (#1865), and passes the same
  // text with a tooltip, on it or on its control, and text that fits. It fails text squeezed
  // narrower than its first letter, tooltip or not, and passes text hidden on purpose (#1880).
  if (build.package === "editor-ui") {
    test("fails a story with text cut short and no tooltip (#1865)", async ({ page }) => {
      const found = new Map<string, string[]>();
      for (const story of failing.filter((each) => each.title === CUT_TEXT_STORIES)) {
        await showStory(page, build, story.id, "dark");
        found.set(story.name, (await page.evaluate(cutTextFaults)).map(faultKey));
      }
      const LONG = "Boiler Servicing, Repairs and Emergency Callouts Across Town";
      expect(Object.fromEntries(found)).toEqual({
        "Cut With No Tooltip": [LONG],
        "Cut With Tooltip": [],
        "Cut In Its Control": [],
        "Cut With Another Tooltip": [LONG],
        "Cut In A Child": [LONG],
        Fits: [],
        "Squeezed With Tooltip": [`squeezed: ${LONG}`],
        "Visually Hidden": [],
        "Clipped Away": [],
        "Masked Away": [],
        "Partly Masked": [LONG],
        "Clipped By Its List": [LONG],
        "Clipped By Its List With Tooltip": [],
        "Clipped To A Letter": [`squeezed: ${LONG}`],
        "In A Scroll Area": [],
        "Slid Out Of Sight": [],
      });
    });

    // Every story KNOWN_CUT names is still there: one renamed or gone would never be checked.
    test("lists only stories there are in KNOWN_CUT (#1731)", () => {
      const ids = new Set(all.map((story) => story.id));
      expect([...KNOWN_CUT.keys()].filter((id) => !ids.has(id))).toEqual([]);
    });
  }

  for (const story of stories) {
    for (const { theme, device } of drawsOf(build, story)) {
      const shown = device === undefined ? theme : `${theme}, ${device.name}`;
      test(`${story.title} › ${story.name} (${shown})`, async ({ page }) => {
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));

        // Whole-window stories (the UI1 parity story) get a window-sized page, and those that
        // show a dialog filling a large window (CT-11) a full-HD one.
        if (story.tags.includes("full-window")) {
          await page.setViewportSize({ width: 1280, height: 800 });
        }
        if (story.tags.includes("wide-window")) {
          await page.setViewportSize({ width: 1920, height: 1080 });
        }
        // A dialog in the app's smallest window (#1172): its buttons stay in view.
        if (story.tags.includes("short-window")) {
          await page.setViewportSize({ width: 960, height: 600 });
        }
        // 960 × 600 at 125% text, as a small screen can leave the app (`fitWindowToZoom`).
        if (story.tags.includes("large-text-window")) {
          await page.setViewportSize({ width: 768, height: 480 });
        }
        if (device !== undefined) {
          await page.setViewportSize({ width: device.width, height: device.height });
        }
        await showStory(page, build, story.id, theme);
        expect(
          await playsThrow(page),
          `${story.title} › ${story.name} sets throwPlayFunctionExceptions back, so its play's ` +
            "errors would go unseen: remove that setting from the story or its file (#1858)",
        ).toBe(true);
        // A story that draws after it renders says so until it has (the app's panelStory():
        // its panels register in an effect), so a slow story is waited for, not failed (#365).
        await expect(
          page.locator('[data-story-state="drawing"]'),
          `${story.title} › ${story.name} is still drawing: its panels never registered`,
        ).toHaveCount(0);
        expect(
          await playFailure(page),
          `${story.title} › ${story.name} failed its checks`,
        ).toBeNull();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        if (build.package === "site-components" && !story.tags.includes("own-theme")) {
          // The preset's stylesheet is on the page (2.16): a theme that fails to load fails here,
          // nightly too, where most presets have no screenshots to show it (PH2-16).
          const stylesheet = await page
            .locator("style#webforge-theme")
            .evaluate((style) => style.textContent?.length ?? 0);
          expect(stylesheet, `${theme}'s stylesheet`).toBeGreaterThan(1000);
        }
        await page.evaluate(() => document.fonts.ready);

        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
          .analyze();
        // axe checked the story: a story that drew nothing passes no rule (PH2-16).
        expect(results.passes.length, "axe checked the story").toBeGreaterThan(0);
        const summarise = (violation: (typeof results.violations)[number]) =>
          `${violation.id}: ${violation.nodes.map((node) => node.target).join(", ")}`;
        const serious = results.violations.filter(
          (violation) => violation.impact === "serious" || violation.impact === "critical",
        );
        const reported = build.contrastReported
          ? serious.filter((violation) => violation.id === "color-contrast")
          : [];
        for (const violation of reported) {
          test.info().annotations.push({ type: "contrast", description: summarise(violation) });
          console.warn(`Contrast in ${story.id} (${theme}): ${summarise(violation)}`);
        }
        expect(serious.filter((violation) => !reported.includes(violation)).map(summarise)).toEqual(
          [],
        );
        expect(errors).toEqual([]);

        // Every dialog's footer follows the rule (#1444, docs/extending.md): other actions, the
        // way out (Cancel or Close, filled grey), Back in a dialog of steps, then the primary.
        if (build.package === "editor-ui") {
          const footers = await page.evaluate(() =>
            [
              ...document.querySelectorAll<HTMLElement>(
                '[data-slot="dialog-footer"], [data-slot="alert-dialog-footer"]',
              ),
            ]
              .filter((footer) => footer.checkVisibility())
              .map((footer) =>
                [...footer.querySelectorAll<HTMLElement>("button")]
                  .filter((button) => button.checkVisibility())
                  .map((button) => ({
                    text: button.textContent?.trim() ?? "",
                    variant: button.dataset.variant ?? "",
                    wayOut: button.dataset.wayOut !== undefined,
                  })),
              ),
          );
          for (const buttons of footers) {
            expect(footerFaults(buttons), `${story.title} › ${story.name}'s footer`).toEqual([]);
          }

          // A confirmation's button is red only for what Undo can't bring back (#1445).
          const red = await page.evaluate(() => {
            const shown = [
              ...document.querySelectorAll<HTMLElement>('[data-slot="alert-dialog-content"]'),
            ].some((content) => content.checkVisibility());
            if (!shown) return null;
            return [
              ...document.querySelectorAll<HTMLElement>('[data-slot="alert-dialog-footer"] button'),
            ].some(
              (button) => button.checkVisibility() && button.dataset.variant === "destructive",
            );
          });
          if (red !== null) {
            const outsideUndo = CONFIRMATIONS.get(story.id);
            expect(
              outsideUndo,
              `${story.id} shows a confirmation: add it to CONFIRMATIONS, saying whether Undo can bring back what it does`,
            ).toBeDefined();
            expect(
              red,
              `${story.title} › ${story.name}: red only when Undo can't bring it back (T6)`,
            ).toBe(outsideUndo);
          }
        }

        // A story tagged "hovered" is drawn with the pointer on what its play marked with
        // `data-story-hover` (#1794): a hover's look, which a synthetic event can't give.
        if (story.tags.includes("hovered")) {
          await page.locator("[data-story-hover]").first().hover();
        }
        // No site component makes its page scroll sideways (#2973).
        if (build.package === "site-components") {
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
            `${story.title} › ${story.name} is wider than its window by this many px`,
          ).toBeLessThanOrEqual(0);
        }
        if (SCREENSHOTS && screenshotted(build, theme)) {
          const name = screenshotName(story.id, theme, device);
          const quarantined = QUARANTINED_SCREENSHOTS.get(name);
          const updating = ["changed", "all"].includes(test.info().config.updateSnapshots);
          if (quarantined === undefined || updating) {
            await expect(page).toHaveScreenshot(name, { fullPage: true });
          } else {
            test.info().annotations.push({ type: "quarantined", description: `#${quarantined}` });
            console.warn(`Screenshot ${name} skipped: quarantined (#${quarantined})`);
          }
        }

        // Every field, toggle row and switch has an edge at 3:1 on what it sits on, at rest
        // (WCAG 1.4.11, #1683): `--control-edge`, which a control styled by hand would miss.
        // After the screenshot, as moving the pointer away could change it.
        if (build.package === "editor-ui") {
          await page.mouse.move(0, 0);
          expect(
            await page.evaluate(controlEdgeFaults, await colourReader(page)),
            `${story.title} › ${story.name}: controls' edges under 3:1`,
          ).toEqual([]);

          // No text cut short without a tooltip to read it whole (#1865, UI rules §1, §8.4):
          // `WithTooltip whenCut`. One filed and not yet fixed is in KNOWN_CUT.
          const cut = await page.evaluate(cutTextFaults);
          const found = cut.map(describeCut).join("; ");
          const known = KNOWN_CUT.get(story.id);
          if (known === undefined) {
            expect(
              cut.map(faultKey),
              `${story.title} › ${story.name}: text cut short with no tooltip, or squeezed: ${found}`,
            ).toEqual([]);
          } else {
            expect(
              cutAsKnown(cut.map(faultKey), known.texts),
              `${story.title} › ${story.name}: KNOWN_CUT allows #${known.issue}'s faults (${known.texts.join("; ")}): one not listed is new, and none means it's fixed, so remove its entry. Found: ${found || "none"}`,
            ).toBe(true);
          }
        }
      });
    }
  }
}
