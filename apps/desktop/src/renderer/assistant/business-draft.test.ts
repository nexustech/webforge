// @vitest-environment happy-dom
import { findNode, insertPage, newId, type SiteDoc } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { describe, expect, it } from "vitest";
import { DRAFT_WRITTEN_MAX } from "../../shared/ipc/assistant.js";
import { starterSite } from "../../shared/starter-site.js";
import { createEditorSession } from "../editor/editor-session.js";
import {
  businessRequest,
  businessTexts,
  draftExamples,
  keepBusinessWords,
} from "./business-draft.js";

/** The starter site with an About page: a heading, two paragraphs, and a hidden heading. */
function bakery(): SiteDoc {
  const about = newId("page");
  const draft = structuredClone(starterSite({ name: "Rise Bakery" }));
  insertPage(draft, about, "About");
  const page = draft.pages[about];
  if (page === undefined) throw new Error("No About page");
  draft.settings.general.businessType = "food";
  page.doc.content = [
    {
      type: "Section",
      props: {
        id: "story",
        content: [
          { type: "Heading", props: { id: "story-heading", text: "Our story" } },
          {
            type: "Text",
            props: { id: "story-text", text: "<p>Founded in 1990.</p><p>Still baking.</p>" },
          },
          { type: "Heading", props: { id: "draft-heading", text: "Not yet", hidden: true } },
        ],
      },
    },
  ];
  return draft;
}

describe("the quick start's business words (QS-7, #873)", () => {
  it("drafts the home page's texts, then About's, without hidden elements", () => {
    const site = bakery();
    const texts = businessTexts(site, siteLibrary);
    const heading = siteLibrary.components.Heading?.label;
    expect(texts.map((text) => [text.nodeId, text.sample])).toEqual([
      ["heading-1", expect.any(String)],
      ["text-1", expect.any(String)],
      ["story-heading", "Our story"],
      ["story-text", "Founded in 1990.\n\nStill baking."],
    ]);
    expect(texts[2]?.role).toBe(
      `About · ${heading} · ${siteLibrary.components.Heading?.fields.text?.label}`,
    );
  });

  it("leaves out a section's text while its switch is off: no visitor reads it (#1598)", () => {
    const samples = (showText: boolean) => {
      const site = bakery();
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("No home page");
      home.doc.content = [
        {
          type: "Testimonials",
          props: { id: "said", title: "Kind words", showText, text: "<p>Since 1990.</p>" },
        },
      ];
      return businessTexts(site, siteLibrary)
        .filter((text) => text.nodeId === "said")
        .map((text) => text.sample);
    };
    expect(samples(false)).toEqual(["Kind words"]);
    expect(samples(true)).toEqual(["Kind words", "Since 1990."]);
  });

  it("asks with the business and each text's role and sample, and nothing else of the site", () => {
    const site = bakery();
    const texts = businessTexts(site, siteLibrary);
    const request = businessRequest(site, "Sourdough in Leeds since 1990.", texts);
    expect(request).toEqual({
      kind: "business",
      language: "en",
      business: {
        name: "Rise Bakery",
        type: "Food and drink",
        about: "Sourdough in Leeds since 1990.",
      },
      texts: texts.map(({ role, sample }) => ({ role, sample })),
    });
  });

  it("tells a later part of the latest texts written, as many as a request takes (#3155)", () => {
    const site = bakery();
    const written = Array.from({ length: DRAFT_WRITTEN_MAX + 5 }, (_, index) => ({
      role: `Role ${index}`,
      text: `Words ${index}`,
      example: false,
    }));
    const request = businessRequest(site, "Bread.", businessTexts(site, siteLibrary), written);
    expect(request).toMatchObject({ kind: "business" });
    const sent = "written" in request ? (request.written ?? []) : [];
    expect(sent).toHaveLength(DRAFT_WRITTEN_MAX);
    expect(sent.at(-1)).toEqual({ role: "Role 204", text: "Words 204" });
  });

  it("keeps the words as one undo step, a paragraph each in rich text, an empty one unchanged", () => {
    const session = createEditorSession(() => siteLibrary, bakery());
    const site = session.history.document.getState();
    const texts = businessTexts(site, siteLibrary);
    keepBusinessWords(session, texts, [
      "Bread worth the walk",
      "",
      "How we started",
      "Two friends, one oven.\n\nNow a <b>shop</b> on Kirkgate.",
    ]);

    const kept = session.history.document.getState();
    const about = texts[2]?.pageId;
    const story = about === undefined ? [] : (kept.pages[about]?.doc.content ?? []);
    const [section] = story;
    expect(section?.props.content).toMatchObject([
      { props: { text: "How we started" } },
      {
        props: {
          text: "<p>Two friends, one oven.</p><p>Now a &lt;b&gt;shop&lt;/b&gt; on Kirkgate.</p>",
        },
      },
      { props: { text: "Not yet", hidden: true } },
    ]);
    // The text left empty keeps the template's.
    const before = site.pages[site.homePageId]?.doc.content[0]?.props.content;
    const home = kept.pages[kept.homePageId]?.doc.content[0]?.props.content;
    expect(home).toMatchObject([
      { props: { text: "Bread worth the walk" } },
      { props: { text: Array.isArray(before) ? before[1]?.props.text : undefined } },
    ]);
    expect(session.history.entries().map((entry) => entry.label)).toEqual([
      "AI (Assistant): Wrote the home and About pages' words",
    ]);
    session.history.undo();
    expect(session.history.document.getState()).toEqual(site);
  });

  it("keeps a draft that stopped part-way as one step too, which says it wrote some (#3155)", () => {
    const session = createEditorSession(() => siteLibrary, bakery());
    const site = session.history.document.getState();
    keepBusinessWords(session, businessTexts(site, siteLibrary), ["Bread worth the walk"]);
    expect(session.history.entries().map((entry) => entry.label)).toEqual([
      "AI (Assistant): Wrote some of the home and About pages' words",
    ]);
    const samples = businessTexts(session.history.document.getState(), siteLibrary);
    expect(samples.map(({ sample }) => sample)).toEqual([
      "Bread worth the walk",
      ...businessTexts(site, siteLibrary)
        .slice(1)
        .map(({ sample }) => sample),
    ]);
    session.history.undo();
    expect(session.history.document.getState()).toEqual(site);
  });
});

describe("a business draft's examples (#1228, WN-3)", () => {
  /** The words kept as the stand-in model drafted them, with its flags, and what was told. */
  function kept(drafted: string[], examples: boolean[], told: string, words = drafted) {
    const session = createEditorSession(() => siteLibrary, bakery());
    session.edit("props", "Phone", (draft) => {
      draft.settings.contact.phone = "0113 496 0000";
    });
    const texts = businessTexts(session.history.document.getState(), siteLibrary);
    keepBusinessWords(session, texts, words, { texts: drafted, examples, told });
    const site = session.history.document.getState();
    return (id: string) =>
      findNode(
        Object.values(site.pages).flatMap((page) => page.doc.content),
        (node) => node.props.id === id,
      )?.props.examples;
  }

  it("marks a text the model flagged, or that made a detail up, kept as drafted", () => {
    const marks = kept(
      ["Bread from £2", "Open from 7am, every day", "How we started", "Two friends, one oven."],
      [false, false, true, false],
      "A bakery on Kirkgate since 1990",
    );
    expect(marks("heading-1")).toEqual({ text: true });
    expect(marks("text-1")).toEqual({ text: true });
    expect(marks("story-heading")).toEqual({ text: true });
    expect(marks("story-text")).toBeUndefined();
  });

  it("leaves what the person told it, Site Settings' details and their own words unmarked", () => {
    const drafted = ["Call 0113 496 0000", "Open from 7am", "Since 1990", "Bread from £2"];
    const marks = kept(drafted, [false, false, false, true], "We open at 7am", [
      ...drafted.slice(0, 3),
      // Changed in review: the person's own.
      "Bread from £3",
    ]);
    expect(["heading-1", "text-1", "story-heading", "story-text"].map(marks)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it.each([
    // What's left of a Quote's starter text only asks for words; a testimonial's samples read as real.
    ["Quote", { quote: "<p>Old.</p>", name: "Old name", source: "" }, ["quote"]],
    ["Testimonial", { quote: "Old.", name: "Old name", role: "" }, ["name", "quote"]],
  ] as const)("marks a drafted %s, and lists it in the review (#1533)", (type, props, marks) => {
    const site = bakery();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("No home page");
    const said = { type, props: { id: "said", ...props } };
    home.doc.content = [
      type === "Quote"
        ? { type: "Section", props: { id: "around", content: [said] } }
        : { type: "Testimonials", props: { id: "around", title: "", items: [said] } },
    ];
    const session = createEditorSession(() => siteLibrary, site);
    const texts = businessTexts(site, siteLibrary).filter(({ nodeId }) => nodeId === "said");
    const drafted = texts.map(({ field }) => `Drafted ${field}`);
    const draft = { texts: drafted, examples: drafted.map(() => false), told: "" };
    expect(draftExamples(site, texts, draft, drafted)).toEqual(drafted.map(() => true));

    // The name changed in review: the person's own.
    const words = texts.map(({ field }, at) => (field === "name" ? "Sam" : (drafted[at] ?? "")));
    expect(draftExamples(site, texts, draft, words)).toEqual(
      texts.map(({ field }) => field !== "name"),
    );
    keepBusinessWords(session, texts, words, draft);
    const content = session.history.document.getState().pages[site.homePageId]?.doc.content ?? [];
    const kept = findNode(content, (node) => node.props.id === "said")?.props.examples ?? {};
    expect(Object.keys(kept).toSorted()).toEqual(marks);
  });

  it.each([
    ["testimonials", [true, true]],
    ["images", [false, false]],
  ] as const)(
    "marks a slide drafted in a Carousel's %s layout as it's shown (#3142)",
    (variant, marks) => {
      const site = bakery();
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("No home page");
      const slide = {
        type: "CarouselSlide",
        props: { id: "said", text: "Old.", name: "Old name" },
      };
      const carousel = { type: "Carousel", props: { id: "slides", variant, slides: [slide] } };
      home.doc.content = [{ type: "Section", props: { id: "around", content: [carousel] } }];
      const texts = businessTexts(site, siteLibrary).filter(({ nodeId }) => nodeId === "said");
      expect(texts.map(({ field }) => field)).toEqual(["text", "name"]);
      const drafted = ["Warm and kind", "A regular"];
      const draft = { texts: drafted, examples: [false, false], told: "" };
      expect(draftExamples(site, texts, draft, drafted)).toEqual(marks);
    },
  );

  it("lists and marks no text left empty, nor a Quote's starter words sent back (#1533)", () => {
    const site = bakery();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("No home page");
    const { quote, name } = siteLibrary.components.Quote?.defaults ?? {};
    const said = { type: "Quote", props: { id: "said", quote, name, source: "The Post" } };
    home.doc.content = [{ type: "Section", props: { id: "around", content: [said] } }];
    const session = createEditorSession(() => siteLibrary, site);
    const texts = businessTexts(site, siteLibrary).filter(({ nodeId }) => nodeId === "said");
    expect(texts.map(({ field }) => field)).toEqual(["quote", "name", "source"]);
    const listed = (drafted: string[], examples = [false, false, false]) =>
      draftExamples(site, texts, { texts: drafted, examples, told: "" }, drafted);
    const starters = texts.map(({ sample }) => sample);
    // Flagged or not, an empty box holds nothing to check.
    expect(listed([starters[0] ?? "", starters[1] ?? "", " "], [false, false, true])).toEqual([
      false,
      false,
      false,
    ]);
    expect(listed(["Best bread", starters[1] ?? "", "The Star"])).toEqual([true, false, true]);

    const drafted = [starters[0] ?? "", starters[1] ?? "", ""];
    keepBusinessWords(session, texts, drafted, {
      texts: drafted,
      examples: [false, false, false],
      told: "",
    });
    const content = session.history.document.getState().pages[site.homePageId]?.doc.content ?? [];
    expect(findNode(content, (node) => node.props.id === "said")?.props.examples).toBeUndefined();
  });

  /** The marks of three plans' prices, drafted as `prices` for a business that said `told`. */
  function pricesKept(prices: readonly string[], told: string) {
    const site = bakery();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("No home page");
    const plans = prices.map((_, index) => ({
      type: "PricingPlan",
      props: { id: `plan-${index}`, name: "", price: "£1", period: "", description: "" },
    }));
    home.doc.content = [{ type: "Pricing", props: { id: "pricing", title: "", items: plans } }];
    const session = createEditorSession(() => siteLibrary, site);
    const texts = businessTexts(site, siteLibrary);
    const isPrice = texts.map(({ field }) => field === "price");
    expect(texts.map(({ price }) => price)).toEqual(isPrice);
    const drafted = texts.map(({ nodeId, field }) =>
      field === "price" ? (prices[Number(nodeId.replace("plan-", ""))] ?? "") : "Bread",
    );
    const draft = { texts: drafted, examples: drafted.map(() => false), told };
    const listed = draftExamples(site, texts, draft, drafted).filter((_, index) => isPrice[index]);
    keepBusinessWords(session, texts, drafted, draft);
    const content = session.history.document.getState().pages[site.homePageId]?.doc.content ?? [];
    const marked = plans.map(
      ({ props: { id } }) =>
        findNode(content, (node) => node.props.id === id)?.props.examples !== undefined,
    );
    // The review lists what's marked.
    expect(listed).toEqual(marked);
    return marked;
  }

  it("takes what the person put in one text as given in the others, not what they left (#3155)", () => {
    const session = createEditorSession(() => siteLibrary, bakery());
    const site = session.history.document.getState();
    const texts = businessTexts(site, siteLibrary);
    const drafted = [
      "Loaves from £3, from 7am",
      "Our loaves start at £4",
      "Open from 7am",
      "Loaves at £3",
    ];
    const draft = { texts: drafted, examples: drafted.map(() => false), told: "A bakery." };
    expect(draftExamples(site, texts, draft, drafted)).toEqual([true, true, true, true]);
    // The price is theirs now; the time was the draft's, and so is the price they took out.
    const words = ["Loaves from £4, from 7am", ...drafted.slice(1)];
    expect(draftExamples(site, texts, draft, words)).toEqual([false, false, true, true]);
    keepBusinessWords(session, texts, words, draft);
    const kept = session.history.document.getState();
    const marked = texts.map(
      ({ pageId, nodeId }) =>
        findNode(kept.pages[pageId]?.doc.content ?? [], (node) => node.props.id === nodeId)?.props
          .examples !== undefined,
    );
    expect(marked).toEqual([false, false, true, true]);
  });

  it("compares a price as an amount with what the person said, whatever its form (#3069)", () => {
    expect(pricesKept(["£45.00", "4.50", "60 kr"], "A cut is 45, a coffee 4.50")).toEqual([
      false,
      false,
      true,
    ]);
    expect(pricesKept(["45", "£4.50"], "A salon at 45 High Street since 1990")).toEqual([
      false,
      true,
    ]);
  });
});
