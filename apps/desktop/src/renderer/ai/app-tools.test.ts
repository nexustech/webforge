import {
  type ImageMeta,
  type MediaId,
  type SiteDoc,
  type StoredComponent,
  shortHash,
} from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { catalogueOf } from "@webforge/site-components";
import { CATALOGUE, type Catalogue, catalogueWith } from "@webforge/site-components/catalogue-data";
import { EXTRA_ENQUIRY_TYPE, extraLibrary } from "@webforge/site-components/testing";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { starterSite } from "../../shared/starter-site.js";
import { createOwnDrawings } from "../editor/own-drawings.js";
import { sessionWith } from "../testing/fixtures.js";
import { createAppTools, openPreviewFor, PREVIEW_AGAIN_MS } from "./app-tools.js";
import { createStages } from "./stages.js";

/** The address a preview opened at: on this computer, with its secret base. */
const PAGE_ADDRESS = "http://127.0.0.1:54321/a1b2c3d4/index.html";

/** Text that must never reach an AI app from Site Check: a file name, which a finding carries. */
const MARKER = "zz-marker-4-9";

/** The starter site with an image placed without alt text, its file named with {@link MARKER}. */
function siteWithBareImage(): SiteDoc {
  const site = starterSite();
  const image: ImageMeta = {
    id: "bare" as MediaId,
    hash: "a".repeat(64),
    name: "Shop",
    fileName: `${MARKER}.jpg`,
    kind: "image",
    mimeType: "image/jpeg",
    width: 10,
    height: 10,
    alt: "",
  };
  site.media = { [image.id]: image };
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  home.doc.content.push({
    type: "Section",
    props: {
      id: "s",
      content: [{ type: "Image", props: { id: "pic", image: { mediaId: "bare" } } }],
    },
  });
  return site;
}

/** A picture's pixels (RGBA): three red ones, one blue, and one see-through, as a logo's background. */
const PIXELS = [
  ...[200, 30, 30, 255],
  ...[200, 30, 30, 255],
  ...[200, 30, 30, 255],
  ...[20, 40, 200, 255],
  ...[255, 255, 255, 0],
];

/** For a test that reads no picture. */
const NO_PIXELS = async (): Promise<ArrayLike<number>> => {
  throw new Error("Not read in this test");
};

function setUp(site = siteWithBareImage()) {
  let time = 0;
  const openPreview = vi.fn(async (): Promise<string | null> => PAGE_ADDRESS);
  const readPixels = vi.fn(async (_item: ImageMeta): Promise<ArrayLike<number>> => PIXELS);
  const tools = createAppTools({
    site: () => site,
    drawings: { catalogueOf: () => CATALOGUE },
    allowListConfirmed: () => false,
    ignored: () => [],
    openPreview,
    readPixels,
    now: () => time,
  });
  return {
    site,
    tools,
    openPreview,
    readPixels,
    later: (ms: number) => {
      time += ms;
    },
  };
}

describe("the window's own AI tools (4.9)", () => {
  it("checks a held reply's draft, by its stage, and the site for any other request (5.18)", () => {
    const draft = siteWithBareImage();
    const site = starterSite();
    const asked: (string | undefined)[] = [];
    const tools = createAppTools({
      site: (stage) => {
        asked.push(stage);
        return stage === "stage-1" ? draft : site;
      },
      drawings: { catalogueOf: () => CATALOGUE },
      allowListConfirmed: () => false,
      ignored: () => [],
      openPreview: async () => null,
      readPixels: NO_PIXELS,
    });
    const rules = (answer: ReturnType<typeof tools.runSiteCheck>) =>
      answer.status === "done" && "data" in answer
        ? (answer.data as { found: { rule: string }[] }).found.map((each) => each.rule)
        : [];

    expect(rules(tools.runSiteCheck({ stage: "stage-1" }))).toContain("altText");
    expect(rules(tools.runSiteCheck())).not.toContain("altText");
    expect(asked).toEqual(["stage-1", undefined]);
  });

  it("runs Site Check, with each finding's place by id and its facts, never its text", () => {
    const { site, tools } = setUp();

    const answer = tools.runSiteCheck();

    expect(answer).toMatchObject({ status: "done", data: { mode: "export" } });
    const data = answer?.status === "done" && "data" in answer ? answer.data : undefined;
    const found = (data as { found: { rule: string; title: string; places: unknown[] }[] }).found;
    expect(found.find((each) => each.rule === "altText")).toEqual({
      rule: "altText",
      title: expect.any(String),
      level: "should",
      places: [{ kind: "element", on: site.homePageId, nodeId: "pic" }],
      // The Media item it shows, by id; never its file name (#1253).
      facts: [{ mediaId: "bare" }],
    });
    expect(JSON.stringify(answer)).not.toContain(MARKER);
  });

  it("says which elements and fields the examples to check are in, never what they say (#3068)", () => {
    const site = siteWithBareImage();
    const plan = (id: string) => ({
      type: "PricingPlan",
      props: { id, price: `£45 ${MARKER}`, examples: { price: true as const } },
    });
    site.pages[site.homePageId]?.doc.content.push({
      type: "Pricing",
      props: { id: "prices", title: MARKER, items: [plan("one"), plan("two")] },
    });
    const { tools } = setUp(site);

    const answer = tools.runSiteCheck();
    const data = answer?.status === "done" && "data" in answer ? answer.data : undefined;
    const { found } = data as { found: { rule: string; places: unknown[]; examples?: unknown }[] };
    const rule = found.find((each) => each.rule === "sampleDetails");
    expect(rule?.places).toEqual([{ kind: "element", on: site.homePageId, nodeId: "prices" }]);
    expect(rule?.examples).toEqual([
      [
        { nodeId: "one", marks: ["price"] },
        { nodeId: "two", marks: ["price"] },
      ],
    ]);
    // No other rule has any.
    expect(found.filter((each) => each.examples !== undefined)).toEqual([rule]);
    expect(JSON.stringify(answer)).not.toContain(MARKER);
  });

  it("says which colours a theme contrast finding is about, and its ratios (#1253)", () => {
    const site = siteWithBareImage();
    // Text nearly the page's own colour: hard to read on every surface.
    site.theme = {
      ...site.theme,
      colors: { ...site.theme.colors, "base-content": { l: 0.93, c: 0, h: 0 } },
    };
    // A page named with the marker: its title is never a fact.
    const home = site.pages[site.homePageId];
    if (home !== undefined) home.title = MARKER;
    const { tools } = setUp(site);

    const answer = tools.runSiteCheck();
    const data = answer?.status === "done" && "data" in answer ? answer.data : undefined;
    const found = (
      data as {
        found: { rule: string; places: { kind: string }[]; facts?: Record<string, unknown>[] }[];
      }
    ).found;
    const contrast = found.find((each) => each.rule === "contrast");

    expect(contrast?.places).toContainEqual({ kind: "theme", setting: "colors.base-content" });
    const atTheme = contrast?.places.flatMap((place, at) =>
      place.kind === "theme" ? [contrast.facts?.[at]] : [],
    );
    expect(atTheme).toContainEqual({
      palette: "colors",
      background: "base-100",
      foreground: "base-content",
      ratio: expect.any(Number),
      required: 4.5,
    });
    for (const facts of atTheme ?? []) {
      expect(facts?.ratio as number).toBeLessThan(facts?.required as number);
    }
    // Facts are numbers and listed names: never the site's own text.
    expect(JSON.stringify(answer)).not.toContain(MARKER);
  });

  it("says which devices and which of a section's texts a contrast finding is about (#3031)", () => {
    const site = siteWithBareImage();
    site.pages[site.homePageId]?.doc.content.push({
      type: "TextSection",
      props: {
        id: "story",
        title: MARKER,
        text: "",
        lookTitleColor: "[#ffffff]",
        lookBackground: "[#000000]",
        lookHoverColor: { $responsive: { desktop: "[#111111]", tablet: "[#eeeeee]" } },
      },
    });
    const answer = setUp(site).tools.runSiteCheck();
    const data = answer?.status === "done" && "data" in answer ? answer.data : undefined;
    const { found } = data as { found: { rule: string; places: object[]; facts?: object[] }[] };
    const contrast = found.find((each) => each.rule === "contrast");
    const at = contrast?.places.findIndex((place) => "nodeId" in place && place.nodeId === "story");
    expect(contrast?.places[at ?? -1]).toMatchObject({ devices: ["tablet"] });
    expect(contrast?.facts?.[at ?? -1]).toMatchObject({
      how: "hovered",
      part: "title",
      device: "tablets",
    });
    expect(JSON.stringify(answer)).not.toContain(MARKER);
  });

  it("counts Netlify Forms as able to send once the site has a Netlify destination (4.2)", () => {
    const site = starterSite();
    site.settings.forms.service = { kind: "netlify" };
    site.pages[site.homePageId]?.doc.content.push({ type: "ContactForm", props: { id: "c" } });
    const rules = (onNetlify: boolean) => {
      const answer = createAppTools({
        site: () => site,
        drawings: { catalogueOf: () => CATALOGUE },
        allowListConfirmed: () => false,
        ignored: () => [],
        openPreview: async () => null,
        readPixels: NO_PIXELS,
        onNetlify: () => onNetlify,
      }).runSiteCheck();
      const data = answer?.status === "done" && "data" in answer ? answer.data : undefined;
      return (data as { found: { rule: string }[] }).found.map(({ rule }) => rule);
    };

    expect(rules(false)).toContain("forms");
    expect(rules(true)).not.toContain("forms");
  });

  it("says why a form can't send, and whether its address is its own (#1637)", () => {
    const site = starterSite();
    site.pages[site.homePageId]?.doc.content.push(
      testNode("ContactForm", "c"),
      testNode("Hero", "h", { under: "signup" }),
    );
    const said = JSON.stringify(setUp(site).tools.runSiteCheck());

    expect(said).toContain('{"reason":"noService","form":"service"}');
    expect(said).toContain('{"reason":"noAddress","form":"signup"}');
  });

  it("checks with the site's own list of components (#2158)", () => {
    const site = starterSite();
    site.pages[site.homePageId]?.doc.content.push({
      type: "Section",
      props: { id: "s", content: [{ type: EXTRA_ENQUIRY_TYPE, props: { id: "e" } }] },
    });
    const rules = (catalogue: Catalogue) => {
      const answer = createAppTools({
        site: () => site,
        drawings: { catalogueOf: () => catalogue },
        allowListConfirmed: () => false,
        ignored: () => [],
        openPreview: async () => null,
        readPixels: NO_PIXELS,
      }).runSiteCheck();
      const data = answer?.status === "done" && "data" in answer ? answer.data : undefined;
      return (data as { found: { rule: string }[] }).found.map(({ rule }) => rule);
    };

    // It takes messages: a privacy page is asked for only by the list that knows it.
    expect(rules(CATALOGUE)).not.toContain("privacyPage");
    expect(rules(catalogueOf(extraLibrary))).toContain("privacyPage");
  });

  it("says why an item is left out of the website, and never its name (#2937)", () => {
    const own = testComponent("pricecard0000000", { label: "Secret plans" });
    const site = starterSite();
    site.pages[site.homePageId]?.doc.content.push(testNode(own.type, "prices"));
    const answer = createAppTools({
      site: () => site,
      drawings: {
        catalogueOf: () => catalogueWith([own], () => () => ({ problem: "loose-in-table" })),
      },
      allowListConfirmed: () => false,
      ignored: () => [],
      openPreview: async () => null,
      readPixels: NO_PIXELS,
    }).runSiteCheck();
    const said = JSON.stringify(answer);

    expect(said).toContain('"rule":"leftOut"');
    expect(said).toContain('"leftOut":"loose-in-table"');
    expect(said).not.toContain("Secret plans");
  });

  it("leaves out what the person ignored, as their Site Check does", () => {
    const site = siteWithBareImage();
    const ignored = createAppTools({
      site: () => site,
      drawings: { catalogueOf: () => CATALOGUE },
      allowListConfirmed: () => false,
      ignored: () => [`altText:${site.homePageId}/pic/image`],
      openPreview: async () => null,
      readPixels: NO_PIXELS,
    }).runSiteCheck();

    expect(JSON.stringify(ignored)).not.toContain('"altText"');
  });

  it("opens the Preview, once in a few seconds, never the phone's, with its page's address", async () => {
    const { tools, openPreview, later } = setUp();
    const open = () => tools.openPreview();

    // The page's address on this computer, for the app to look at its work (#1255).
    expect(await open()).toEqual({
      status: "done",
      data: { opened: true, address: PAGE_ADDRESS },
    });
    expect(await open()).toMatchObject({ status: "done", data: { opened: false } });
    later(PREVIEW_AGAIN_MS);
    // One that doesn't open says so, with no address.
    openPreview.mockResolvedValueOnce(null);
    expect(await open()).toEqual({
      status: "done",
      data: { opened: false, reason: "The preview didn't open." },
    });
    expect(openPreview).toHaveBeenCalledTimes(2);
  });
});

describe("a picture's main colours for an AI app (#1373)", () => {
  it("gives a Media picture's main colours, commonest first, reading each picture once", async () => {
    const { tools, readPixels } = setUp();
    const ask = (input: unknown) =>
      tools.pictureColours({ kind: "query", name: "pictureColours", input });

    const answer = await ask({ mediaId: "bare" });
    expect(answer.status).toBe("done");
    const data =
      "data" in answer
        ? (answer.data as { colours: { hex: string; share: number; oklch: string }[] })
        : undefined;
    expect(data?.colours.map(({ share }) => share)).toEqual([0.75, 0.25]);
    expect(data?.colours[0]?.oklch).toMatch(/^oklch\(/);
    expect(data?.colours[0]?.hex).toMatch(/^#[0-9a-f]{6}$/);
    // The see-through pixel is left out: nothing white.
    expect(data?.colours.some(({ hex }) => hex === "#ffffff")).toBe(false);

    expect(await ask({ mediaId: "bare" })).toEqual(answer);
    expect(readPixels).toHaveBeenCalledOnce();
  });

  it("says what's wrong with an id that isn't a picture, or one it can't read", async () => {
    const site = siteWithBareImage();
    site.media["doc" as MediaId] = {
      id: "doc" as MediaId,
      hash: "b".repeat(64),
      name: "menu",
      fileName: "menu.pdf",
      kind: "file",
      mimeType: "application/pdf",
    };
    const { tools, readPixels } = setUp(site);
    const ask = (input: unknown) =>
      tools.pictureColours({ kind: "query", name: "pictureColours", input });

    expect((await ask({ mediaId: "none" })).status).toBe("not-found");
    expect((await ask({ mediaId: "constructor" })).status).toBe("not-found");
    expect((await ask({ mediaId: "doc" })).status).toBe("invalid");
    expect((await ask({})).status).toBe("invalid");
    // In the app's words, never the window's form words (#1369, #1384).
    z.config({ customError: (issue) => (issue.input === undefined ? "Fill this in." : undefined) });
    try {
      const missing = await ask({});
      const message = "message" in missing ? missing.message : undefined;
      expect(message).toContain("Missing: give a value here (expected string)");
      expect(message).not.toContain("Fill this in.");
    } finally {
      z.config({ customError: undefined });
    }
    readPixels.mockRejectedValueOnce(new Error("The image didn't load"));
    expect((await ask({ mediaId: "bare" })).status).toBe("refused");
    // One that couldn't be read is read again next time.
    expect((await ask({ mediaId: "bare" })).status).toBe("done");
  });
});

describe("openPreviewFor (#1255)", () => {
  it("asks for the next address before the command runs, and tells main when it can't run", async () => {
    const order: string[] = [];
    let tell: (address: string | null) => void = () => undefined;
    const preview = (runs: boolean) => ({
      next: () => {
        order.push("next");
        return new Promise<string | null>((resolve) => {
          tell = resolve;
        });
      },
      run: () => {
        order.push("run");
        return runs;
      },
      cancel: vi.fn(async () => {
        tell(null);
        return null;
      }),
    });

    const ran = preview(true);
    const opened = openPreviewFor(ran);
    expect(order).toEqual(["next", "run"]);
    tell(PAGE_ADDRESS);
    expect(await opened).toBe(PAGE_ADDRESS);
    expect(ran.cancel).not.toHaveBeenCalled();

    // A command that can't run now: main's waiter is told at once that none follows.
    const disabled = preview(false);
    expect(await openPreviewFor(disabled)).toBeNull();
    expect(disabled.cancel).toHaveBeenCalledOnce();
  });
});

describe("Site Check of a held reply with a component of the site's own (#2169)", () => {
  /** The tools, and a held reply's commands, as the window joins them, over a site with `own`. */
  function held(own: readonly StoredComponent[], next: StoredComponent) {
    const site = structuredClone(starterSite());
    for (const each of own) site.components[each.id] = each;
    const session = sessionWith(site);
    const stages = createStages({
      history: session.history,
      mode: () => "design",
      published: () => false,
      checkComponent: async () => ({
        status: "passed",
        draft: { source: next.source, contract: next.contract, descriptor: next.descriptor },
        warnings: [],
      }),
      madeUp: session.madeUp,
      linksLeft: () => undefined,
    });
    const tools = createAppTools({
      site: (stage) =>
        (stage === undefined ? undefined : stages.site(stage)) ??
        session.history.document.getState(),
      drawings: createOwnDrawings({
        draw: () => new Promise(() => undefined),
        session,
        sessionId: () => "session",
        onTrusted: () => () => undefined,
        onSpoiled: () => () => undefined,
      }),
      allowListConfirmed: () => false,
      ignored: () => [],
      openPreview: async () => null,
      readPixels: NO_PIXELS,
    });
    const run = async (name: string, input: object) => {
      const result = await stages.answer({
        kind: "command",
        name,
        input,
        app: "Assistant",
        stage: "stage-1",
      });
      if (result.status !== "done" || !("id" in result)) throw new Error(JSON.stringify(result));
      return result.id;
    };
    return {
      location: { kind: "page", pageId: site.homePageId },
      run,
      said: () => JSON.stringify(tools.runSiteCheck({ stage: "stage-1" })),
    };
  }
  const card = testComponent("pricecard0000000", {
    label: "Price card",
    place: "section",
    defaults: { text: "£30 a cut" },
  });

  it("knows a section the reply made, and lists the examples in it", async () => {
    const { run, said, location } = held([], card);
    const type = await run("createComponent", { source: card.source });
    const id = await run("addNode", { location, type, values: {} });
    expect(said()).not.toContain('"leftOut"');
    expect(said()).toContain(JSON.stringify([{ nodeId: id, marks: ["text"] }]).slice(1, -1));
  });

  it("reads one the reply changed by its new fields", async () => {
    const changed = testComponent("pricecard0000000", {
      label: "Price card",
      place: "section",
      fields: { offer: { kind: "text", label: "Offer" } },
      defaults: { offer: "£25 on Mondays" },
    });
    const next = { ...changed, source: `${card.source} // changed` };
    const { run, said, location } = held([card], next);
    const id = await run("addNode", { location, type: card.type, values: {} });
    await run("changeComponent", {
      type: card.type,
      codeVersion: shortHash(card.source),
      source: next.source,
    });
    expect(said()).toContain(JSON.stringify([{ nodeId: id, marks: ["offer"] }]).slice(1, -1));
  });
});
