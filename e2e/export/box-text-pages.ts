import { isNodeDoc, type NodeDoc, pastedCopies, type ThemeTokens } from "@webforge/model";
import type { ComponentDef } from "@webforge/site-components";
import { themePreset } from "@webforge/themes";

// What the pages of `sites/box-text.ts` hold (#2965, #2974), made from the component library
// it's given.

/** The curated theme called `name`. */
export function themeNamed(name: string): ThemeTokens {
  const theme = themePreset(name);
  if (theme === undefined) throw new Error(`No theme is called ${name}`);
  return theme;
}

/** What every section on the page has: a picture, under Neutral. */
const PICTURE = {
  backgroundImage: { mediaId: "hero-photo" },
  overlay: "60",
  overlayColor: "neutral",
} as const;

type Props = Readonly<Record<string, unknown>>;

/** The fields every one of `kinds` has, which aren't a component's own: its frame, its Appearance. */
const sharedBy = (kinds: readonly (readonly [string, ComponentDef])[]): ReadonlySet<string> =>
  new Set(
    Object.keys(kinds[0]?.[1].fields ?? {}).filter((name) =>
      kinds.every(([, def]) => Object.hasOwn(def.fields, name)),
    ),
  );

/** The layouts `def` comes in, by what its field holds; `[undefined]` for a kind with only one. */
export const layoutsOf = (def: ComponentDef): readonly (string | undefined)[] => {
  const { variant } = def.fields;
  return variant?.kind === "select" ? variant.options.map(({ value }) => value) : [undefined];
};

/** Each choice of `def`'s own selects and toggles, one at a time, but for those in `shared`. */
function choicesOf(def: ComponentDef, shared: ReadonlySet<string>): Props[] {
  return Object.entries(def.fields)
    .filter(([name]) => !shared.has(name) && !name.startsWith("look"))
    .flatMap(([name, field]): Props[] => {
      if (field.kind === "toggle") return [{ [name]: true }, { [name]: false }];
      if (field.kind !== "select") return [];
      return field.options.map(({ value }) => ({ [name]: value }));
    });
}

type Components = Readonly<Record<string, ComponentDef>>;

/** The page's colours, and Reversed. */
const BOTH_COLOURS = ["page", "inverse"] as const;

/** `nodes` with ids of their own, each starting with `prefix`. */
export function withIds(nodes: readonly NodeDoc[], prefix: string): NodeDoc[] {
  let made = 0;
  return pastedCopies(nodes, new Set(), () => {
    made += 1;
    return `${prefix}-${made}`;
  });
}

/** A Carousel's slides: placed, it has none, and so shows no arrows, dots or Pause. */
const SLIDES: Props = {
  slides: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].map((day) => ({
    type: "CarouselSlide",
    props: { id: "", text: `Baked on ${day}`, name: day },
  })),
};

/** What an element needs beyond its defaults before it's drawn whole. */
const FILLED: Readonly<Record<string, Props>> = {
  Carousel: SLIDES,
  // Without a payment link the export leaves the button out.
  BuyButton: { link: "https://example.com/pay" },
};

/**
 * Every section that takes a background image, and every element in a Section, on `ground`: the
 * section's props that give it a picture or a Background. As it's placed, then, with `choices`,
 * with each of its own and its items' choices, one at a time. Made from the library, so a new kind
 * joins by itself.
 */
function everythingOn(
  components: Components,
  ground: Props,
  {
    colors,
    choices = true,
    own = {},
  }: {
    readonly colors: (typeof BOTH_COLOURS)[number];
    readonly choices?: boolean;
    /** Props of each element's own, on `ground` in its Section. */
    readonly own?: Props;
  },
): NodeDoc[] {
  const all = Object.entries(components).filter(([, def]) => def.stored === undefined);
  const sections = all.filter(
    ([, def]) => def.place === "section" && Object.hasOwn(def.fields, "backgroundImage"),
  );
  const elements = all.filter(([, def]) => (def.place ?? "element") === "element");
  const sectionFields = sharedBy(sections);
  const childFields = sharedBy(all.filter(([, def]) => def.place === "child"));

  /** The props to draw `def` with: its own choices, then its items' in the slot that holds them. */
  const drawnWith = (def: ComponentDef, shared: ReadonlySet<string>): Props[] =>
    choices ? [{}, ...eachChoice(def, shared)] : [{}];
  const eachChoice = (def: ComponentDef, shared: ReadonlySet<string>): Props[] => [
    ...choicesOf(def, shared),
    ...Object.entries(def.defaults).flatMap(([slot, held]) => {
      const [first] = Array.isArray(held) ? held.filter(isNodeDoc) : [];
      const child = first === undefined ? undefined : components[first.type];
      if (child?.place !== "child") return [];
      return choicesOf(child, childFields).map((choice) => ({
        [slot]: (held as readonly NodeDoc[]).map((node) => ({
          ...node,
          props: { ...node.props, ...choice },
        })),
      }));
    }),
  ];
  return [
    // Pictures that open larger, in a lightbox of the section's own.
    {
      type: "Gallery",
      props: {
        ...components.Gallery?.defaults,
        ...ground,
        colors,
        id: "",
        images: [{ type: "GalleryImage", props: { id: "", image: { mediaId: "hero-photo" } } }],
      },
    },
    ...sections.flatMap(([type, def]) =>
      drawnWith(def, sectionFields).map((props) => ({
        type,
        props: { ...def.defaults, ...ground, ...props, colors, id: "" },
      })),
    ),
    // A Hero's sign-up over its own image, edge to edge and inset (#1637).
    ...["edge", "inset"].map((imageFit) => ({
      type: "Hero",
      props: {
        ...components.Hero?.defaults,
        variant: "background",
        image: { mediaId: "hero-photo" },
        imageFit,
        under: "signup",
        colors,
        id: "",
      },
    })),
    ...elements.flatMap(([type, def]) =>
      drawnWith(def, new Set()).map((props) => ({
        type: "Section",
        props: {
          ...ground,
          colors,
          id: "",
          content: [
            {
              type,
              props: {
                ...def.defaults,
                ...FILLED[type],
                ...props,
                ...own,
                id: "",
              },
            },
          ],
        },
      })),
    ),
  ];
}

/**
 * {@link everythingOn} a picture with a Neutral overlay, in the page's colours and Reversed, after a
 * section titled `phoneOnlyTitle`: in the main colour on a phone, the page's text colour from a
 * tablet up.
 */
export function everythingOverAPicture(components: Components, phoneOnlyTitle: string): NodeDoc[] {
  const phoneOnly: NodeDoc = {
    type: "Section",
    props: {
      ...PICTURE,
      id: "",
      content: [
        { type: "Heading", props: { id: "", text: phoneOnlyTitle } },
        {
          type: "Accordion",
          props: {
            ...components.Accordion?.defaults,
            id: "",
            lookColor: { $responsive: { mobile: "primary", desktop: "default" } },
          },
        },
      ],
    },
  };
  return withIds(
    [phoneOnly, ...BOTH_COLOURS.flatMap((colors) => everythingOn(components, PICTURE, { colors }))],
    "box",
  );
}

/** The Backgrounds a theme has a text colour for, the main colour apart. */
const OTHER_GROUNDS = ["secondary", "accent", "neutral", "base-300"] as const;

/** The id and colour of the person's own colour in the walk's theme: one no theme colour reads on. */
export const OWN_COLOUR = { id: "sky", name: "Sky", color: { l: 0.57, c: 0.2, h: 259 } } as const;

/** Those with none: a pale shade and a dark one, one of the person's own, another colour. */
const UNPAIRED = ["primary-200", "accent-800", `own-${OWN_COLOUR.id}`, "[#1f6feb]"] as const;

/** A gradient's `end` that is pale on a phone and dark on a computer. */
const byDevice = (end: "lookGradientFrom" | "lookGradientTo"): Props => ({
  [end]: { $responsive: { mobile: "primary-100", desktop: "primary-900" } },
});

/** A gradient, from Brand to Accent as it starts. */
const GRADIENT = { lookGradientDirection: "toRight" } as const;

/** A box with `look`, holding `content` in one column. */
const boxOf = (components: Components, look: Props, content: readonly NodeDoc[]): NodeDoc => ({
  type: "Columns",
  props: {
    ...components.Columns?.defaults,
    id: "",
    ...look,
    columns: [{ type: "Column", props: { ...components.Column?.defaults, id: "", content } }],
  },
});

/**
 * The pages of text on a Background someone chose (#2974), by path, in the page's colours and
 * Reversed:
 * - `index`: everything on the main colour, with each choice;
 * - `grounds`: everything as it's placed, on each other colour with a text colour of its own;
 * - `shades`: everything as it's placed, on a pale shade and on a gradient, and text on each other
 *   one the theme has no text colour for;
 * - `elements`: every element with such a Background of its own, in a section on the page's colour,
 *   on the main one and over a picture;
 * - `hovered`: a section titled each of `hovered`, whose Background changes when it's hovered;
 * - `styled`: a section on the main colour for each of `classes`, titled and classed so, which the
 *   site's own stylesheet colours; the one of class `unfilled` has no Background.
 */
export function everythingOnBackgrounds(
  components: Components,
  hovered: readonly [string, string, string],
  classes: readonly string[],
  unfilled: string,
): Readonly<Record<string, NodeDoc[]>> {
  const both = (make: (colors: (typeof BOTH_COLOURS)[number]) => NodeDoc[]) =>
    BOTH_COLOURS.flatMap(make);
  const [toMain, fromMain, toShade] = hovered;
  const turning = (title: string, ground: Props, lookHoverColor: string): NodeDoc => ({
    type: "Section",
    props: {
      id: "",
      ...ground,
      lookHoverColor,
      content: [
        { type: "Heading", props: { ...components.Heading?.defaults, id: "", text: title } },
        {
          type: "Text",
          props: { ...components.Text?.defaults, id: "", text: '<p>See <a href="#">this</a>.</p>' },
        },
        // The section shows through these, beside what the pointer is on (#3017).
        ...["[#eeeeee]/60", "[#111111]/60", "secondary/20"].map((lookBackground) => ({
          type: "Text",
          props: { ...components.Text?.defaults, id: "", lookBackground },
        })),
        { type: "Accordion", props: { ...components.Accordion?.defaults, id: "" } },
        { type: "Tabs", props: { ...components.Tabs?.defaults, id: "" } },
        { type: "Form", props: { ...components.Form?.defaults, id: "" } },
        // And a box with a colour of its own for when it's hovered, which it isn't here (#3078).
        boxOf(components, { lookHoverColor: "accent" }, [
          { type: "Text", props: { ...components.Text?.defaults, id: "" } },
          {
            type: "Text",
            props: { ...components.Text?.defaults, id: "", lookBackground: "[#eeeeee]/60" },
          },
        ]),
      ],
    },
  });
  // The library's own texts hold no link.
  const linked = (ground: Props): NodeDoc[] =>
    both((colors) => [
      {
        type: "TextSection",
        props: {
          ...components.TextSection?.defaults,
          id: "",
          colors,
          ...ground,
          text: '<p>See <a href="#">what is in the oven</a>.</p>',
        },
      },
    ]);
  return {
    index: withIds(
      both((colors) => everythingOn(components, { lookBackground: "primary" }, { colors })),
      "main",
    ),
    grounds: withIds(
      [
        ...["primary", ...OTHER_GROUNDS].flatMap((lookBackground) => linked({ lookBackground })),
        ...OTHER_GROUNDS.flatMap((lookBackground) =>
          both((colors) =>
            everythingOn(components, { lookBackground }, { colors, choices: false }),
          ),
        ),
      ],
      "ground",
    ),
    shades: withIds(
      [
        ...UNPAIRED.flatMap((lookBackground) => linked({ lookBackground })),
        ...linked(GRADIENT),
        ...[{ lookBackground: UNPAIRED[0] }, GRADIENT].flatMap((ground) =>
          both((colors) => everythingOn(components, ground, { colors, choices: false })),
        ),
      ],
      "shade",
    ),
    elements: withIds(
      [{ lookBackground: "base-100" }, { lookBackground: "primary" }, PICTURE].flatMap((ground) =>
        ["base-200", "primary", "accent", UNPAIRED[0]].flatMap((lookBackground) =>
          both((colors) =>
            everythingOn(components, ground, { colors, choices: false, own: { lookBackground } }),
          ),
        ),
      ),
      "own",
    ),
    hovered: withIds(
      [
        turning(toMain, { lookBackground: "base-100" }, "primary"),
        turning(fromMain, { lookBackground: "primary" }, "base-200"),
        // Its text at rest differs by device, which the one when hovered has to win over.
        turning(
          toShade,
          { ...GRADIENT, ...byDevice("lookGradientFrom"), ...byDevice("lookGradientTo") },
          UNPAIRED[0],
        ),
      ],
      "hover",
    ),
    styled: withIds(
      classes.map((className) => ({
        type: "Section",
        props: {
          id: "",
          ...(className === unfilled ? {} : { lookBackground: "primary" }),
          advanced: { className },
          content: [
            {
              type: "Heading",
              props: { ...components.Heading?.defaults, id: "", text: className },
            },
          ],
        },
      })),
      "styled",
    ),
  };
}

/** The main colour, faint enough for what's behind it to show. */
const FAINT = "primary/20";

/** A link for a button: one without isn't drawn. */
const LINK = { kind: "url", href: "https://example.com/" } as const;

/**
 * Every kind of button and mark (#2979), in the page's colours and Reversed: on each Background with
 * a text colour, and over a picture with a Neutral overlay; on a faint one, in the page's; then two
 * sections whose Background changes when hovered, one with another on a computer alone. Between them,
 * on colours the theme has no text colour for, on see-through surfaces of the page over each kind of
 * ground, and in a Hero over an inset image. The first section is on the main colour, for a Header
 * joined to it.
 */
export function buttonsAndMarks(
  components: Components,
  [plain, byDevice]: readonly [string, string],
): NodeDoc[] {
  const made = (type: string, props: Props = {}): NodeDoc => ({
    type,
    props: { ...components[type]?.defaults, ...props, id: "" },
  });
  const withProps = (node: NodeDoc, props: Props): NodeDoc => ({
    ...node,
    props: { ...node.props, ...props },
  });
  const list = made("List", {
    icon: "check",
    items: [made("ListItem", { text: "Fresh every morning" })],
  });
  /** A new Icon (#3009), and some on a Background of their own. */
  const icons = [
    {},
    { lookBackground: "base-200" },
    { lookBackground: "primary" },
    { lookBackground: "accent-800" },
    { lookBackground: "base-200/50" },
    { lookBackground: "base-100", lookHoverColor: "primary" },
  ].map((look) => made("Icon", { lookPadding: "s", ...look }));
  const onSurfaces = icons.filter(({ props }) => /^base-/.test(String(props.lookBackground)));
  const buttons = ["theme", "outline", "primary", "secondary"].map((style) =>
    made("Button", { label: `Book (${style})`, link: LINK, style }),
  );
  const pay = (props: Props = {}) => made("BuyButton", { ...FILLED.BuyButton, ...props });
  /** Buttons with a faint colour of their own when hovered, too faint to choose a label's by. */
  const faintWhenHovered = ["theme", "outline"].map((style) =>
    made("Button", { label: `Ask (${style})`, link: LINK, style, lookHoverColor: "accent/20" }),
  );
  /** Outlined ones with a see-through shade when hovered, whose label suits what that's seen over. */
  const shadedWhenHovered = ["primary-200/80", "primary-800/80"].map((lookHoverColor) =>
    made("Button", {
      label: `Ask (${lookHoverColor})`,
      link: LINK,
      style: "outline",
      lookHoverColor,
    }),
  );
  const on = (ground: Props): NodeDoc[] => [
    made("Section", {
      ...ground,
      content: [list, ...icons, ...buttons, pay(), made("Form")],
    }),
    made("Features", { ...ground, variant: "list" }),
    made("Steps", { ...ground, variant: "timeline" }),
    ...["outlined", "reversed"].map((highlightStyle) =>
      made("Pricing", {
        ...ground,
        highlightStyle,
        listStyle: "ticks",
        items: [true, false].map((featured) =>
          made("PricingPlan", {
            featured,
            icon: "wheat",
            link: LINK,
            details: "<ul><li>A loaf a week</li></ul>",
          }),
        ),
      }),
    ),
    made("CallToAction", { ...ground, variant: "banner", buttonLink: LINK }),
    // A Hero takes no background image: its own picture is hero-overlay.spec.ts's.
    ...(ground === PICTURE
      ? []
      : [
          made("Hero", {
            ...ground,
            variant: "centred",
            buttonLink: LINK,
            secondButtonLabel: "See the menu",
            secondButtonLink: LINK,
          }),
        ]),
  ];
  /** Buttons with a Background of their own, two of them like what they're on (#3015). */
  const ownFills = [
    { lookBackground: "primary" },
    { lookBackground: "accent" },
    { lookBackground: "primary", lookBorder: "thick", lookBorderColor: "base-content" },
    { lookHoverColor: "accent" },
  ].map((look, at) => made("Button", { label: `Call (${at})`, link: LINK, ...look }));
  const form = made("Form", { fields: [made("FormField", { label: "Name", required: true })] });
  /** Two that hold a mark and a button, on a Background of their own, and the buttons beside them. */
  const holding = (lookBackground: string): NodeDoc[] => [
    withProps(list, { lookBackground }),
    withProps(form, { lookBackground }),
  ];
  const few = (ground: Props, content = [list, ...icons, ...buttons, form]) =>
    made("Section", { ...ground, content });
  const pale = { ...GRADIENT, lookGradientFrom: "primary-200", lookGradientTo: "accent-200" };
  const overAnImage = (overlayColor: string) =>
    made("Hero", {
      variant: "background",
      imageFit: "inset",
      image: { mediaId: "hero-photo" },
      overlay: "60",
      overlayColor,
      lookBackground: "primary",
      buttonLink: LINK,
      secondButtonLabel: "See the menu",
      secondButtonLink: LINK,
    });
  const uneven = BOTH_COLOURS.flatMap((colors) =>
    [
      ...[...UNPAIRED.map((lookBackground) => ({ lookBackground })), GRADIENT, pale].map((ground) =>
        few(ground),
      ),
      few({ lookBackground: "base-200/80" }),
      ...[{ lookBackground: "primary" }, PICTURE].map((ground) => few(ground, faintWhenHovered)),
      few({ lookBackground: FAINT }, shadedWhenHovered),
      // A Buy button goes by its own Background, whatever its section's is.
      few({}, [pay({ lookBackground: "primary" }), pay({ lookBackground: "accent" })]),
      few({ lookBackground: "primary" }, [pay({ lookBackground: "base-100" })]),
      ...[{ lookBackground: "primary" }, PICTURE, pale].flatMap((ground) =>
        ["base-200/80", "base-200/10"].map((surface) => few(ground, holding(surface))),
      ),
      ...["neutral", "base"].map(overAnImage),
      few({ lookBackground: "primary" }, ownFills),
      // In a Text colour chosen there, which an Icon on a surface of its own isn't in (#3009).
      few({ lookBackground: "neutral", lookColor: "neutral-content" }, onSurfaces),
    ].map((each) => withProps(each, { colors })),
  );
  const grounds: readonly Props[] = [
    ...["primary", ...OTHER_GROUNDS].map((lookBackground) => ({ lookBackground })),
    PICTURE,
  ];
  return withIds(
    [
      ...BOTH_COLOURS.flatMap((colors) =>
        grounds.flatMap((ground) => on(ground).map((each) => withProps(each, { colors }))),
      ),
      ...on({ lookBackground: FAINT }),
      ...uneven,
      ...[
        { text: plain, look: {} },
        {
          text: byDevice,
          look: { lookBackground: { $responsive: { mobile: "default", desktop: "accent" } } },
        },
      ].map(({ text, look }) =>
        made("Section", {
          ...look,
          lookHoverColor: "primary",
          content: [
            made("Heading", { text }),
            list,
            ...icons,
            ...buttons,
            // On a Background of its own, which doesn't change with the section's.
            withProps(form, { lookBackground: "primary" }),
            // In a box with a colour of its own for when it's hovered (#3078).
            boxOf(components, { lookHoverColor: "accent" }, [list, ...icons, ...buttons]),
          ],
        }),
      ),
    ],
    "mark",
  );
}
