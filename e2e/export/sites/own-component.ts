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

/** Two cards, each with a picture of its own, for {@link largerDrawing}. */
const LARGER: readonly NodeDoc[] = [
  card("shop", {
    title: "The shop",
    photo: { mediaId: "photo", alt: "Our shop" },
    more: { kind: "page", pageId: "about" },
  }),
  card("baker", {
    title: "The baker",
    photo: { mediaId: "portrait", alt: "Rosa" },
    more: { kind: "page", pageId: "about" },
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

const LARGER_PICTURE = '<img data-wf-field="photo" data-wf-behaviour="lightbox" sizes="50vw"';

/** What a card titled `title` drew with a picture that opens larger, and what mustn't work (#2164). */
const largerDrawing = (title: string) => ({
  html: `<div class="p-4">
    <h2>${title}</h2>
    <figure class="flex flex-col">${
      title === "The baker"
        ? `<div class="relative h-40 overflow-hidden">${LARGER_PICTURE} class="absolute inset-0 h-full w-full object-cover"></div>`
        : `${LARGER_PICTURE} class="h-40 w-full object-cover">`
    }<figcaption>${title}, in 1998</figcaption></figure>
    <a data-wf-field="more" class="card"><img data-wf-field="photo" data-wf-behaviour="lightbox" class="h-12 w-12"></a>
    <img data-wf-field="photo" class="plain h-40 w-full object-cover" sizes="50vw">
    <button type="submit" class="btn" onclick="document.title='run'">Order now</button>
    <a href="mailto:rosa@example.com" data-wf-lightbox-item="">Write to us</a>
    <div data-wf-enlarge="" data-wf-consent="" role="region">Hand-written</div>
  </div>`,
});

const MOVING = [
  ...["Plain", "Own arrows", "Tabs", "Arrows on hover", "Styled tabs"].map((title) =>
    card(title.replaceAll(" ", ""), { title, more: { kind: "page", pageId: "about" } }),
  ),
  // Webforge's own, whose panels take the same place as a component's.
  testNode("Tabs", "built-in", {
    tabs: ["Monday", "Tuesday", "Wednesday"].map((label) => ({
      type: "Tab",
      props: {
        id: label,
        label,
        content: [{ type: "Text", props: { id: `on-${label}`, text: `<p>Open on ${label}</p>` } }],
      },
    })),
  }),
];

/** An arrow as tall as what it's in, at `side`, with `more` classes. */
const tallArrow = (goes: "previous" | "next", side: string, more = "") =>
  `<button data-wf-behaviour="${goes}" class="absolute inset-y-0 ${side} w-12 bg-primary text-primary-content ${more}">${goes === "next" ? "→" : "←"}</button>`;

/** One shows under the pointer by itself, the other by what's round it, and each would be half its size. */
const HOVER = "opacity-0 group-hover:opacity-100 scale-50";

const slides = (name: string) =>
  ["One", "Two", "Three"]
    .map(
      (each) =>
        `<div data-wf-behaviour="slide" class="p-4"><p id="${name}-${each}">${name} ${each}</p><div class="flex h-24 items-center justify-center"><a data-wf-field="more" class="link">${name} link ${each}</a></div></div>`,
    )
    .join("");

/** What the cards of {@link MOVING} drew (#2164), each with a class that mustn't reach the controls. */
const MOVING_DRAWINGS: Readonly<Record<string, string>> = {
  Plain: `<div class="p-4 [&amp;_button]:hidden *:-space-y-96"><h2>Plain</h2><div data-wf-behaviour="carousel dots-under autoplay-5" aria-label="Plain slides">${slides("Plain")}</div></div>`,
  "Own arrows": `<div class="p-4"><h2>Own arrows</h2><p><a href="#Own-Three">Go to the third</a></p><div data-wf-behaviour="carousel fade" aria-label="Own slides"><div data-wf-behaviour="carousel-controls"><div class="absolute inset-x-2 top-1/2 flex -translate-y-1/2 justify-between"><button data-wf-behaviour="previous" class="btn btn-circle outline-none">←</button><button data-wf-behaviour="next" class="btn btn-primary btn-circle outline-none">→</button></div></div>${slides("Own")}</div></div>`,
  "Arrows on hover": `<div class="group p-4"><h2>Arrows on hover</h2><div data-wf-behaviour="carousel dots-above autoplay-5" aria-label="Hover slides"><div data-wf-behaviour="carousel-controls"><div class="${HOVER}">${tallArrow("previous", "left-0")}</div>${tallArrow("next", "right-0", HOVER)}</div>${slides("Hover")}</div></div>`,
  "Styled tabs": `<div class="p-4"><h2>Styled tabs</h2><div data-wf-behaviour="tabs">${["Bread", "Cakes", "Tea"].map((label) => `<div data-wf-behaviour="tab" class="rounded-box border p-6"><p data-wf-behaviour="tab-label">${label}</p><p>All our ${label.toLowerCase()}</p></div>`).join("")}</div></div>`,
  Tabs: `<div class="p-4"><h2>Tabs</h2><p><a href="#prices">See the prices</a></p><div data-wf-behaviour="tabs"><div data-wf-behaviour="tab"><p data-wf-behaviour="tab-label">Times</p><p>Seven to three</p></div><div data-wf-behaviour="tab"><p data-wf-behaviour="tab-label">Prices</p><p id="prices">Loaves from £4</p></div></div></div>`,
};

/** A card whose pictures sit in a row, swap by the window's width, and whose link has a button. */
const ROW = card("row", {
  title: "Row",
  photo: { mediaId: "photo", alt: "Our shop" },
  more: { kind: "page", pageId: "about" },
});

/** Three pictures that overlap, in a flex row, with a line between them: larger or not, the same. */
const rowOf = (name: string, more: string) =>
  `<div class="${name} flex -space-x-4 divide-x-4 divide-primary p-4">${`<img data-wf-field="photo"${more} class="size-16 rounded-full object-cover">`.repeat(3)}</div>`;

const ROW_DRAWING = {
  html: `<div class="p-4"><h2>Row</h2>
    ${rowOf("larger-row", ' data-wf-behaviour="lightbox"')}${rowOf("plain-row", "")}
    <div class="swap-box h-24"><img data-wf-field="photo" data-wf-behaviour="lightbox" class="on-phone h-full w-24 object-cover md:hidden"><img data-wf-field="photo" data-wf-behaviour="lightbox" class="on-computer hidden h-full w-48 object-cover md:block"></div>
    <a data-wf-field="more"><button class="btn btn-primary">Read more</button></a>
  </div>`,
};

/**
 * A page with two of a component of the site's own, each with a picture, a text and a link of its
 * own (C5, #2163), one that can't be drawn, and one whose list's items have theirs (#2942). What they drew is written here, as the app's hidden
 * view would send it: `app/own-component-canvas.spec.ts` exports one the app drew. In `short/`, {@link SHORT}; in
 * `larger/`, two cards whose pictures open larger ({@link largerDrawing}). In `row/`, {@link ROW}. In
 * `moving/`, two carousels and tabs ({@link MOVING_DRAWINGS}).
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
    await exportThroughPipeline(
      {
        ...sample,
        media: [
          { id: "photo", name: "photo", mimeType: "image/png", data: blackPng(1200, 800) },
          { id: "portrait", name: "portrait", mimeType: "image/png", data: blackPng(600, 900) },
        ],
        components: { [id]: { id, type, contract, descriptor } },
        drawings: Object.fromEntries(
          LARGER.map(({ props }) => [
            ownDrawingKey(CARD, props),
            largerDrawing(String(props.title)),
          ]),
        ),
        pages: [{ ...home, doc: { root: { props: {} }, content: [...LARGER] } }, ...others],
      },
      join(dir, "larger"),
    );
    await exportThroughPipeline(
      {
        ...sample,
        components: { [id]: { id, type, contract, descriptor } },
        drawings: Object.fromEntries(
          MOVING.map(({ props }) => [
            ownDrawingKey(CARD, props),
            { html: MOVING_DRAWINGS[String(props.title)] ?? "" },
          ]),
        ),
        pages: [{ ...home, doc: { root: { props: {} }, content: [...MOVING] } }, ...others],
      },
      join(dir, "moving"),
    );
    await exportThroughPipeline(
      {
        ...sample,
        media: [{ id: "photo", name: "photo", mimeType: "image/png", data: blackPng(1200, 800) }],
        components: { [id]: { id, type, contract, descriptor } },
        drawings: { [ownDrawingKey(CARD, ROW.props)]: ROW_DRAWING },
        pages: [{ ...home, doc: { root: { props: {} }, content: [ROW] } }, ...others],
      },
      join(dir, "row"),
    );
  },
};
