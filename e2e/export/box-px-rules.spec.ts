import type { Page } from "@playwright/test";
import { type BoxSize, DEFAULT_THEME } from "@webforge/model";
import { buildSiteCss } from "@webforge/pipeline";
import { loadNodeResources } from "@webforge/pipeline/node";
import { boxPxRules, marginClasses, sectionPadding } from "@webforge/site-components";
import { expect, test } from "./test.js";

// The canvas shows a side set in px at once, with rules of its own laid over its compiled CSS
// until the CSS compiled with the side's class is shown (#1944). Those rules copy what Tailwind
// compiles, device ranges and mobile-first chains, so they're checked against Tailwind itself, in
// each browser: every side's value on each device, compiled without its px classes plus the rules,
// and with them plus the rules, must look as compiled with them alone.

/** Each device's width, as the canvas shows it: Mobile, Tablet, Desktop. */
const WIDTHS = [375, 800, 1280] as const;

/** A responsive value of every combination of `boxes` on Desktop, Tablet and Mobile. */
function responsive(boxes: readonly Record<string, BoxSize | undefined>[]): unknown[] {
  const own = (box: Record<string, BoxSize | undefined>) =>
    Object.fromEntries(Object.entries(box).filter(([, size]) => size !== undefined));
  const values: unknown[] = [];
  for (const desktop of boxes) {
    for (const tablet of [undefined, ...boxes]) {
      for (const mobile of [undefined, ...boxes]) {
        values.push({
          $responsive: {
            desktop: own(desktop),
            ...(tablet === undefined ? {} : { tablet: own(tablet) }),
            ...(mobile === undefined ? {} : { mobile: own(mobile) }),
          },
        });
      }
    }
  }
  return values;
}

/** Every pair of sizes for `first` and `second`, each unset, a size or px. */
function pairs(first: string, second: string, sizes: readonly (BoxSize | undefined)[]) {
  return sizes.flatMap((a) => sizes.map((b) => ({ [first]: a, [second]: b })));
}

/**
 * The class lists to check: each top and bottom (two px sizes, for a px after a px), and each left
 * and right, of a section's padding, with a Header joined to it and without, and of an element's
 * margin.
 */
function classLists(): string[] {
  const vertical = responsive(pairs("top", "bottom", [undefined, "m", 13, 21]));
  const horizontal = responsive(pairs("left", "right", [undefined, "s", 13]));
  const lists = new Set<string>();
  for (const value of [...vertical, ...horizontal]) {
    lists.add(sectionPadding(value));
    lists.add(sectionPadding(value, true));
  }
  for (const value of vertical) lists.add(marginClasses(value).trim());
  return [...lists].filter((list) => list !== "");
}

const isPx = (name: string) => name.endsWith("px]") || name.endsWith("px)]");

/** Each element's padding and margin on every side, at the window's width now. */
const spacing = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("#boxes > div")].map((element) => {
      const style = getComputedStyle(element);
      return ["padding", "margin"]
        .flatMap((property) =>
          ["top", "right", "bottom", "left"].map((side) =>
            style.getPropertyValue(`${property}-${side}`),
          ),
        )
        .join(" ");
    }),
  );

test("the canvas's rules for px sides look as Tailwind compiles them, on every device (#1944)", async ({
  page,
}) => {
  const lists = classLists();
  const classes = [...new Set(lists.flatMap((list) => list.split(" ")))];
  const resources = await loadNodeResources();
  const options = { theme: DEFAULT_THEME, fontsUrl: "../fonts/" };
  const compiled = await buildSiteCss(resources, { ...options, candidates: classes });
  const before = await buildSiteCss(resources, {
    ...options,
    candidates: classes.filter((name) => !isPx(name)),
  });
  const rules = boxPxRules(classes.filter(isPx));
  expect(rules).not.toBe("");

  await page.setContent(
    [
      "<style>:root { --wf-header-h: 50px; }</style>",
      '<style id="compiled"></style>',
      '<style id="rules"></style>',
      `<div id="boxes">${lists.map((list) => `<div class="${list}"></div>`).join("")}</div>`,
    ].join(""),
  );
  const show = (css: string, layer: string) =>
    page.evaluate(
      ([css, layer]) => {
        const [compiled, rules] = ["compiled", "rules"].map((id) => document.getElementById(id));
        if (compiled === null || compiled === undefined || rules === null || rules === undefined) {
          throw new Error("no style elements");
        }
        compiled.textContent = css;
        rules.textContent = layer;
      },
      [css, layer] as const,
    );

  const wrong: string[] = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 600 });
    await show(compiled, "");
    const expected = await spacing(page);
    // The compile without the px classes, the rules laid over it: before the compile, as the
    // canvas shows a change at once. Then the compile with them, the rules still over it.
    for (const [name, css] of [
      ["before", before],
      ["after", compiled],
    ] as const) {
      await show(css, rules);
      const shown = await spacing(page);
      for (const [index, list] of lists.entries()) {
        if (shown[index] !== expected[index]) {
          wrong.push(`${width} px, ${name}: "${list}" ${shown[index]}, not ${expected[index]}`);
        }
      }
    }
  }
  expect(wrong.slice(0, 20), `${wrong.length} of ${lists.length * 6} differ`).toEqual([]);
});
