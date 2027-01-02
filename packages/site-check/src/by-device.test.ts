import {
  type Breakpoint,
  isResponsiveValue,
  type NodeDoc,
  resolveResponsive,
  type ThemeTokens,
} from "@webforge/model";
import { perDevice, testNode, testSite } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { ignoreKey, reportOf, ruleSteps } from "./check.js";
import { contrastRule } from "./rules/look.js";
import { findIn, presetNamed } from "./test-site.test-helper.js";

// Text that's hard to read on a phone or a tablet by a colour for those alone (#3031).

type Look = Readonly<Record<string, unknown>>;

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
    for (const [background, devices, only] of [
      [perDevice("theme", DARK), ["mobile"], "phones"],
      [perDevice("theme", "theme", DARK), ["tablet"], "tablets"],
      [perDevice("theme", undefined, DARK), ["tablet", "mobile"], "phonesAndTablets"],
    ] as const) {
      const [found, ...others] = findings(section({ lookBackground: background, ...own }));
      expect(others).toEqual([]);
      expect(found?.key).toMatch(/\/small$/);
      expect(found?.place).toMatchObject({ kind: "element", devices });
      expect(found?.values).toMatchObject({ device: only });
    }
  });

  it("is found behind a text's own colour, a marked word and a hovered section alike", () => {
    const phones = { lookBackground: perDevice("theme", DARK) };
    const mark = '<p>Open <span class="text-primary">late</span></p>';
    const found = [
      findings(section(phones, { lookColor: DARK })),
      findings(
        section({ lookBackground: perDevice("theme", "primary") }, { lookColor: DARK }, mark),
      ),
      findings(section({ lookColor: DARK, lookHoverColor: perDevice("theme", "theme", DARK) })),
    ].map((all) =>
      all.map(({ key, values }) => [key.split("/").slice(2).join("/"), values?.device]),
    );
    expect(found[0]).toEqual([["lookColor/small", "phones"]]);
    expect(found[1]).toContainEqual(["text/primary/small", "phones"]);
    expect(found[2]).toEqual([["lookHoverColor/hovered/small", "tablets"]]);
  });

  it("has no row of its own where the fault is the computer's", () => {
    const same = findings(
      section({ lookBackground: perDevice(DARK, PALE), lookColor: DARK }, { lookBackground: DARK }),
    );
    const keys = same.map(({ key }) => key.split("/").slice(1).join("/"));
    expect(keys).toEqual(["s/lookColor", "t/lookBackground/behind"]);
  });

  it("waits while the computer's row for its field is listed, and shows once that's ignored", () => {
    const found = findings(
      section({ lookBackground: perDevice(DARK, "[#222222]"), lookColor: DARK }),
    );
    const [computer = "", phone = "", ...others] = found.map(({ key }) => key);
    expect(others).toEqual([]);
    expect(phone).toBe(`${computer}/small`);
    expect(listed(found)).toEqual({ keys: [computer], ignored: 0 });
    expect(listed(found, [computer])).toEqual({ keys: [phone], ignored: 1 });
    expect(listed(found, [phone])).toEqual({ keys: [computer], ignored: 1 });
    expect(listed(found, [computer, phone])).toEqual({ keys: [], ignored: 2 });
  });
});

describe("a colour for when hovered", () => {
  const own = { lookColor: DARK };
  const boxed = (id: string, look: Look, ...content: NodeDoc[]) =>
    testNode("Columns", id, { ...look, columns: [testNode("Column", `${id}1`, { content })] });
  const text = testNode("Text", "t", { text: "<p>Open late</p>" });

  it("is never a phone's, which has no pointer", () => {
    expect(findings(section({ ...own, lookHoverColor: perDevice("theme", DARK) }))).toEqual([]);
    // Dark when hovered on all, and its text pale on a phone at rest: a computer's fault alone.
    const pale = { lookColor: perDevice(PALE, DARK), lookBackground: perDevice(DARK, PALE) };
    expect(findings(section({ ...pale, lookHoverColor: DARK }))).toEqual([]);
    // Nor is the state between, with the section hovered and not the box in it.
    const between = (lookHoverColor: unknown) =>
      findings(
        testNode("Section", "s", {
          ...{ lookColor: PALE, lookBackground: DARK, lookHoverColor },
          content: [boxed("c", { lookHoverColor: DARK }, text)],
        }),
      ).map(({ values }) => values?.device);
    expect(between(perDevice("theme", PALE))).toEqual([]);
    expect(between(perDevice("theme", "theme", PALE))).toEqual(["tablets"]);
    const [found] = findings(section({ ...own, lookHoverColor: DARK }));
    expect(found?.place).toMatchObject({ devices: ["desktop", "tablet"] });
  });

  it("names the box it's chosen on, where one round it has one for phones alone", () => {
    const inner = boxed("d", { lookHoverColor: DARK }, text);
    const look = { lookColor: PALE, lookBackground: DARK, lookHoverColor: PALE };
    const node = testNode("Section", "s", {
      lookHoverColor: perDevice("theme", "accent"),
      content: [boxed("c", look, inner)],
    });
    expect(findings(node).map(({ key }) => key.split("/").slice(1).join("/"))).toEqual([
      "c/lookHoverColor/hovered",
    ]);
  });
});

describe("a text of another size on a phone", () => {
  const GREY = "[#888888]";
  const title = (look: Look) =>
    findings(testNode("TextSection", "s", { title: "Our story", text: "", ...look })).map(
      ({ key, values }) => [key.split("/").slice(2).join("/"), values?.required, values?.device],
    );
  const white = { lookTitleColor: "[#ffffff]" };

  it("needs the contrast of its size there, at rest and hovered", () => {
    const larger = { lookSize: perDevice("body", "h1") };
    const smaller = { lookSize: perDevice("h1", "body") };
    const onGrey = { ...white, lookBackground: perDevice("[#000000]", GREY) };
    expect(title({ ...onGrey, ...larger })).toEqual([]);
    expect(title({ ...onGrey, ...smaller })).toEqual([["lookTitleColor/small", 4.5, "phones"]]);
    // The same colours on them all: only its size differs.
    expect(title({ ...white, lookBackground: GREY, ...smaller })).toEqual([
      ["lookTitleColor/small", 4.5, "phones"],
    ]);
    const hovered = { ...white, lookBackground: "[#000000]", lookHoverColor: GREY };
    expect(title({ ...hovered, ...smaller })).toEqual([]);
    expect(title({ ...hovered, ...larger })).toEqual([["lookHoverColor/hovered", 4.5, undefined]]);
  });

  it("needs it in the section's Text colour too, and a subtitle in its own", () => {
    const small = perDevice("h1", "body", "body");
    const hovered = { lookBackground: "[#000000]", lookHoverColor: GREY };
    expect(title({ ...hovered, lookColor: "[#ffffff]", lookSize: small })).toEqual([
      ["lookHoverColor/hovered/small", 4.5, "tablets"],
    ]);
    const subtitle = { title: "", text: "<p>Since 1990</p>", lookSubtitleColor: "[#ffffff]" };
    expect(title({ ...subtitle, lookBackground: GREY, lookSubtitleSize: small })).toEqual([
      ["lookSubtitleColor/small", 4.5, "phonesAndTablets"],
    ]);
  });

  it("is a Heading's own size too", () => {
    // A small one there is under the size of large text.
    const theme = presetNamed("harbour");
    const heading = (size: unknown) =>
      findings(
        testNode("Section", "s", {
          lookBackground: GREY,
          content: [testNode("Heading", "h", { text: "Hours", size, lookColor: "[#ffffff]" })],
        }),
        theme,
      ).map(({ values }) => values?.device);
    const styles = CATALOGUE.Heading?.textStyle;
    expect(styles).toMatchObject({ field: "size" });
    expect(heading("large")).toEqual([]);
    expect(heading("small")).toEqual([undefined]);
    expect(heading(perDevice("large", "small"))).toEqual(["phones"]);
    expect(heading(perDevice("small", "large", "large"))).toEqual([undefined]);
    // In the colour it takes from its section, hovered.
    const held = testNode("Heading", "h", {
      text: "Hours",
      size: perDevice("large", "small", "small"),
    });
    const look = { lookColor: "[#ffffff]", lookBackground: "[#000000]", lookHoverColor: GREY };
    const found = findings(testNode("Section", "s", { ...look, content: [held] }), theme);
    expect(found.map(({ values }) => values?.device)).toEqual(["tablets"]);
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

  it("are none for what no chosen colour reaches, as on most sites", () => {
    const pieces = (look: Look) => {
      const site = testSite([section(look), section({}, {}, "<p>Shut on Mondays</p>")]);
      return [...ruleSteps(contrastRule, { site, catalogue: CATALOGUE })].length;
    };
    expect(pieces({})).toBe(0);
    // The colour's own field, its section and the text in it, and nothing of the other section.
    expect(pieces({ lookBackground: "neutral/80" })).toBe(3);
  });
});

describe("each device, against the site with that device's values alone", () => {
  const gradient = { lookGradientFrom: "base-100", lookGradientTo: "neutral" };
  const SECTIONS: readonly Look[] = [
    { lookBackground: "neutral" },
    { lookBackground: perDevice("theme", "neutral") },
    { lookBackground: perDevice("neutral", "base-100") },
    { lookBackground: perDevice("primary/20", undefined, "neutral") },
    { lookBackground: perDevice("base-200", "neutral/80", "accent") },
    { ...gradient, lookGradientDirection: perDevice("none", "toRight") },
    { lookHoverColor: perDevice("theme", "neutral") },
    { lookHoverColor: perDevice("theme", "neutral", "accent") },
    { lookBackground: perDevice("theme", "neutral"), colors: "inverse" },
  ];
  const COLOURS: readonly Look[] = [
    {},
    { lookColor: "base-content" },
    { lookColor: perDevice("base-content", "[#ffffff]") },
    { lookColor: perDevice("[#777777]", "base-content", "[#bbbbbb]") },
  ];
  const ITEMS: readonly Look[] = [
    {},
    { lookBackground: "secondary/20" },
    { lookBackground: perDevice("theme", "base-200/50", "accent/20") },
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
      isHovered: values?.how === "hovered",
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
              // A phone has no pointer, so it never shows a colour for when hovered.
              faults(onlyOn(node, device), theme).filter(
                ({ isHovered }) => device !== "mobile" || !isHovered,
              ),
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
