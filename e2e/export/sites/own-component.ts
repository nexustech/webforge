import { join } from "node:path";
import { expect } from "@playwright/test";
import { type NodeDoc, ownDrawingKey } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { blackPng, sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

const CARD = testComponent("photocard0000000", {
  label: "Photo card",
  place: "section",
  fields: {
    title: { kind: "text", label: "Title" },
    blurb: { kind: "richtext", label: "Text" },
    photo: { kind: "media", label: "Picture" },
    more: { kind: "link", label: "Link" },
  },
  defaults: { title: "Our bread", blurb: "" },
});

/** A list of people, each with a picture, a link and a text of its own (#2942). */
const TEAM = testComponent("teamcards0000000", {
  label: "Team cards",
  place: "section",
  fields: {
    members: {
      kind: "list",
      label: "Members",
      itemLabel: "Member",
      fields: {
        name: { kind: "text", label: "Name" },
        photo: { kind: "media", label: "Picture" },
        more: { kind: "link", label: "Link" },
        bio: { kind: "richtext", label: "Text" },
      },
      defaults: {},
    },
  },
  defaults: {},
});

const MEMBERS = [
  {
    // An id a file made by hand may have, which its places' names have to hold.
    id: "rosa's/1",
    name: "Rosa",
    photo: { mediaId: "photo", alt: "Rosa kneading" },
    more: { kind: "page", pageId: "about" },
    bio: "<p>Up at <strong>four</strong></p>",
  },
  {
    id: "tom",
    name: "Tom",
    photo: { mediaId: "portrait", alt: "Tom icing" },
    more: { kind: "url", href: "#first" },
    bio: "<p>Makes the cakes</p>",
  },
];
const TEAM_NODE = testNode(TEAM.type, "team", { members: MEMBERS });

/** What the hidden view gives for {@link TEAM_NODE}: a place for each value of each item. */
const TEAM_DRAWING = {
  html: `<ul class="grid gap-4 p-4 sm:grid-cols-2">${MEMBERS.map(({ id, name }) => {
    const place = `members/${encodeURIComponent(id)}`;
    return `<li><img data-wf-field="${place}/photo" class="h-40 w-full object-cover"><h3>${name}</h3><div data-wf-field="${place}/bio"></div><a data-wf-field="${place}/more" class="link">About ${name}</a></li>`;
  }).join("")}</ul>`,
};

/** What the hidden view gives for a card titled `title`, with hostile markup a page mustn't run. */
const drawingOf = (title: string) => ({
  html: `<div class="relative p-4 text-primary">
    <img data-wf-field="photo" class="h-40 w-full object-cover" sizes="50vw">
    <h2 id="title" class="text-4xl">${title}</h2>
    <svg viewBox="0 0 10 10" width="40" height="40" aria-hidden="true"><defs><linearGradient id="fade"><stop offset="0" stop-color="red"></stop></linearGradient></defs><rect width="10" height="10" fill="url(#fade)"></rect></svg>
    <div data-wf-field="blurb"></div>
    <a data-wf-field="more" class="btn">Read more</a>
    <p class="absolute -left-[1000px] top-0">Far off</p>
    <img alt="" srcset="https://example.com/a.png 2x" src="https://example.com/a.png" onerror="document.title='run'">
    <script>document.title = "run";</script>
  </div>`,
});

const card = (id: string, props: Readonly<Record<string, unknown>>): NodeDoc =>
  testNode(CARD.type, id, props);

const CARDS: readonly NodeDoc[] = [
  card("first", {
    title: "First",
    blurb: "<p>Open <strong>today</strong></p>",
    photo: { mediaId: "photo", alt: "Rosa at the counter" },
    more: { kind: "page", pageId: "about" },
  }),
  card("second", {
    title: "Second",
    blurb: "<p>Closed on Monday</p>",
    photo: { mediaId: "photo", alt: "The shop" },
    more: { kind: "url", href: "#first" },
  }),
];

/** A short page of a striped theme: every second section is one of the site's own. */
const SHORT = {
  content: [
    testNode("TextSection", "story", { title: "Our story", text: "<p>Since 1998.</p>" }),
    card("banner", { title: "Banner" }),
    testNode("TextSection", "place", { title: "Our place", text: "<p>By the sea.</p>" }),
    card("order", { title: "Order" }),
  ],
  drawings: {
    [ownDrawingKey(CARD, { title: "Banner" })]: { html: '<h1 class="p-4 text-4xl">Banner</h1>' },
    // Its link is empty, so the component was given none.
    [ownDrawingKey(CARD, { title: "Order" })]: {
      html: '<div class="p-4"><h2>Order</h2><a class="btn">Order now</a><a class="link">Our menu</a></div>',
    },
  },
};

/**
 * A page with two of a component of the site's own, each with a picture, a text and a link of its
 * own (C5, #2163), one that can't be drawn, and one whose list's items have theirs (#2942). What they drew is written here, as the app's hidden
 * view would send it: `app/own-component-canvas.spec.ts` exports one the app drew. In `short/`, {@link SHORT}.
 */
export const OWN_COMPONENT_SITE: FixtureSite = {
  title: "export a page with components of the site's own (C5)",
  dir: siteDir("own-component"),
  async build(dir) {
    const { id, type, contract, descriptor } = CARD;
    const sample = sampleSite();
    const [home, ...others] = sample.pages;
    if (home === undefined) throw new Error("The fixture site has no home");
    const broken = card("broken", { title: "Broken" });
    const drawings = Object.fromEntries(
      CARDS.map(({ props }) => [ownDrawingKey(CARD, props), drawingOf(String(props.title))]),
    );
    const pages = await exportThroughPipeline(
      {
        ...sample,
        media: [
          { id: "photo", name: "photo", mimeType: "image/png", data: blackPng(1200, 800) },
          { id: "portrait", name: "portrait", mimeType: "image/png", data: blackPng(600, 900) },
        ],
        documents: [],
        components: {
          [id]: { id, type, contract, descriptor },
          [TEAM.id]: {
            id: TEAM.id,
            type: TEAM.type,
            contract: TEAM.contract,
            descriptor: TEAM.descriptor,
          },
        },
        drawings: {
          ...drawings,
          [ownDrawingKey(CARD, broken.props)]: { html: "<li>Broken</li>" },
          [ownDrawingKey(TEAM, TEAM_NODE.props)]: TEAM_DRAWING,
        },
        pages: [
          { ...home, doc: { root: { props: {} }, content: [...CARDS, broken, TEAM_NODE] } },
          ...others,
        ],
      },
      dir,
    );
    expect(pages).toEqual(expect.arrayContaining(["index.html", "about.html"]));
    const { sections } = sample.theme;
    await exportThroughPipeline(
      {
        ...sample,
        theme: { ...sample.theme, sections: { ...sections, rhythm: "alternating" } },
        components: { [id]: { id, type, contract, descriptor } },
        drawings: SHORT.drawings,
        pages: [{ ...home, doc: { root: { props: {} }, content: SHORT.content } }, ...others],
      },
      join(dir, "short"),
    );
  },
};
