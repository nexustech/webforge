import type { NodeDoc, ThemeTokens } from "@webforge/model";
import type { ComponentDef } from "@webforge/site-components";
import { themePreset } from "@webforge/themes";

// What the box-text site's page holds (#2965, `sites/box-text.ts`), made from the component library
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

const isNode = (value: unknown): value is NodeDoc =>
  typeof value === "object" && value !== null && "type" in value && "props" in value;

/** The fields every one of `defs` has, which aren't a component's own: its frame, its Appearance. */
const sharedBy = (defs: readonly ComponentDef[]): ReadonlySet<string> =>
  new Set(
    Object.keys(defs[0]?.fields ?? {}).filter((name) =>
      defs.every((def) => Object.hasOwn(def.fields, name)),
    ),
  );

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

/**
 * Every section that takes a background image, and every element in a Section, over a picture with
 * a Neutral overlay: as it's placed, then with each of its own choices, and its items' choices, one
 * at a time; in the page's colours and Reversed. Made from the library, so a new kind joins by
 * itself.
 */
export function everythingOverAPicture(
  components: Readonly<Record<string, ComponentDef>>,
  phoneOnlyTitle: string,
): NodeDoc[] {
  let made = 0;
  /** `node` and all it holds, each with an id of its own. */
  const fresh = ({ type, props }: NodeDoc): NodeDoc => {
    made += 1;
    return {
      type,
      props: {
        ...Object.fromEntries(
          Object.entries(props).map(([name, value]) => [
            name,
            Array.isArray(value)
              ? value.map((each: unknown) => (isNode(each) ? fresh(each) : each))
              : value,
          ]),
        ),
        id: `box-${made}`,
      },
    };
  };
  const all = Object.entries(components).filter(([, def]) => def.stored === undefined);
  const sections = all.filter(
    ([, def]) => def.place === "section" && Object.hasOwn(def.fields, "backgroundImage"),
  );
  const elements = all.filter(([, def]) => (def.place ?? "element") === "element");
  const childFields = sharedBy(
    all.filter(([, def]) => def.place === "child").map(([, def]) => def),
  );

  /** The props to draw `def` with: its own choices, then its items' in the slot that holds them. */
  const drawnWith = (def: ComponentDef, shared: ReadonlySet<string>): Props[] => [
    {},
    ...choicesOf(def, shared),
    ...Object.entries(def.defaults).flatMap(([slot, held]) => {
      const [first] = Array.isArray(held) ? held.filter(isNode) : [];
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
  const nodes = (colors: string): NodeDoc[] => [
    ...sections.flatMap(([type, def]) =>
      drawnWith(def, sharedBy(sections.map(([, each]) => each))).map((props) => ({
        type,
        props: { ...def.defaults, ...PICTURE, ...props, colors, id: "" },
      })),
    ),
    ...elements.flatMap(([type, def]) =>
      drawnWith(def, new Set()).map((props) => ({
        type: "Section",
        props: {
          ...PICTURE,
          colors,
          id: "",
          content: [{ type, props: { ...def.defaults, ...props, id: "" } }],
        },
      })),
    ),
  ];
  // Titled `phoneOnlyTitle`: the main colour on a phone, the page's text colour from a tablet up.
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
  // Pictures that open larger, in a lightbox of the section's own.
  const lightbox = ["page", "inverse"].map((colors) => ({
    type: "Gallery",
    props: {
      ...components.Gallery?.defaults,
      ...PICTURE,
      colors,
      id: "",
      images: [{ type: "GalleryImage", props: { id: "", image: { mediaId: "hero-photo" } } }],
    },
  }));
  return [phoneOnly, ...lightbox, ...nodes("page"), ...nodes("inverse")].map(fresh);
}
