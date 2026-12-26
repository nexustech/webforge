import {
  type ColorRole,
  findUnderlinedText,
  hasLink,
  isResponsiveValue,
  type NodeDoc,
  type Responsive,
  resolveResponsive,
  TEXT_COLOR_CLASSES,
  valuesWithLook,
} from "@webforge/model";
import {
  COLOUR_FIELDS,
  colourUseOf,
  drawsPictureBehind,
  ownSurfaceOf,
} from "@webforge/site-components/catalogue-data";
import {
  AA_LARGE,
  AA_TEXT,
  type ContrastIssue,
  contrastIssues,
  contrastNeeded,
  contrastOn,
  readableTextColour,
  resolveColorRef,
  type Surface,
  surfaceOf,
  THEME_SETTINGS,
} from "@webforge/themes";
import {
  eachFieldValue,
  elementPlace,
  exportedPlaces,
  fieldKey,
  type PlacedValue,
} from "../fields.js";
import type { CheckInput, CheckRule, Finding } from "../types.js";

/** The settings that show as the Theme tab opens, by id. */
const SHOWN_AT_ONCE: ReadonlySet<string> = new Set(
  THEME_SETTINGS.filter((setting) => setting.essential).map((setting) => setting.id),
);

/**
 * The setting to change for a pair of the theme's colours that's hard to read: the text's colour, or
 * what it sits on where only that one shows as the Theme tab opens (Brand, for the text on it).
 */
function settingToFix({ palette, foreground, background }: ContrastIssue): string {
  const text = `${palette}.${foreground}`;
  const under = `${palette}.${background}`;
  return !SHOWN_AT_ONCE.has(text) && SHOWN_AT_ONCE.has(under) ? under : text;
}

/** The theme colour each text colour mark's class shows (2.25): `text-secondary` → `secondary`. */
const MARK_COLORS = new Map(
  Object.values(TEXT_COLOR_CLASSES).flatMap((name) =>
    name === undefined ? [] : [[name, name.slice("text-".length) as ColorRole] as const],
  ),
);

/**
 * On a gradient (CT-13), what a finding says besides its ratio: that it's measured on the
 * gradient's end where the text is hardest to read, and a theme text colour that reads on both, if
 * one does.
 */
function onGradient(
  input: CheckInput,
  surface: Surface,
  required: number,
): Readonly<Record<string, string>> {
  if (surface.gradient === undefined) return {};
  const suggested = readableTextColour(input.site.theme, surface, required);
  return { on: "gradient", ...(suggested === undefined ? {} : { suggested }) };
}

/**
 * What `placed`'s text is drawn on: its section's colours and the nearest background, or a picture
 * one of them draws behind its content, or what one draws itself on, as the catalogue says (#670,
 * #1641).
 */
function surfaceUnder(
  { site, catalogue }: CheckInput,
  placed: Pick<PlacedValue, "ancestors" | "node">,
): Surface {
  const { looks } = site.theme;
  const nodes: readonly NodeDoc[] = [...placed.ancestors, placed.node];
  const chain = nodes.map((node) => valuesWithLook(node.props, looks?.[node.type]));
  const facts = {
    componentOf: (type: string) => catalogue[type],
    valuesOf: (node: NodeDoc) => valuesWithLook(node.props, looks?.[node.type]),
  };
  return surfaceOf(
    site.theme,
    chain,
    (at) => {
      const component = catalogue[nodes[at]?.type ?? ""];
      const values = chain[at];
      return (
        component !== undefined && values !== undefined && drawsPictureBehind(component, values)
      );
    },
    (at) => {
      const node = nodes[at];
      return node === undefined ? undefined : ownSurfaceOf(facts, node, nodes[at - 1]);
    },
  );
}

/**
 * Colours that are hard to read together (WCAG AA, 2.1): the theme's pairs the Theme panel warns
 * about; text coloured with a theme colour (2.25) that fails 4.5:1; and an element's text colour
 * (a Heading's colour, Appearance's text colour, a section's title's or subtitle's) that fails what
 * text of its size needs, as the colour field measures it (`colourUseOf`): 3:1 for a large heading,
 * 4.5:1 for other text.
 * A graphic component's colour (an Icon's, Social links' logos) needs 3:1, as graphics do (WCAG
 * 1.4.11), whatever its field is called. Each is measured on what the text is drawn on, a Reversed
 * section's colours or an Appearance background (#670); on a gradient, on its end where it's
 * hardest to read, with a theme text colour that reads on both (CT-13). Nothing is measured over a
 * picture drawn
 * behind the content (a section's background image, a Hero's in its background layout), whose
 * colours can't be known. Site Check has no rule for those: the Edit panel's overlay field warns
 * when a section's text is hard to read over its background image (2.26, `overlay-warning.ts`).
 * *Should fix* at most, never *Must fix* (F-CHK-1): contrast is a guideline the owner may weigh.
 */
export const contrastRule: CheckRule = {
  id: "contrast",
  level: "should",
  check: (input) => {
    const { theme } = input.site;
    const found: Finding[] = contrastIssues(theme).map((issue) => ({
      key: `${issue.palette}/${issue.background}/${issue.foreground}`,
      place: { kind: "theme", setting: settingToFix(issue) },
      values: {
        palette: issue.palette,
        background: issue.background,
        foreground: issue.foreground,
        ratio: issue.ratio,
        required: issue.required,
      },
    }));
    // The person's own colours (TC-1a, #1217) are measured where an element uses one, below, and
    // never on their own: a pale colour kept for backgrounds isn't hard to read until it's text.
    // One walk for both: rich text's colour marks, and the fields that colour text.
    const marks = (placed: PlacedValue) => {
      if (typeof placed.value !== "string") return;
      let surface: Surface | undefined;
      for (const [, name = ""] of placed.value.matchAll(/<span class="(text-[a-z-]+)"/g)) {
        const role = MARK_COLORS.get(name);
        if (role === undefined) continue;
        surface ??= surfaceUnder(input, placed);
        if (surface.overPicture) return;
        const shown = resolveColorRef(theme, role, surface.palette);
        if (shown === undefined) continue;
        const ratio = contrastOn(surface, shown.color);
        if (ratio < AA_TEXT) {
          found.push({
            key: `${fieldKey(placed)}/${role}`,
            place: elementPlace(placed),
            values: {
              foreground: role,
              ratio: Math.floor(ratio * 100) / 100,
              required: AA_TEXT,
              ...onGradient(input, surface, AA_TEXT),
            },
          });
          break;
        }
      }
    };
    eachFieldValue(input, ["richtext", "color"], (placed) => {
      if (!Object.hasOwn(COLOUR_FIELDS, placed.field)) {
        // A colour field's value is never rich text: only rich text has marks to read.
        marks(placed);
        return;
      }
      const component = input.catalogue[placed.node.type];
      const use = colourUseOf(component, placed.field, {
        ...component?.defaults,
        ...valuesWithLook(placed.node.props, theme.looks?.[placed.node.type]),
      });
      if (use === undefined) return;
      // As the desktop shows it, where most pages are read.
      const ref = resolveResponsive(placed.value as Responsive<unknown>, "desktop");
      if (typeof ref !== "string") return;
      const surface = surfaceUnder(input, placed);
      if (surface.overPicture) return;
      const shown = resolveColorRef(theme, ref, surface.palette);
      if (shown === undefined) return;
      const ratio = contrastOn(surface, shown.color, shown.opacity);
      const required = use.graphic ? AA_LARGE : contrastNeeded(theme, use.styles);
      if (ratio < required) {
        const values = {
          foreground: ref,
          ratio: Math.floor(ratio * 100) / 100,
          required,
          ...onGradient(input, surface, required),
        };
        found.push({
          key: fieldKey(placed),
          place: elementPlace(placed),
          // An icon's or a logo's: the panel says so, as it needs less than text.
          values: use.graphic ? { ...values, drawn: "graphic" } : values,
        });
      }
    });
    return found;
  },
};

/** Whether `value`, an Appearance toggle's value, is on for any device. */
function onForAnyDevice(value: unknown): boolean {
  if (value === true) return true;
  if (!isResponsiveValue(value)) return false;
  return Object.values(value.$responsive).some((each) => each === true);
}

/**
 * Underlined text that isn't a link (2.25, ST-3), which visitors take for one: in rich text, or a
 * whole element underlined in its Appearance (2.22) on any device, unless it's a link itself (a
 * Button). A tip; it never blocks publishing.
 */
export const underlinedTextRule: CheckRule = {
  id: "underlinedText",
  level: "tip",
  check: (input) => {
    const { site, catalogue } = input;
    const found = new Map<string, Finding>();
    const exported = exportedPlaces(site);
    for (const { on, nodeId } of findUnderlinedText(site, { skipHidden: true })) {
      if (!exported(on)) continue;
      found.set(`${on}/${nodeId}`, {
        key: `${on}/${nodeId}`,
        place: { kind: "element", on, nodeId },
      });
    }
    eachFieldValue(input, ["toggle"], (placed) => {
      if (placed.field !== "lookUnderline" || !onForAnyDevice(placed.value)) return;
      // A link is underlined as one: an element that is a button (left out of the export without
      // its link), or whose link is set. An Image with no link and its caption underlined is still
      // found (#1541).
      const fields = Object.entries(catalogue[placed.node.type]?.fields ?? {});
      const isLink = ([name, field]: (typeof fields)[number]) =>
        field.kind === "link" && (field.button !== undefined || hasLink(placed.node.props[name]));
      if (fields.some(isLink)) return;
      const key = `${placed.on}/${placed.node.props.id}`;
      if (!found.has(key)) found.set(key, { key, place: elementPlace(placed) });
    });
    return [...found.values()];
  },
};
