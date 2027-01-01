import {
  type ColorRole,
  findUnderlinedText,
  hasLink,
  isResponsiveValue,
  type Responsive,
  resolveResponsive,
  TEXT_COLOR_CLASSES,
  valuesWithLook,
} from "@webforge/model";
import { COLOUR_FIELDS, colourUseOf } from "@webforge/site-components/catalogue-data";
import {
  AA_LARGE,
  AA_TEXT,
  type ContrastIssue,
  contrastIssues,
  contrastNeeded,
  contrastOn,
  readableTextColour,
  resolveColorRef,
  type SeenBehind,
  THEME_SETTINGS,
} from "@webforge/themes";
import {
  eachFieldValue,
  elementPlace,
  exportedPlaces,
  fieldKey,
  itemKey,
  notDrawnIn,
  type PlacedValue,
  placeInItem,
  unusedThere,
} from "../fields.js";
import { textThereIn } from "../text-there.js";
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
  behind: SeenBehind,
  required: number,
): Readonly<Record<string, string>> {
  if (behind.colours.length === 1) return {};
  const suggested = readableTextColour(input.site.theme, behind, required);
  return { on: "gradient", ...(suggested === undefined ? {} : { suggested }) };
}

/**
 * Colours that are hard to read together (WCAG AA, 2.1): the theme's pairs the Theme panel warns
 * about; text coloured with a theme colour (2.25) that fails 4.5:1; and an element's text colour
 * (a Heading's colour, Appearance's text colour, a section's title's or subtitle's) that fails what
 * text of its size needs, as the colour field measures it (`colourUseOf`): 3:1 for a large heading,
 * 4.5:1 for other text.
 * A graphic component's colour (an Icon's, Social links' logos) needs 3:1, as graphics do (WCAG
 * 1.4.11), whatever its field is called. Each is measured on the colours seen behind the text, as the
 * page draws it (`textDownTo`, #670, #3026); on a gradient, on its end where it's
 * hardest to read, with a theme text colour that reads on both (CT-13). Nothing is measured over a
 * picture drawn
 * behind the content (a section's background image, a Hero's in its background layout), whose
 * colours can't be known. Site Check has no rule for those: the Edit panel's overlay field warns
 * when a section's text is hard to read over its background image (2.26, `overlay-warning.ts`).
 * Text that goes with a Background, a gradient or a colour when hovered is measured there, and a Text
 * colour in the boxes it goes into, each said once on what was chosen (#2980, `hardToRead`).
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
    const { behindOf, hard } = textThereIn(input);
    const marks = (placed: PlacedValue) => {
      if (typeof placed.value !== "string") return;
      let there: ReturnType<typeof behindOf>;
      for (const [, name = ""] of placed.value.matchAll(/<span class="(text-[a-z-]+)"/g)) {
        const role = MARK_COLORS.get(name);
        if (role === undefined) continue;
        there ??= behindOf(placed);
        if (there === undefined) return;
        const shown = resolveColorRef(theme, role, "mark", there.palette);
        if (shown === undefined) continue;
        const behind = there.under(shown.color);
        const ratio = contrastOn(behind, shown.color);
        if (ratio < AA_TEXT) {
          found.push({
            key: `${fieldKey(placed)}/${role}`,
            place: elementPlace(placed),
            values: {
              foreground: role,
              ratio: Math.floor(ratio * 100) / 100,
              required: AA_TEXT,
              ...onGradient(input, behind, AA_TEXT),
            },
          });
          break;
        }
      }
    };
    const colours = (placed: PlacedValue) => {
      if (!Object.hasOwn(COLOUR_FIELDS, placed.field)) {
        // A colour field's value is never rich text: only rich text has marks to read.
        marks(placed);
        return;
      }
      const component = input.catalogue[placed.node.type];
      const use = colourUseOf(
        component,
        placed.field,
        valuesWithLook(placed.node.props, theme.looks?.[placed.node.type]),
      );
      if (use === undefined) return;
      // As the desktop shows it, where most pages are read.
      const ref = resolveResponsive(placed.value as Responsive<unknown>, "desktop");
      if (typeof ref !== "string") return;
      const there = behindOf(placed);
      if (there === undefined) return;
      const shown = resolveColorRef(theme, ref, "mark", there.palette);
      if (shown === undefined) return;
      const behind = there.under(shown.color, shown.opacity);
      const ratio = contrastOn(behind, shown.color, shown.opacity);
      const required = use.graphic ? AA_LARGE : contrastNeeded(theme, use.styles);
      if (ratio < required) {
        const values = {
          foreground: ref,
          ratio: Math.floor(ratio * 100) / 100,
          required,
          ...onGradient(input, behind, required),
        };
        found.push({
          key: fieldKey(placed),
          place: elementPlace(placed),
          // An icon's or a logo's: the panel says so, as it needs less than text.
          values: use.graphic ? { ...values, drawn: "graphic" } : values,
        });
      }
    };
    eachFieldValue(input, ["richtext", "color"], colours, hard.look);
    // Text no one chose a colour for, or that a chosen one goes with into a box (#2980): said once,
    // on what was chosen.
    for (const each of hard.found()) {
      const { on, node, field, how, ratio, needed, graphic, gradient, suggested } = each;
      found.push({
        key: `${on}/${node.props.id}/${field}/${how}`,
        place: elementPlace({ on, node }),
        values: {
          ratio: Math.floor(ratio * 100) / 100,
          required: needed,
          how,
          ...(graphic ? { drawn: "graphic" } : {}),
          ...(gradient ? { on: "gradient" } : {}),
          ...(suggested === undefined ? {} : { suggested }),
        },
      });
    }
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
    for (const { on, nodeId, item } of findUnderlinedText(site, {
      skipHidden: true,
      notDrawn: notDrawnIn(input),
    })) {
      if (!exported(on)) continue;
      // An item's own finding, by its id, beside its element's (#2942).
      const key = item === undefined ? `${on}/${nodeId}` : `${on}/${nodeId}/${itemKey(item)}`;
      found.set(key, { key, place: { kind: "element", on, nodeId, ...placeInItem(item) } });
    }
    eachFieldValue(input, ["toggle"], (placed) => {
      if (placed.field !== "lookUnderline" || !onForAnyDevice(placed.value)) return;
      // A link is underlined as one: an element that is a button (left out of the export without
      // its link), or whose link is set. An Image with no link and its caption underlined is still
      // found (#1541).
      const fields = Object.entries(catalogue[placed.node.type]?.fields ?? {});
      const isLink = ([name, field]: (typeof fields)[number]) =>
        field.kind === "link" &&
        (field.button !== undefined || hasLink(placed.node.props[name])) &&
        !unusedThere(site, placed, name);
      if (fields.some(isLink)) return;
      const key = `${placed.on}/${placed.node.props.id}`;
      if (!found.has(key)) found.set(key, { key, place: elementPlace(placed) });
    });
    return [...found.values()];
  },
};
