import { basename } from "node:path";
import { AA_TEXT, type Srgb, srgbContrast } from "@webforge/themes";
import { TEXT_THERE_SITES } from "./sites/text-there.js";
import { expect, openSite, test } from "./test.js";
import { readTexts } from "./text-reader.js";

// The one answer to what is behind a text and what colour it is there (#3026), against what the
// browser draws: every kind that writes a text, on every kind of ground, in the page's colours and
// Reversed, as an odd section and an even one. The Edit panel's warnings and Site Check's findings
// are measured on that answer, so a kind that draws itself on something it doesn't say fails here.

/** The kinds that must be read, so the check can't pass by finding none: a new one joins by itself. */
const KINDS = [
  "AccordionItem",
  "AnnouncementBar",
  "CallToAction",
  "Faq",
  "FaqItem",
  "Feature",
  "Footer",
  "Heading",
  "Header",
  "Hero",
  "ListItem",
  "PricingPlan",
  "Stat",
  "Step",
  "Tab",
  "TableRow",
  "TeamMember",
  "Testimonial",
  "Text",
] as const;

/**
 * The grounds on which some text can't be read today, in each theme: what #3017 puts right. One that
 * isn't here fails, and so does one here that reads.
 */
const HARD_TO_READ: Readonly<Record<string, readonly string[]>> = {};

/** The most two colours may differ by, a channel, for rounding to a screen's steps. */
const CLOSE = 2;
/** A colour the browser drew, a channel from 0 to 255. */
const channels = ({ r, g, b }: Srgb) => [r, g, b].map((each) => Math.round(each * 255));
const close = (drawn: Srgb, said: string) =>
  channels(drawn).every(
    (each, at) => Math.abs(each - Number.parseInt(said.slice(1 + at * 2, 3 + at * 2), 16)) <= CLOSE,
  );
const shown = (drawn: Srgb) =>
  `#${channels(drawn)
    .map((each) => each.toString(16).padStart(2, "0"))
    .join("")}`;

for (const site of TEXT_THERE_SITES) {
  test(`says of every text what the page draws it on, and in what colour, in ${basename(site.dir)} (#3026)`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "export-chromium", "the answer's the same in each browser");
    test.slow();
    await openSite(page, site, "index.html");
    const { drawn } = await readTexts(page, [], { everywhere: true });
    const read = new Map<string, (typeof drawn)[number][]>();
    for (const each of drawn) {
      const [word] = /^Word\d+$/.exec(each.words) ?? [];
      if (word !== undefined) read.set(word, [...(read.get(word) ?? []), each]);
    }

    const wrong: string[] = [];
    const kinds = new Set<string>();
    let onKnown = 0;
    const hard = new Set<string>();
    for (const { word, kind, ground: on, where, behind, ink } of site.said()) {
      const found = read.get(word);
      // A field its layout leaves out.
      if (found === undefined) continue;
      kinds.add(kind);
      const inks = found.filter((each) => !close(each.colour, ink));
      if (inks[0] !== undefined) {
        wrong.push(`${kind}'s text is ${shown(inks[0].colour)}, not ${ink}: ${where}`);
      }
      if (behind === null) continue;
      onKnown += 1;
      if (found.some(({ colour, ground }) => srgbContrast(colour, ground) < AA_TEXT)) hard.add(on);
      const missed = [
        ...found.filter(({ ground }) => !behind.some((each) => close(ground, each))),
        ...behind.filter((each) => !found.some(({ ground }) => close(ground, each))),
      ];
      if (missed.length > 0) {
        const drawnOn = found.map(({ ground }) => shown(ground)).join(" and ");
        wrong.push(`${kind} is on ${drawnOn}, not ${behind.join(" and ")}: ${where}`);
      }
    }

    expect(wrong).toEqual([]);
    expect([...hard].sort()).toEqual(HARD_TO_READ[basename(site.dir)] ?? []);
    expect([...kinds]).toEqual(expect.arrayContaining([...KINDS]));
    expect(onKnown).toBeGreaterThan(2000);
  });
}
