// @vitest-environment happy-dom
import type { PageId } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { PAGE_RECIPES, siteFromTemplate } from "@webforge/templates";
import { readTemplates } from "@webforge/templates/node";
import { describe, expect, it } from "vitest";
import { DRAFT_TEXTS_MAX, type DraftRequest } from "../../shared/ipc/assistant.js";
import { starterSite } from "../../shared/starter-site.js";
import { type BusinessText, businessTexts, draftParts } from "./business-draft.js";
import {
  type BusinessProgress,
  isWritten,
  restOf,
  startProgress,
  withWord,
} from "./business-parts.js";

/** The most characters of sample a part holds, unless it's one text. */
const CHARACTERS_MAX = 900;

const charactersOf = (part: readonly { readonly sample: string }[]) =>
  part.reduce((sum, { sample }) => sum + sample.length, 0);

/** `count` texts of `length` characters each. */
const samples = (count: number, length = 5) =>
  Array.from({ length: count }, () => ({ sample: "x".repeat(length) }));

describe("a business draft's parts (#3155)", () => {
  /**
   * How many texts each template has to write, on separate pages and on one: so that a test of
   * them all can't pass by finding none. A template that changes changes its numbers.
   */
  const COUNTS: Readonly<Record<string, readonly [number, number]>> = {
    cafe: [44, 112],
    restaurant: [45, 102],
    salon: [42, 97],
    trades: [42, 103],
    repair: [52, 98],
    consultant: [34, 80],
    launch: [62, 93],
    photographer: [26, 62],
    shop: [46, 91],
    personal: [44, 59],
    blank: [4, 6],
  };

  describe.each(readTemplates().map((each) => [each.template.id, each] as const))(
    "%s",
    (id, { template, images }) => {
      const textsOf = (onePage: boolean, recipes: readonly string[] = []) =>
        businessTexts(
          siteFromTemplate(template, images, {
            name: "Rosa's",
            theme: template.site.theme,
            business: {},
            pages: { leaveOut: [], recipes: [...recipes], onePage },
          }),
          siteLibrary,
        );

      it("asks for every text once, in order, within a part's limits", () => {
        const recipes = PAGE_RECIPES.map((each) => each.id);
        for (const texts of [textsOf(false), textsOf(true), textsOf(true, recipes)]) {
          const parts = draftParts(texts);
          expect(parts.flat()).toEqual(texts);
          for (const part of parts) {
            expect(part.length).toBeLessThanOrEqual(DRAFT_TEXTS_MAX);
            if (part.length > 1) expect(charactersOf(part)).toBeLessThanOrEqual(CHARACTERS_MAX);
          }
        }
        // More of them with every recipe's page, so those were looked at.
        expect(textsOf(true, recipes).length).toBeGreaterThan(textsOf(true).length);
      });

      it("finds as many texts as the template has", () => {
        expect([textsOf(false).length, textsOf(true).length]).toEqual(COUNTS[id]);
      });
    },
  );

  it("splits them evenly, in the fewest parts", () => {
    const sizes = (count: number) => draftParts(samples(count)).map((part) => part.length);
    expect(sizes(40)).toEqual([40]);
    expect(sizes(42)).toEqual([21, 21]);
    expect(sizes(112)).toEqual([38, 38, 36]);
    expect(draftParts(samples(10, 100)).map(charactersOf)).toEqual([500, 500]);
    expect(draftParts([])).toEqual([]);
  });

  it("gives a text longer than a part a part of its own, wherever it is", () => {
    const long = { sample: "y".repeat(CHARACTERS_MAX + 1) };
    const [a, b, c, d] = samples(4);
    const texts = [a, b, c, d].map((each) => ({ ...(each as { sample: string }) }));
    for (const at of [0, 2, 4]) {
      const list = texts.toSpliced(at, 0, long);
      const parts = draftParts(list);
      expect(parts.flat(), `at ${at}`).toEqual(list);
      expect(
        parts.filter((part) => part.includes(long)),
        `at ${at}`,
      ).toEqual([[long]]);
    }
  });
});

describe("a business's words, a part after another (#3155)", () => {
  const TOLD = "Sourdough in Leeds since 1990.";
  const site = starterSite({ name: "Rise Bakery" });
  const TEXTS = Array.from(
    { length: 100 },
    (_, index): BusinessText => ({
      pageId: "home" as PageId,
      nodeId: `n${index}`,
      field: "text",
      rich: false,
      price: false,
      role: `Role ${index}`,
      sample: `Sample ${index}`,
    }),
  );

  type Business = Extract<DraftRequest, { kind: "business" }>;

  /** Every part asked from `from` answered in turn, `count` at most: the requests, and how far it got. */
  function written(from: BusinessProgress, count = Number.POSITIVE_INFINITY) {
    let progress = from;
    const asked: Business[] = [];
    let ask = restOf(
      () => site,
      from,
      (next) => {
        progress = next;
      },
    );
    while (ask !== undefined && asked.length < count) {
      const request = ask.request as Business;
      asked.push(request);
      const texts = request.texts.map(({ role }) => `${role}, written`);
      const examples = texts.map((_, index) => asked.length === 1 && index === 0);
      ask = ask.next?.({ status: "ok", texts, examples, costUsd: 0 });
    }
    return { progress, asked };
  }

  it("asks for each part once, a later one with what's written before it", () => {
    const { progress, asked } = written(startProgress(TEXTS, TOLD));
    expect(asked.map((each) => each.texts.length)).toEqual([34, 34, 32]);
    expect(asked.flatMap((each) => each.texts.map(({ role }) => role))).toEqual(
      TEXTS.map(({ role }) => role),
    );
    expect(asked[0]).not.toHaveProperty("written");
    expect(asked[1]?.written).toHaveLength(34);
    expect(asked[2]?.written).toHaveLength(68);
    expect(asked[2]?.written?.slice(0, 2)).toEqual([
      { role: "Role 0", text: "Role 0, written", example: true },
      { role: "Role 1", text: "Role 1, written" },
    ]);
    expect(asked.every((each) => each.business.about === TOLD)).toBe(true);
    expect(isWritten(progress)).toBe(true);
    expect(progress.words).toEqual(TEXTS.map(({ role }) => `${role}, written`));
    // The first part's flag, still on its text after the later parts.
    expect(progress.draft.examples.indexOf(true)).toBe(0);
  });

  it("tells a later part an example is still one with only a space added", () => {
    const { progress } = written(startProgress(TEXTS, TOLD), 1);
    const { asked } = written(withWord(progress, 0, "Role 0, written "), 1);
    expect(asked[0]?.written?.[0]).toEqual({
      role: "Role 0",
      text: "Role 0, written",
      example: true,
    });
  });

  it("asks only for what's missing after a stop, with the person's own corrections", () => {
    const { progress } = written(startProgress(TEXTS, TOLD), 1);
    expect(progress.words).toHaveLength(34);
    expect(isWritten(progress)).toBe(false);
    const changed = withWord(withWord(progress, 0, "Rise and shine"), 1, " ");
    const rest = written(changed);
    expect(rest.asked.map((each) => each.texts.length)).toEqual([34, 32]);
    // Corrected, it's the person's and no example; emptied, it isn't sent.
    expect(rest.asked[0]?.written?.slice(0, 2)).toEqual([
      { role: "Role 0", text: "Rise and shine" },
      { role: "Role 2", text: "Role 2, written" },
    ]);
    expect(rest.progress.words.slice(0, 2)).toEqual(["Rise and shine", " "]);
    expect(rest.progress.draft.texts[0]).toBe("Role 0, written");
    expect(isWritten(rest.progress)).toBe(true);
  });
});
