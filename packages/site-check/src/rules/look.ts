import {
  type Breakpoint,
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
  type ColourUse,
  colourUseOf,
} from "@webforge/site-components/catalogue-data";
import { type ContrastIssue, contrastIssues, THEME_SETTINGS } from "@webforge/themes";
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
import { type HardToRead, ownColourHard, rowsOf, type Said } from "../hard-to-read.js";
import { inSteps } from "../steps.js";
import { textThereIn } from "../text-there.js";
import type { CheckRule, Finding, FindingPlace } from "../types.js";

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
 * Each is measured as a computer shows it, then as a tablet and a phone do where a colour on it or round
 * it is another there, which has a row of its own unless it's the same fault (#3031, `rowsOf`).
 * *Should fix* at most, never *Must fix* (F-CHK-1): contrast is a guideline the owner may weigh.
 */
export const contrastRule: CheckRule = {
  id: "contrast",
  level: "should",
  ...inSteps(function* (input) {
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
    const { devicesAt, behindOf, hard } = textThereIn(input);
    /** The colour of `placed` on `device` where it's hard to read there, and the colour itself. */
    const ownIn = (placed: PlacedValue, use: ColourUse, ref: string, device: Breakpoint) => {
      const behind = behindOf(placed, device);
      const fault = behind && ownColourHard(theme, placed, use, ref, behind, device);
      return fault && { ...fault, ref };
    };
    const own = (
      placed: PlacedValue,
      faults: readonly (HardToRead & { readonly ref: string })[],
    ) => {
      const refs = new Map(faults.map(({ by, ref }) => [by, ref]));
      const isMark = !Object.hasOwn(COLOUR_FIELDS, placed.field);
      for (const rows of rowsOf(faults)) {
        found.push(
          ...findingsOf(elementPlace(placed), rows, ({ by }) => {
            const foreground = refs.get(by) ?? "";
            const key = isMark ? `${fieldKey(placed)}/${foreground}` : fieldKey(placed);
            return { key, values: { foreground } };
          }),
        );
      }
    };
    const marks = (placed: PlacedValue) => {
      if (typeof placed.value !== "string") return;
      const refs = [...placed.value.matchAll(/<span class="(text-[a-z-]+)"/g)].flatMap(
        ([, name = ""]) => MARK_COLORS.get(name) ?? [],
      );
      if (refs.length === 0) return;
      // The first in each text that's hard to read, on each device.
      const faults = devicesAt(placed).flatMap((device) => {
        for (const ref of refs) {
          const fault = ownIn(placed, MARK_USE, ref, device);
          if (fault !== undefined) return [fault];
        }
        return [];
      });
      own(placed, faults);
    };
    const colours = (placed: PlacedValue) => {
      if (!Object.hasOwn(COLOUR_FIELDS, placed.field)) {
        // A colour field's value is never rich text: only rich text has marks to read.
        marks(placed);
        return;
      }
      const use = colourUseOf(
        input.catalogue[placed.node.type],
        placed.field,
        valuesWithLook(placed.node.props, theme.looks?.[placed.node.type]),
      );
      if (use === undefined) return;
      const faults = devicesAt(placed).flatMap((device) => {
        const ref = resolveResponsive(placed.value as Responsive<unknown>, device);
        return typeof ref === "string" ? (ownIn(placed, use, ref, device) ?? []) : [];
      });
      own(placed, faults);
    };
    // The walk alone first, which is quick, then a text at a time (#3072). The walk uses its list of
    // what holds an element again, so each text keeps a copy.
    const work: (() => void)[] = [];
    let ancestors: readonly NodeDoc[] = [];
    eachFieldValue(
      input,
      ["richtext", "color"],
      (placed) => {
        const each = { ...placed, ancestors };
        work.push(() => colours(each));
      },
      (placed) => {
        ancestors = [...placed.ancestors];
        const each = { ...placed, ancestors };
        work.push(() => hard.look(each));
      },
    );
    for (const each of work) {
      yield;
      each();
    }
    // Text no one chose a colour for, or that a chosen one goes with into a box (#2980): said once,
    // on what was chosen.
    for (const [on, faults] of hard.found) {
      for (const rows of rowsOf(faults)) {
        const node = (rows.computer ?? rows.small)?.node;
        if (node === undefined) continue;
        found.push(
          ...findingsOf(elementPlace({ on, node }), rows, ({ field, how, part }) => ({
            key: `${on}/${node.props.id}/${field}/${how}`,
            values: { how, ...(part === undefined ? {} : { part }) },
          })),
        );
      }
    }
    return found;
  }),
};

/** What a colour mark in rich text needs: text's, whatever the size it's set in. */
const MARK_USE: ColourUse = { graphic: false, styles: [] };

/**
 * The findings for a field's {@link rowsOf}, both `place`, each with the key and the facts `said` gives it:
 * a smaller device's has a key of its own, so ignoring one never hides the other, and waits for the
 * computer's (#3031).
 */
function findingsOf(
  place: FindingPlace,
  { computer, small }: ReturnType<typeof rowsOf>[number],
  said: (row: Said) => Required<Pick<Finding, "key" | "values">>,
): Finding[] {
  const findingOf = (row: Said): Finding & { readonly key: string } => {
    const { key, values } = said(row);
    const { ratio, needed, graphic, gradient, suggested, only } = row;
    return {
      key,
      place,
      values: {
        ...values,
        ratio: Math.floor(ratio * 100) / 100,
        required: needed,
        // An icon's or a logo's: the panel says so, as it needs less than text.
        ...(graphic ? { drawn: "graphic" } : {}),
        ...(gradient ? { on: "gradient" } : {}),
        ...(suggested === undefined ? {} : { suggested }),
        ...(only === undefined ? {} : { device: only }),
      },
    };
  };
  const first = computer && findingOf(computer);
  if (small === undefined || small.device === "desktop") return first === undefined ? [] : [first];
  const other = findingOf(small);
  const shown = place.kind === "element" ? { ...place, device: small.device } : place;
  return [
    ...(first === undefined ? [] : [first]),
    {
      ...other,
      key: `${other.key}/small`,
      place: shown,
      ...(first === undefined ? {} : { waitsFor: first.key }),
    },
  ];
}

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
