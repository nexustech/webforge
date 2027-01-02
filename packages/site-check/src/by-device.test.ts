import {
  type Breakpoint,
  isResponsiveValue,
  type NodeDoc,
  resolveResponsive,
  type ThemeTokens,
} from "@webforge/model";
import { testNode, testSite } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { ignoreKey, reportOf, ruleSteps } from "./check.js";
import { contrastRule } from "./rules/look.js";
import { findIn, presetNamed } from "./test-site.test-helper.js";

// Text that's hard to read on a phone or a tablet by a colour for those alone (#3031).

type Look = Readonly<Record<string, unknown>>;
const per = (desktop: string, mobile?: string, tablet?: string) => ({
  $responsive: { desktop, ...(tablet && { tablet }), ...(mobile && { mobile }) },
});

const findings = (node: NodeDoc, theme: ThemeTokens = presetNamed("studio")) =>
  findIn(contrastRule, { ...testSite([node]), theme }).filter(
    ({ place }) => place.kind !== "theme",
  );
/** What the panel lists of `found`, by key, with `ignored` of them ignored. */
function listed(found: ReturnType<typeof findings>, ignored: readonly string[] = []) {
  const keys = new Set(ignored.map((key) => ignoreKey(contrastRule.id, key)));
  const [result] = reportOf(() => found, "export", keys, [contrastRule]).results;
  return { keys: result?.findings.map(({ key }) => key) ?? [], ignored: result?.ignored };
}

const section = (look: Look, item: Look = {}, text = "<p>Open late</p>") =>
  testNode("Section", "s", { ...look, content: [testNode("Text", "t", { text, ...item })] });
const DARK = "[#111111]";
const PALE = "[#eeeeee]";

describe("a colour for phones or tablets alone", () => {
  it("has a row that says which, and opens on that device", () => {
    const own = { lookColor: DARK };
    for (const [background, device, only] of [
      [per("theme", DARK), "mobile", "phones"],
      [per("theme", "theme", DARK), "tablet", "tablets"],
      [per("theme", undefined, DARK), "tablet", "phonesAndTablets"],
    ] as const) {
      const [found, ...others] = findings(section({ lookBackground: background, ...own }));
      expect(others).toEqual([]);
      expect(found?.key).toMatch(/\/small$/);
      expect(found?.place).toMatchObject({ kind: "element", device });
      expect(found?.values).toMatchObject({ device: only });
    }
  });

  it("is found behind a text's own colour, a marked word and a hovered section alike", () => {
    const phones = { lookBackground: per("theme", DARK) };
    const mark = '<p>Open <span class="text-primary">late</span></p>';
    const found = [
      findings(section(phones, { lookColor: DARK })),
      findings(section({ lookBackground: per("theme", "primary") }, { lookColor: DARK }, mark)),
      findings(section({ lookColor: DARK, lookHoverColor: per("theme", DARK) })),
    ].map((all) =>
      all.map(({ key, values }) => [key.split("/").slice(2).join("/"), values?.device]),
    );
    expect(found[0]).toEqual([["lookColor/small", "phones"]]);
    expect(found[1]).toContainEqual(["text/primary/small", "phones"]);
    expect(found[2]).toEqual([["lookHoverColor/hovered/small", "phones"]]);
  });

  it("has no row of its own where the fault is the computer's", () => {
    const same = findings(
      section({ lookBackground: per(DARK, PALE), lookColor: DARK }, { lookBackground: DARK }),
    );
    const keys = same.map(({ key }) => key.split("/").slice(1).join("/"));
    expect(keys).toEqual(["s/lookColor", "t/lookBackground/behind"]);
  });

  it("waits while the computer's row for its field is listed, and shows once that's ignored", () => {
    const found = findings(section({ lookBackground: per(DARK, "[#222222]"), lookColor: DARK }));
    const [computer = "", phone = "", ...others] = found.map(({ key }) => key);
    expect(others).toEqual([]);
    expect(phone).toBe(`${computer}/small`);
    expect(listed(found)).toEqual({ keys: [computer], ignored: 0 });
    expect(listed(found, [computer])).toEqual({ keys: [phone], ignored: 1 });
    expect(listed(found, [phone])).toEqual({ keys: [computer], ignored: 1 });
    expect(listed(found, [computer, phone])).toEqual({ keys: [], ignored: 2 });
  });
});

describe("the rule's steps (#3072)", () => {
  it("take a text each, and end with what the whole check finds", () => {
    const texts = Array.from({ length: 12 }, (_, at) =>
      testNode("Text", `t${at}`, { text: "<p>Open late</p>", lookColor: DARK }),
    );
    const held = testNode("Section", "s", { lookBackground: "neutral/80", content: texts });
    const site = testSite([held]);
    const steps = ruleSteps(contrastRule, { site, catalogue: CATALOGUE });
    let pieces = 0;
    let step = steps.next();
    while (step.done !== true) {
      pieces += 1;
      step = steps.next();
    }
    expect(pieces).toBeGreaterThanOrEqual(texts.length);
    expect(step.value.length).toBeGreaterThanOrEqual(texts.length);
    expect(step.value).toEqual(findIn(contrastRule, site));
  });
});

describe("each device, against the site with that device's values alone", () => {
  const gradient = { lookGradientFrom: "base-100", lookGradientTo: "neutral" };
  const SECTIONS: readonly Look[] = [
    { lookBackground: "neutral" },
    { lookBackground: per("theme", "neutral") },
    { lookBackground: per("neutral", "base-100") },
    { lookBackground: per("primary/20", undefined, "neutral") },
    { lookBackground: per("base-200", "neutral/80", "accent") },
    { ...gradient, lookGradientDirection: per("none", "toRight") },
    { lookHoverColor: per("theme", "neutral") },
    { lookBackground: per("theme", "neutral"), colors: "inverse" },
  ];
  const COLOURS: readonly Look[] = [
    {},
    { lookColor: "base-content" },
    { lookColor: per("base-content", "[#ffffff]") },
    { lookColor: per("[#777777]", "base-content", "[#bbbbbb]") },
  ];
  const ITEMS: readonly Look[] = [
    {},
    { lookBackground: "secondary/20" },
    { lookBackground: per("theme", "base-200/50", "accent/20") },
  ];
  const onlyOn = (node: NodeDoc, device: Breakpoint): NodeDoc => ({
    ...node,
    props: Object.fromEntries(
      Object.entries(node.props).map(([name, value]) => [
        name,
        Array.isArray(value)
          ? value.map((each: NodeDoc) => onlyOn(each, device))
          : isResponsiveValue(value)
            ? resolveResponsive(value, device)
            : value,
      ]),
    ) as NodeDoc["props"],
  });
  /** A finding's field, and what tells its colours from another's: the text's, and the contrast. */
  const faults = (node: NodeDoc, theme: ThemeTokens) =>
    findings(node, theme).map(({ key, values, waitsFor }) => ({
      field: key
        .replace(/^[^/]*\//, "")
        .replace(/\/small$/, "")
        .replace(/\/(behind|hovered|inBox)$/, ""),
      isSmall: key.endsWith("/small"),
      waits: waitsFor !== undefined,
      colours: `${values?.foreground ?? ""} ${values?.ratio}`,
    }));

  it.each(["studio", "pop"])("finds each fault there is in %s, and no other", (preset) => {
    const theme = presetNamed(preset);
    let [computers, small, waiting] = [0, 0, 0];
    for (const look of SECTIONS) {
      for (const colour of COLOURS) {
        for (const [onSection, onItem] of [
          [colour, {}],
          [{}, colour],
        ]) {
          for (const item of ITEMS) {
            const node = section(
              { ...look, ...onSection },
              { ...item, ...onItem },
              '<p>Open <span class="text-primary">late</span></p>',
            );
            const where = JSON.stringify(node);
            const found = faults(node, theme);
            const desktop = faults(onlyOn(node, "desktop"), theme);
            expect(
              found.filter((each) => !each.isSmall),
              where,
            ).toEqual(desktop);
            const others = (["tablet", "mobile"] as const).flatMap((device) =>
              faults(onlyOn(node, device), theme),
            );
            // By other colours than the computer's: in the same ones it's the computer's row.
            const expected = others.filter(
              ({ field, colours }) =>
                !desktop.some((each) => each.field === field && each.colours === colours),
            );
            const rows = found.filter((each) => each.isSmall);
            const fieldsOf = (all: typeof rows) =>
              [...new Set(all.map(({ field }) => field))].sort();
            expect(fieldsOf(rows), where).toEqual(fieldsOf(expected));
            for (const { field, waits } of rows) {
              expect(waits, where).toBe(desktop.some((each) => each.field === field));
              if (waits) waiting += 1;
            }
            computers += desktop.length;
            small += rows.length;
          }
        }
      }
    }
    for (const count of [computers, small, waiting]) expect(count).toBeGreaterThan(10);
  });
});
