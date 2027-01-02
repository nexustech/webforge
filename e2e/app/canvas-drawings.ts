import type { NodeDoc, PageId } from "@webforge/model";
import type { ComponentDef } from "@webforge/site-components";
import { layoutsOf, withIds } from "../export/box-text-pages.js";
import { blogSite } from "./blog-site.js";
import { SHOP } from "./shop-front.js";
import { addTerms } from "./sites.js";
import type { SiteFile } from "./test.js";

// What canvas-matches-site.spec.ts draws: every kind of section and element, made from the
// component library, so a new kind joins by itself.

type Props = Readonly<Record<string, unknown>>;
type Components = Readonly<Record<string, ComponentDef>>;

/** One thing drawn on the page, under a heading that says where it starts. */
export type Drawing = {
  /** What the check calls it: `Hero, split`. */
  readonly name: string;
  readonly type: string;
  readonly node: NodeDoc;
};

/** The heading before drawing `index`, which tells the reader where that one starts. */
export const MARK = "¶";
/** The heading after the last drawing. */
export const END = `${MARK}end`;

const placeOf = (def: ComponentDef) => def.place ?? "element";

/** The kinds a person adds to a page, by type: not the Header, the Footer or an item of another. */
const added = (components: Components) =>
  Object.entries(components).filter(
    ([, def]) =>
      def.stored === undefined && (placeOf(def) === "section" || placeOf(def) === "element"),
  );

/** What shows an item's number, for the kinds that only number their items when told to. */
const NUMBERED: Readonly<Record<string, Props>> = {
  Faq: { numbered: true },
  List: { style: "numbers" },
};

/** The slot of `def` that starts with two items or more, which can have one not published. */
const itemsOf = (def: ComponentDef): readonly [string, readonly NodeDoc[]] | undefined => {
  for (const [name, field] of Object.entries(def.fields)) {
    const held: unknown = def.defaults[name];
    if (field.kind === "slot" && Array.isArray(held) && held.length > 1) return [name, held];
  }
  return undefined;
};

/** What takes turns in the theme's colours: an item that isn't published has none (#1571, #1574). */
const TURNING: readonly (readonly [string, Props])[] = [
  ["Steps", { variant: "cards", cardColors: "turns" }],
  ["List", { style: "tags", tagColors: "turns" }],
];

/** Every kind as it's first added, and again with its first item not published. */
export function asAdded(components: Components): Drawing[] {
  const turning = TURNING.flatMap(([type, look]) => {
    const def = components[type];
    const items = def && itemsOf(def);
    if (items === undefined) throw new Error(`${type} has no items to take turns`);
    const [slot, [first, second, ...rest]] = items;
    if (first === undefined || second === undefined) throw new Error(`${type} has one item`);
    const unpublished = { ...second, props: { ...second.props, hidden: true } };
    return {
      name: `${type} taking turns, its second item not published`,
      type,
      node: {
        type,
        props: { ...def?.defaults, ...look, id: "", [slot]: [first, unpublished, ...rest] },
      },
    };
  });
  const kinds = added(components).flatMap(([type, def]) => {
    const node = { type, props: { ...def.defaults, id: "" } };
    const items = itemsOf(def);
    if (items === undefined) return [{ name: type, type, node }];
    const [slot, [first, ...rest]] = items;
    if (first === undefined) throw new Error(`${type} has no first item`);
    const unpublished = { ...first, props: { ...first.props, hidden: true } };
    return [
      { name: type, type, node },
      {
        name: `${type}, its first item not published`,
        type,
        node: {
          type,
          props: { ...node.props, ...NUMBERED[type], [slot]: [unpublished, ...rest] },
        },
      },
    ];
  });
  return [...kinds, ...turning];
}

const LINK = { kind: "url", href: "https://example.com/" } as const;
const PHONE = "+44 1632 960001";
const EMAIL = "hello@rosasbakery.co.uk";

/** What only a kind's own settings say, so {@link filled} can't work it out. */
const FILLED: Readonly<Record<string, Props>> = {
  Video: { address: "https://www.youtube.com/watch?v=aqz-KE-bpKQ" },
  EmbedVideo: { address: "https://www.youtube.com/watch?v=aqz-KE-bpKQ" },
  Map: { address: "1 High Street, Hightown" },
  EmbedMap: { address: "1 High Street, Hightown" },
  BuyButton: { link: "https://example.com/pay" },
  Newsletter: { action: "https://example.com/subscribe" },
  Hero: { action: "https://example.com/subscribe" },
  CustomCode: { code: '<p style="margin:0">Code of their own</p>' },
  ContactButtons: {
    call: true,
    whatsapp: true,
    email: true,
    phone: PHONE,
    whatsappNumber: PHONE,
    emailAddress: EMAIL,
  },
};

/** What goes in a slot that starts empty and takes any element. */
const CONTENT = ["Heading", "Text"];

/**
 * A kind with nothing left to fill in: a picture and a link wherever it takes one, words in every
 * text on the page that starts empty, and something in every slot, filled in the same way.
 */
function filled(components: Components, type: string, own: Props = {}): NodeDoc {
  const def = components[type];
  if (def === undefined) throw new Error(`There's no component ${type}`);
  const props: NodeDoc["props"] = { ...def.defaults, id: "", ...FILLED[type], ...own };
  for (const [name, field] of Object.entries(def.fields)) {
    // A Background's picture changes the text on it: two drawings of their own have one.
    if (field.kind === "media" && name !== "backgroundImage")
      props[name] = { mediaId: SHOP, alt: "Our shop front" };
    if (field.kind === "link") props[name] = LINK;
    const empty = props[name] === undefined || props[name] === "";
    if (field.kind === "text" && field.inline === true && empty) props[name] = "Some words";
    if (field.kind === "richtext" && empty) props[name] = "<p>Some words</p>";
    if (field.kind !== "slot") continue;
    const held = (props[name] ?? []) as readonly NodeDoc[];
    const kinds = field.allow?.length === 1 ? Array(3).fill(field.allow[0]) : CONTENT;
    props[name] =
      held.length > 0
        ? held.map((node) => filled(components, node.type, node.props))
        : kinds.map((kind: string) => filled(components, kind));
  }
  return { type, props };
}

const LONG =
  "We bake slow sourdough and small cakes every morning in the old mill by the river, and carry them to your door before breakfast is on the table";
/** As long as a real post: paragraphs of every length, so their last lines fall in many places. */
const POST = Array.from({ length: 24 }, (_, at) => {
  const words = `${LONG}, ${LONG}, ${LONG}`.split(" ");
  return `<p>${words.slice(0, 12 + at * 3).join(" ")}.</p>`;
}).join("");

/** What titles and running text are in, each with text of several lines (#1923). */
const LONG_TEXTS = {
  Heading: ["text"],
  Text: ["text"],
  TextSection: ["title", "text"],
  Hero: ["title", "text"],
  CallToAction: ["title", "text"],
  Features: ["title", "text"],
  Feature: ["title", "text"],
  Steps: ["title", "text"],
  Step: ["title", "text"],
  Faq: ["title", "text"],
  FaqItem: ["question", "answer"],
  Testimonials: ["title", "text"],
  Testimonial: ["quote"],
  Menu: ["title", "text"],
  MenuItem: ["name", "description"],
  ListItem: ["text"],
  AccordionItem: ["title", "text"],
  Quote: ["quote", "name"],
} as const satisfies Readonly<Record<string, readonly string[]>>;

/** `node`, its titles and texts and those of what it holds made several lines long. */
function longer(components: Components, { type, props }: NodeDoc): NodeDoc {
  const fields = components[type]?.fields ?? {};
  const long: NodeDoc["props"] = { ...props };
  const texts: Readonly<Record<string, readonly string[]>> = LONG_TEXTS;
  for (const name of texts[type] ?? []) {
    const kind = fields[name]?.kind;
    if (kind !== "text" && kind !== "richtext") throw new Error(`${type} has no text ${name}`);
    long[name] = kind === "text" ? LONG : `<p>${LONG}.</p><p>${LONG}, ${LONG}.</p>`;
  }
  for (const [name, field] of Object.entries(fields)) {
    const held = props[name];
    if (field.kind !== "slot" || !Array.isArray(held)) continue;
    long[name] = held.map((each: NodeDoc) => longer(components, each));
  }
  return { type, props: long };
}

/** Each section whose cards can take turns, in a layout with cards. */
const TAKING_TURNS = [
  ["Features", "cards"],
  ["Stats", "cards"],
  ["Pricing", "cards"],
  ["Steps", "cards"],
  ["Testimonials", "cards"],
  ["Testimonials", "wall"],
] as const;

/** Every kind filled in, in each of its layouts, and what they don't have between them. */
export function filledIn(components: Components): Drawing[] {
  return [
    ...added(components).flatMap(([type, def]) =>
      layoutsOf(def).map((variant) => ({
        name: variant === undefined ? type : `${type}, ${variant}`,
        type,
        node: filled(components, type, {
          ...NUMBERED[type],
          ...(variant === undefined ? {} : { variant }),
        }),
      })),
    ),
    // Cards on a Background, in a Section and in a section of their own.
    {
      name: "Features on a Background",
      type: "Features",
      node: filled(components, "Features", { lookBackground: "primary" }),
    },
    {
      name: "Quote on a Background",
      type: "Quote",
      node: filled(components, "Quote", { lookBackground: "base-200" }),
    },
    // Cards and tags that take turns in the theme's colours, and what stands at an angle (#1571,
    // #1572, #1574).
    ...TAKING_TURNS.map(([type, variant]) => ({
      name: `${type}, ${variant} taking turns`,
      type,
      node: filled(components, type, { ...NUMBERED[type], variant, cardColors: "turns" }),
    })),
    ...[
      { name: "List, tags", look: {} },
      { name: "List, tags taking turns", look: { tagColors: "turns" } },
      { name: "List, tags in the middle", look: { icon: "check", lookAlign: "centre" } },
    ].map(({ name, look }) => ({
      name,
      type: "List",
      node: filled(components, "List", { style: "tags", ...look }),
    })),
    ...["Image", "Button", "Icon"].map((type) => ({
      name: `${type}, tilted`,
      type,
      node: filled(components, type, { lookTilt: "left" }),
    })),
    // The picture, which is cropped in Media and has a focal point, cut again by what draws it.
    ...["square", "portrait"].map((shape) => ({
      name: `Image, ${shape}`,
      type: "Image",
      node: filled(components, "Image", { shape, width: "small" }),
    })),
    ...["browser", "phone"].map((frame) => ({
      name: `Image, in a ${frame}`,
      type: "Image",
      node: filled(components, "Image", { frame, width: "small" }),
    })),
    ...["Section", "Features"].map((type) => ({
      name: `${type}, the picture its Background`,
      type,
      node: filled(components, type, { backgroundImage: { mediaId: SHOP }, overlay: "50" }),
    })),
    {
      name: "Gallery, grid of portraits",
      type: "Gallery",
      node: filled(components, "Gallery", { shape: "portrait" }),
    },
    {
      name: "Hero, its picture filling its half",
      type: "Hero",
      node: filled(components, "Hero", { variant: "split", imageFit: "half" }),
    },
    ...["List", "Accordion", ...Object.keys(LONG_TEXTS)]
      .filter((type) => components[type]?.place !== "child")
      .map((type) => ({
        name: `${type}, its texts long`,
        type,
        node: longer(components, filled(components, type)),
      })),
    {
      name: "Text, as long as a post",
      type: "Text",
      node: { type: "Text", props: { ...components.Text?.defaults, id: "", text: POST } },
    },
  ];
}

/** The page of `drawings`, each in a Section unless it's a section itself, after its heading. */
export function pageOf(components: Components, drawings: readonly Drawing[]): NodeDoc[] {
  const inSection = (...content: NodeDoc[]): NodeDoc => ({
    type: "Section",
    props: { ...components.Section?.defaults, id: "", content },
  });
  const heading = (text: string) => inSection({ type: "Heading", props: { id: "", text } });
  return withIds(
    [
      ...drawings.flatMap(({ type, node }, index) => {
        const def = components[type];
        return [
          heading(`${MARK}${index}`),
          def !== undefined && placeOf(def) === "section" ? node : inSection(node),
        ];
      }),
      heading(END),
    ],
    "drawn",
  );
}

/** A Footer with a text, two links and `columns`. */
const footer = (links: readonly PageId[], columns: readonly NodeDoc[]): NodeDoc => ({
  type: "Footer",
  props: { id: "footer", text: "© Rosa's Bakery", variant: "columns", links, columns },
});

/**
 * How the picture is cropped in Media on the filled-in site: so wide that every shape cuts it again,
 * and a logo's widest size holds it (#3230).
 */
export const CROP = { x: 0.1, y: 0.2, width: 0.8, height: 0.25 } as const;

/** A site whose home page holds `content`, its Site Settings filled in or as they start. */
export const drawnSite = (
  components: () => Components,
  content: () => readonly NodeDoc[],
  settings: "filled" | "empty",
): SiteFile => ({
  name: "Everything",
  build: (site, store) => {
    // A Blog with a post, for Latest posts, and the shop's picture.
    blogSite(site, store);
    const photo = site.media[SHOP];
    if (settings === "filled" && photo?.kind === "image") {
      site.media[SHOP] = {
        ...photo,
        focal: { x: 0.6, y: 0.3 },
        crop: CROP,
      };
    }
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content = [...content()];
    const links = [site.homePageId, addTerms(site)];
    site.layout.header = withIds([filled(components(), "Header")], "header");
    site.layout.footer = [footer(links, [])];
    if (settings === "empty") return;
    site.settings.contact = {
      ...site.settings.contact,
      address: "1 High Street\nHightown",
      phone: PHONE,
      email: EMAIL,
      openingHours: [{ days: ["tue", "wed"], opens: "07:00", closes: "15:00" }],
    };
    site.settings.social.profiles = [{ network: "instagram", url: "https://example.com/rosa" }];
    site.settings.forms.service = { kind: "formspree", formId: "rosa1" };
    const column = (...kinds: string[]) => ({
      type: "FooterColumn",
      props: { id: "", content: kinds.map((kind) => filled(components(), kind)) },
    });
    site.layout.footer = withIds(
      [
        footer(links, [
          column("Heading", "Text"),
          column("ContactDetails"),
          column("MenuLinks", "List"),
        ]),
      ],
      "footer",
    );
  },
});
