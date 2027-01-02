import {
  Button,
  ColourPicker,
  type FieldRenderer,
  type FieldRendererProps,
  Input,
  Select,
  Swatch,
  SwatchField,
  type SwatchOption,
  ToggleGroup,
  ToggleGroupItem,
  useEditorLevel,
} from "@webforge/editor-ui";
import { t as appText, reason } from "@webforge/i18n";
import { type ComponentMessageKey, componentReason, plural, t } from "@webforge/i18n/components";
import {
  COLOR_ROLES,
  type ColorRef,
  type ColorRole,
  colorFieldsIn,
  formatColorRef,
  type Oklch,
  OPACITY_STEPS,
  OWN_COLOR_NAME_MAX,
  OWN_COLOR_PREFIX,
  oneOffColours,
  parseColorRef,
  SHADE_STEPS,
  SHADED_ROLES,
  type ShadeStep,
  type SiteDoc,
  sameJson,
} from "@webforge/model";
import type { Said } from "@webforge/site-check";
import {
  type ColourUse,
  colourUseOf,
  isGroundField,
  type TextThere,
  THEMES,
  textDownTo,
} from "@webforge/site-components";
import {
  AA_LARGE,
  contrastNeeded,
  contrastOn,
  hexOf,
  hexToOklch,
  nearestReadable,
  oklchCss,
  readableTextColour,
  resolveColorRef,
  resolveTextColour,
  type SeenBehind,
  seenBehind,
} from "@webforge/themes";
import { type FormEvent, useId, useState } from "react";
import { type StoreApi, useStore } from "zustand";
import type { EditorSession } from "../../editor/editor-session.js";
import { useDocument, useUi } from "../../editor/use-document.js";
import { reportFailure } from "../../log.js";
import { type SavingFirst, SavingFirstNote, useSavingFirst } from "../../shell/SavingFirstNote.js";
import { ShadeButton } from "../ShadeButton.js";
import { type ShortfallWords, shortfallWords } from "./contrast-words.js";

/**
 * How a colour field makes a one-off colour one of the person's colours (TC-3, #1221): the theme's
 * own edits, which the theme area makes it (`oneOffToOwn`).
 */
export type OneOffToOwn = {
  /** How many times one-off `hex` is used across `site`, at any opacity. */
  readonly uses: (site: SiteDoc, hex: string) => number;
  /**
   * Makes one-off `hex` the person's colour `name`, every use of it a reference to it, keeping
   * its opacity: one step. False if it couldn't be: the theme has as many colours as it takes.
   */
  readonly add: (hex: string, name: string) => Promise<boolean>;
  /** The one-offs the person said *Not Now* to, which aren't offered again while the window is open. */
  readonly declined: StoreApi<readonly string[]>;
  /**
   * Whether an add waits while Version History saves a version first (4.6, #1949): the first
   * change of an opening that asks nothing. Add to Your Colours says so meanwhile.
   */
  readonly saving: SavingFirst;
};

/** What the colour field needs besides its field's props. */
export type ColourFieldContext = {
  readonly session: Pick<EditorSession, "history" | "library" | "ui">;
  /**
   * Offers to make a one-off one of the person's colours (TC-3): the second time it's used, and
   * from the picker for any one-off. None where it can't be (a look, *Style this ‹kind›…*).
   */
  readonly toOwn?: OneOffToOwn | undefined;
  /**
   * The theme's colours only, without _Another colour…_: a look's, which a one-off doesn't belong
   * to (ADR 0009).
   */
  readonly themeOnly?: boolean | undefined;
  /**
   * What the field of this name colours on the element being edited (#2945): text, in which text
   * styles, or a drawing, which set how much contrast it needs; nothing for a colour that's
   * neither, such as a background's, which gets no warning. By the name alone while not given.
   */
  readonly use?: ((name: string) => ColourUse | undefined) | undefined;
  /**
   * The element's text where it is, without a colour of its own (#3026): what's behind it, and the
   * colour *Text* (`default`) draws it in, which on a Background is the one that goes with that
   * (#2974). One for each kind of place a shared section has, as it's measured where it's hardest to
   * read, each on the device shown, as the field's value is. The page's while none is known.
   */
  readonly there?: (() => readonly [TextPlace, ...TextPlace[]]) | undefined;
  /**
   * The text that can't be read by the field of this name (#2980): on the Background or the gradient
   * it's for, with the pointer on it, or in the boxes this Text colour goes into; or by this colour
   * itself on another device than the one shown (#3031). None where that isn't known, as in a look.
   */
  readonly hardText?: ((name: string) => HardText | undefined) | undefined;
};

/** What a colour field's warning says of a text. */
export type HardText = Pick<
  Said,
  "how" | "part" | "ratio" | "needed" | "graphic" | "gradient" | "suggested" | "only"
>;

/** What a colour field reads of a place its text is in. */
type TextPlace = Pick<TextThere, "rest" | "palette">;

/**
 * The names people see for the theme's colour roles (glossary, 23 Oct 2026): Brand, Accent and the
 * second accent, Surface and Text. The model keeps daisyUI's names.
 */
const ROLE_NAMES: Partial<Record<ColorRole, ComponentMessageKey>> = {
  primary: "colour.role.brand",
  secondary: "colour.role.accent",
  accent: "colour.role.secondAccent",
  "base-100": "colour.role.surface",
  "base-content": "colour.role.text",
};

/**
 * A theme colour ref by the names people see (CT-13): "Text", "Brand, shade 100"; a role without a
 * name here, or a colour of its own, as stored. What the warning and Site Check suggest for text on
 * a gradient, one of Text, Brand, Accent and Second accent.
 */
export function colourRefName(ref: string): string {
  const parsed = parseColorRef(ref);
  const key =
    parsed !== undefined && "role" in parsed.base ? ROLE_NAMES[parsed.base.role] : undefined;
  if (parsed === undefined || key === undefined) return ref;
  const colour = t(key);
  return parsed.shade === undefined
    ? colour
    : t("colour.shadeOf", { colour, step: String(parsed.shade) });
}

/** The base choice that stands for a field's own colour, off the theme. */
const CUSTOM = "custom";

/**
 * A colour ref, read: `default` (the element's own colour) is the theme's text colour; a field
 * offering {@link THEMES}, which leaves the colour as the item draws it (2.22), has none while it's that, or unset, or `default` where it doesn't offer
 * that as a choice of its own, as an Icon's does (#3009).
 */
function readRef(value: unknown, options: readonly string[]): ColorRef | undefined {
  if (
    options.includes(THEMES) &&
    (value === THEMES ||
      value === undefined ||
      (value === "default" && !options.includes("default")))
  ) {
    return undefined;
  }
  if (value === "default") return { base: { role: "base-content" } };
  return typeof value === "string" ? parseColorRef(value) : undefined;
}

/** The base swatch a ref is on: its role (or `default`, offered as the text colour), or custom. */
function baseKey(ref: ColorRef | undefined, options: readonly string[]): string | undefined {
  if (ref === undefined) return undefined;
  if ("hex" in ref.base) return CUSTOM;
  if ("own" in ref.base) return `${OWN_COLOR_PREFIX}${ref.base.own}`;
  const { role } = ref.base;
  return role === "base-content" && options.includes("default") ? "default" : role;
}

/**
 * `ref` as the field stores it: the theme's text colour, plain, as `default` where the field
 * offers that (so it stays the element's own colour), anything else as a colour ref.
 */
function storedRef(ref: ColorRef, options: readonly string[]): string {
  const plainText =
    "role" in ref.base &&
    ref.base.role === "base-content" &&
    ref.shade === undefined &&
    ref.opacity === undefined;
  return plainText && options.includes("default") ? "default" : formatColorRef(ref);
}

/** The role a field option names: its own, or the text colour for `default`. */
function roleOfOption(value: string): ColorRole | undefined {
  if (value === "default") return "base-content";
  return (COLOR_ROLES as readonly string[]).includes(value) ? (value as ColorRole) : undefined;
}

const isShaded = (role: ColorRole) => (SHADED_ROLES as readonly string[]).includes(role);

/**
 * A contrast ratio as the warning shows it: rounded down to one decimal, so a ratio that fails
 * never reads as the one it needs (4.46 shows as 4.4, not 4.5).
 */
export const shownRatio = (ratio: number) => (Math.floor(ratio * 10) / 10).toFixed(1);

/** A colour field's warning for each shortfall: Simple mode's with no ratio (#1738). */
const FIELD_WORDS: ShortfallWords = {
  text: {
    simple: () => t("field.color.lowContrastSimple"),
    advanced: ({ ratio, needed }) => t("field.color.lowContrast", { ratio, needed }),
  },
  graphic: {
    simple: () => t("field.color.lowContrastGraphicSimple"),
    advanced: ({ ratio, needed }) => t("field.color.lowContrastGraphic", { ratio, needed }),
  },
  graphicHovered: {
    simple: () => t("field.color.iconHoveredSimple"),
    advanced: ({ ratio, needed }) => t("field.color.iconHovered", { ratio, needed }),
  },
  graphicInBox: {
    simple: () => t("field.color.iconInBoxSimple"),
    advanced: ({ ratio, needed }) => t("field.color.iconInBox", { ratio, needed }),
  },
  gradient: {
    simple: () => t("field.color.lowContrastGradientSimple"),
    advanced: ({ ratio, needed }) => t("field.color.lowContrastGradient", { ratio, needed }),
  },
  gradientSuggested: {
    simple: ({ suggested = "" }) =>
      t("field.color.lowContrastGradientSuggestedSimple", { colour: suggested }),
    advanced: ({ ratio, needed, suggested = "" }) =>
      t("field.color.lowContrastGradientSuggested", { ratio, needed, colour: suggested }),
  },
  hovered: {
    simple: () => t("field.color.textHoveredSimple"),
    advanced: ({ ratio, needed }) => t("field.color.textHovered", { ratio, needed }),
  },
  title: {
    simple: () => t("field.color.titleHoveredSimple"),
    advanced: ({ ratio, needed }) => t("field.color.titleHovered", { ratio, needed }),
  },
  subtitle: {
    simple: () => t("field.color.subtitleHoveredSimple"),
    advanced: ({ ratio, needed }) => t("field.color.subtitleHovered", { ratio, needed }),
  },
  inBox: {
    simple: () => t("field.color.textInBoxSimple"),
    advanced: ({ ratio, needed }) => t("field.color.textInBox", { ratio, needed }),
  },
};

/** The same for a Background's or a gradient's field, whose text is another's (#2980). */
const GROUND_WORDS: ShortfallWords = {
  ...FIELD_WORDS,
  text: {
    simple: () => t("field.color.textOnSimple"),
    advanced: ({ ratio, needed }) => t("field.color.textOn", { ratio, needed }),
  },
  graphic: {
    simple: () => t("field.color.iconOnSimple"),
    advanced: ({ ratio, needed }) => t("field.color.iconOn", { ratio, needed }),
  },
  gradient: {
    simple: () => t("field.color.textOnGradientSimple"),
    advanced: ({ ratio, needed }) => t("field.color.textOnGradient", { ratio, needed }),
  },
  gradientSuggested: {
    simple: ({ suggested = "" }) =>
      t("field.color.textOnGradientSuggestedSimple", { colour: suggested }),
    advanced: ({ ratio, needed, suggested = "" }) =>
      t("field.color.textOnGradientSuggested", { ratio, needed, colour: suggested }),
  },
};

/**
 * The Edit panel's colour field (1.37, UX-25, ADR 0009): the theme's colours as swatches, as this
 * site shows them, by their glossary names, and under *Your colours* the person's own (TC-1b); then
 * a shade of the one chosen, and its opacity. In
 * either mode (TC-2, #1219), _Another colour…_: one of the field's own (hex), chosen in the colour
 * picker, which offers the site's other one-off colours, marked off the theme, which theme changes
 * leave as it is; a shade of it that reads is suggested when it doesn't. Below them, a warning
 * when the colour is a text's or a drawing's (`use`, #2945) and hard to read on the page (below
 * what WCAG AA asks of text of its size, `contrastNeeded`, or 3:1 of an icon or logo), measured on
 * the colours seen behind it, as the page draws it (`textDownTo`, #670, #3026); none over a
 * picture behind the content (a section's background image, a Hero's), whose colours can't be
 * known. A Background's, a gradient's or a hovered colour's field warns the same way about the text
 * that can't be read on it (`hardText`, #2980). Each choice is one change.
 */
export function ColourField({
  id,
  labelId,
  name,
  field,
  value,
  onChange,
  onCommit,
  disabled = false,
  session,
  toOwn,
  themeOnly = false,
  use: colourUse = byName,
  there = onPage,
  hardText,
}: FieldRendererProps<"color"> & ColourFieldContext) {
  const theme = useDocument(session, (site) => site.theme);
  // Simple mode's warning has no ratio (UI rules §8.3, #1738).
  const advanced = useEditorLevel() === "advanced";
  const shadeLabelId = useId();
  const opacityId = useId();
  const customId = useId();
  const options = field.options.map((option) => option.value);
  const ref = readRef(value, options);
  const base = ref === undefined && options.includes(THEMES) ? THEMES : baseKey(ref, options);
  const hex = ref !== undefined && "hex" in ref.base ? ref.base.hex : undefined;
  const role = ref !== undefined && "role" in ref.base ? ref.base.role : undefined;
  const own = ref !== undefined && "own" in ref.base ? ref.base.own : undefined;

  // The one-off used twice or more is offered as one of the person's colours (TC-3); and any one-off
  // the person asks to add, from the picker or the button.
  const declined = useStore(toOwn?.declined ?? NONE_DECLINED);
  const [asked, setAsked] = useState<string | undefined>(undefined);
  // Counted only while the offer could show: not for a colour the person said Not Now to.
  const uses = useDocument(session, (site) =>
    hex === undefined || toOwn === undefined || (declined.includes(hex) && asked !== hex)
      ? 0
      : toOwn.uses(site, hex),
  );
  const offering =
    hex !== undefined &&
    toOwn !== undefined &&
    (asked === hex || (uses >= 2 && !declined.includes(hex)));

  /** One choice: the new colour, stored, and the end of the change. */
  const choose = (next: ColorRef) => {
    onChange(storedRef(next, options));
    onCommit();
  };
  const withOpacity = (next: ColorRef): ColorRef =>
    ref?.opacity === undefined ? next : { ...next, opacity: ref.opacity };

  const swatches: SwatchOption[] = field.options.map((option) => {
    const optionRole = roleOfOption(option.value);
    if (optionRole === undefined) return option;
    const name = ROLE_NAMES[optionRole];
    return {
      value: option.value,
      label: name === undefined ? option.label : t(name),
      colour: oklchCss(theme.colors[optionRole]),
    };
  });
  // A colour of the field's own, in either mode (TC-2): what it costs is shown, not forbidden.
  if (!themeOnly) {
    swatches.push({
      value: CUSTOM,
      label: t("colour.custom"),
      // Until one is chosen: the way to choose a colour, not a choice of none (#1822).
      empty: "choose",
      ...(hex === undefined ? {} : { colour: hex }),
    });
  }
  // The person's own colours (TC-1b, #1218), under a heading of their own, by their names in the
  // theme; one no longer in it shows as the field has it, to choose another.
  const ownColors = theme.ownColors ?? [];
  const ownColour = ownColors.find((each) => each.id === own);
  const owns: SwatchOption[] = ownColors.map((each) => ({
    value: `${OWN_COLOR_PREFIX}${each.id}`,
    label: each.name,
    colour: oklchCss(each.color),
  }));
  if (own !== undefined && ownColour === undefined) {
    owns.push({ value: `${OWN_COLOR_PREFIX}${own}`, label: t("colour.ownGone") });
  }
  const [firstOwn, ...otherOwns] = owns;
  if (firstOwn !== undefined) {
    swatches.push({ ...firstOwn, heading: t("colour.yourColours") }, ...otherOwns);
  }
  // What a shade is of: a theme colour that has shades, or one of the person's own colours.
  const shaded: ColorRef["base"] | undefined =
    role !== undefined && isShaded(role)
      ? { role }
      : own !== undefined && ownColour !== undefined
        ? { own }
        : undefined;

  // Drawn again when either answer is another: Undo changes what's round the selected element, or a
  // text in it, with nothing of this field's own changed (#2980).
  useDocument(
    session,
    () => [there(), { ...(name === undefined ? undefined : hardText?.(name)), node: undefined }],
    sameJson,
  );
  // And when another device is shown, on which either can be another (#3031).
  useUi(session, ({ viewport }) => viewport);
  // On what the text is drawn on, in those colours (#670); none over a picture.
  const places = there();
  const [{ palette }] = places;
  const drawnAs = name !== undefined && isGroundField(name) ? "ground" : "mark";
  const shown =
    ref === undefined ? undefined : resolveColorRef(theme, formatColorRef(ref), drawnAs, palette);
  // Measured as it's drawn there, though the swatch shows the theme's text colour.
  const inPlaces = places.map((each) => ({
    behind: seenBehind(theme, each.rest, each.palette),
    drawn: value === "default" ? resolveTextColour(theme, each.rest, each.palette) : shown,
  }));
  const { behind, drawn } = hardestOf(inPlaces) ?? {};
  // Text or a drawing, which is measured; a background's or a border's colour is neither (#2945).
  const use = name === undefined ? undefined : colourUse(name);
  // On a gradient, on the end where it's hardest to read (CT-13).
  const onGradient = behind !== undefined && behind.colours.length > 1;
  const ratio =
    use === undefined || drawn === undefined || behind === undefined
      ? undefined
      : contrastOn(behind, drawn.color, drawn.opacity);
  const graphic = use?.graphic === true;
  const needed = graphic ? AA_LARGE : contrastNeeded(theme, use?.styles ?? []);
  /** Text that's hard to read by this colour, though it isn't that text's own there (#2980). */
  const textWarning = () => {
    const hard = name === undefined ? undefined : hardText?.(name);
    if (hard === undefined) return undefined;
    return shortfallWords(
      {
        ratio: shownRatio(hard.ratio),
        needed: hard.needed,
        graphic: hard.graphic,
        gradient: hard.gradient,
        where: hard.how === "hovered" || hard.how === "inBox" ? hard.how : undefined,
        part: hard.part,
        only: hard.only,
        suggested: hard.suggested === undefined ? undefined : colourRefName(hard.suggested),
      },
      advanced,
      hard.how === "own" ? FIELD_WORDS : GROUND_WORDS,
    );
  };
  const ownWarning = (() => {
    if (ratio === undefined || ratio >= needed) return undefined;
    // A theme text colour that reads on both ends of a gradient, if one does.
    const suggested =
      onGradient && !graphic ? readableTextColour(theme, behind, needed) : undefined;
    return shortfallWords(
      {
        ratio: shownRatio(ratio),
        needed,
        graphic,
        gradient: onGradient,
        suggested: suggested === undefined ? undefined : colourRefName(suggested),
      },
      advanced,
      FIELD_WORDS,
    );
  })();
  const warning = ownWarning ?? textWarning();
  // For a one-off that's hard to read, its nearest shade that reads (TC-2), as the Theme tab
  // suggests for a theme colour (#1174).
  const readable =
    ownWarning === undefined || hex === undefined || behind === undefined
      ? undefined
      : nearestReadable(hexToOklch(hex), (shade) => {
          const as = { color: shade, opacity: shown?.opacity };
          const worst = hardestOf(inPlaces.map((each) => ({ ...each, drawn: as })));
          return worst !== undefined && contrastOn(worst.behind, shade, as.opacity) >= needed;
        });
  const readableHex = readable === undefined ? undefined : hexOf(readable);
  const darker = readable !== undefined && hex !== undefined && readable.l < hexToOklch(hex).l;

  return (
    <div className="flex flex-col gap-2">
      <SwatchField
        id={id}
        labelId={labelId}
        options={swatches}
        value={base}
        disabled={disabled}
        onChoose={(next) => {
          if (next === THEMES) {
            onChange(THEMES);
            onCommit();
            return;
          }
          if (next === CUSTOM) {
            // A colour of its own starts from the one it shows now, to adjust from there.
            const start = hex ?? hexOf(shown?.color ?? theme.colors["base-content"]);
            choose(withOpacity({ base: { hex: start } }));
            return;
          }
          if (next.startsWith(OWN_COLOR_PREFIX)) {
            // At its own colour, the opacity kept, as a theme colour's is.
            choose(withOpacity({ base: { own: next.slice(OWN_COLOR_PREFIX.length) } }));
            return;
          }
          const nextRole = roleOfOption(next);
          if (nextRole !== undefined) choose(withOpacity({ base: { role: nextRole } }));
        }}
        warning={warning}
      />
      {hex === undefined ? null : (
        <div className="flex flex-col gap-1">
          <label htmlFor={customId} className="text-xs text-muted-foreground">
            {t("colour.customHex")}
          </label>
          {/* One step, once the picker closes on another colour (5.26). It offers the site's
              one-off colours, read from the site as it opens (TC-2). */}
          <ColourPicker
            id={customId}
            className="w-16"
            disabled={disabled}
            value={hex}
            colours={() =>
              oneOffColours(
                session.history.document.getState(),
                colorFieldsIn(session.library.components),
              )
            }
            onChoose={(next) => choose(withOpacity({ base: { hex: next } }))}
            onAddToColours={toOwn === undefined ? undefined : setAsked}
          />
          {/* Not offered while the field can't be changed: a button with nothing to do. */}
          {readable === undefined || readableHex === undefined || disabled ? null : (
            <ShadeButton
              hex={readableHex}
              labelId={labelId}
              onClick={() => choose(withOpacity({ base: { hex: readableHex } }))}
            >
              {t(darker ? "colour.darker" : "colour.lighter")}
            </ShadeButton>
          )}
          <p className="m-0 text-xs text-muted-foreground">{t("colour.offTheme")}</p>
          {toOwn === undefined || disabled ? null : offering ? (
            <AddToColours
              key={hex}
              uses={uses}
              initialName={newColourName(theme.ownColors ?? [])}
              taken={(theme.ownColors ?? []).map((each) => each.name)}
              saving={toOwn.saving}
              onAdd={async (name) => {
                const added = await toOwn.add(hex, name);
                // Asked for this once: an undo back to the one-off doesn't open it again.
                if (added) setAsked(undefined);
                return added;
              }}
              onLater={() => {
                setAsked(undefined);
                if (!declined.includes(hex)) toOwn.declined.setState([...declined, hex], true);
              }}
            />
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="self-start"
              onClick={() => setAsked(hex)}
            >
              {t("colour.addToColours")}
            </Button>
          )}
        </div>
      )}
      {shaded === undefined ? null : (
        <div className="flex flex-col gap-1">
          <span id={shadeLabelId} className="text-xs text-muted-foreground">
            {t("colour.shade")}
          </span>
          <ToggleGroup
            type="single"
            aria-labelledby={shadeLabelId}
            className="flex w-full flex-wrap gap-0.5"
            disabled={disabled}
            value={ref?.shade === undefined ? "" : String(ref.shade)}
            onValueChange={(next) => {
              const shade = next === "" ? undefined : (Number(next) as ShadeStep);
              choose({
                base: shaded,
                ...(shade === undefined ? {} : { shade }),
                ...(ref?.opacity === undefined ? {} : { opacity: ref.opacity }),
              });
            }}
          >
            {SHADE_STEPS.map((step) => (
              <ToggleGroupItem
                key={step}
                value={String(step)}
                aria-label={t("colour.shadeStep", { step })}
                tooltip={t("colour.shadeStep", { step })}
                className="size-5 min-w-0 rounded-sm p-0 data-[state=on]:ring-2 data-[state=on]:ring-ring"
              >
                <Swatch
                  colour={oklchCss(
                    resolveColorRef(theme, formatColorRef({ base: shaded, shade: step }), drawnAs)
                      ?.color ?? theme.colors["base-content"],
                  )}
                  className="block size-full"
                />
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      )}
      {ref === undefined ? null : (
        <div className="flex items-center gap-2">
          <label htmlFor={opacityId} className="text-xs text-muted-foreground">
            {t("colour.opacity")}
          </label>
          <Select
            id={opacityId}
            className="h-7 w-24 text-xs"
            disabled={disabled}
            options={[100, ...[...OPACITY_STEPS].reverse()].map((step) => ({
              value: String(step),
              label: t("colour.opacityStep", { step }),
            }))}
            value={ref.opacity === undefined ? "100" : String(ref.opacity)}
            onChange={(event) => {
              const opacity = Number(event.target.value);
              choose({
                base: ref.base,
                ...(ref.shade === undefined ? {} : { shade: ref.shade }),
                ...(opacity === 100 ? {} : { opacity: opacity as (typeof OPACITY_STEPS)[number] }),
              });
            }}
          />
        </div>
      )}
    </div>
  );
}

/** Text straight on the page, for an element that isn't known. */
const onPage = () =>
  [textDownTo([], { componentOf: () => undefined, valuesOf: (node) => node.props })] as const;

/** What's drawn in one place, and what's behind it there: neither where it can't be known. */
type InPlace = {
  readonly behind: SeenBehind | undefined;
  readonly drawn: { readonly color: Oklch; readonly opacity?: number | undefined } | undefined;
};

/** The one of `places` where what's drawn is hardest to read; none where one can't be known. */
function hardestOf(places: readonly InPlace[]) {
  const known = places.flatMap(({ behind, drawn }) =>
    behind === undefined || drawn === undefined
      ? []
      : [{ behind, drawn, ratio: contrastOn(behind, drawn.color, drawn.opacity) }],
  );
  if (known.length < places.length) return undefined;
  return known.sort((one, other) => one.ratio - other.ratio)[0];
}

/** What a field colours by its name alone, for a kind that isn't known. */
const byName = (name: string) => colourUseOf(undefined, name, {});

/** No colour declined: for a field that offers none. The same list each time it's read. */
const NONE: readonly string[] = [];
const NONE_DECLINED: StoreApi<readonly string[]> = {
  getState: () => NONE,
  getInitialState: () => NONE,
  setState: () => undefined,
  subscribe: () => () => undefined,
};

/** A new colour's name: "Colour 3", the first number no colour of the person's has (TC-3). */
export function newColourName(colours: readonly { readonly name: string }[]): string {
  const taken = new Set(colours.map((each) => each.name));
  for (let n = colours.length + 1; ; n++) {
    const name = t("colour.newName", { n });
    if (!taken.has(name)) return name;
  }
}

/**
 * The offer to make a one-off one of the person's colours (TC-3, #1221): why, its name, which can
 * be changed there and then, *Add to Your Colours* and *Not Now*, which leaves it as it is. Says
 * so when the theme has as many colours as it takes.
 */
export function AddToColours({
  uses,
  initialName,
  taken,
  saving,
  onAdd,
  onLater,
}: {
  readonly uses: number;
  readonly initialName: string;
  /** The names the person's colours have: a new one can't repeat one, whatever its case. */
  readonly taken: readonly string[];
  /** Whether an add waits for a version to be saved first (#1949): see {@link OneOffToOwn}. */
  readonly saving: SavingFirst;
  readonly onAdd: (name: string) => Promise<boolean>;
  readonly onLater: () => void;
}) {
  const savingFirst = useSavingFirst(saving);
  const nameId = useId();
  const titleId = useId();
  const problemId = useId();
  const [name, setName] = useState(initialName);
  const [adding, setAdding] = useState(false);
  /** An add that waits while Version History saves a version first (#1949). */
  const waitingForVersion = adding && savingFirst;
  // Why Add is off: waiting for a version to be saved first (#1949), or no name.
  const whyNotAdd = waitingForVersion
    ? reason("versionHistory.savingFirst.reason")
    : name.trim() === "" && componentReason("colour.addConfirm.noName");
  const [problem, setProblem] = useState<"full" | "taken" | "failed" | undefined>(undefined);
  const add = (event: FormEvent) => {
    event.preventDefault();
    const wanted = name.trim();
    if (adding || wanted === "") return;
    if (taken.some((each) => each.trim().toLowerCase() === wanted.toLowerCase())) {
      setProblem("taken");
      return;
    }
    setAdding(true);
    setProblem(undefined);
    onAdd(wanted)
      .then((added) => setProblem(added ? undefined : "full"))
      .catch((error: unknown) => {
        // said: action.failed
        reportFailure("colour.addToColours", error);
        setProblem("failed");
      })
      // Whatever happened, the buttons work again.
      .finally(() => setAdding(false));
  };
  return (
    <form
      aria-labelledby={titleId}
      className="flex flex-col gap-1.5 rounded-sm border border-border bg-muted p-2 text-xs"
      onSubmit={add}
    >
      <p id={titleId} className="m-0">
        {uses >= 2 ? plural("colour.addUsed", uses) : t("colour.addAbout")}
      </p>
      <label htmlFor={nameId} className="text-muted-foreground">
        {t("colour.addName")}
      </label>
      <Input
        id={nameId}
        value={name}
        maxLength={OWN_COLOR_NAME_MAX}
        aria-invalid={problem === "taken" ? true : undefined}
        aria-describedby={problem === undefined ? undefined : problemId}
        onChange={(event) => {
          setName(event.currentTarget.value);
          if (problem === "taken") setProblem(undefined);
        }}
      />
      {problem === undefined ? null : (
        <p id={problemId} role="alert" className="m-0 text-destructive-text">
          {problem === "failed"
            ? appText("action.failed")
            : problem === "full"
              ? t("colour.addFull")
              : t("colour.addTaken", { name: name.trim() })}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          // While the add waits for a version, Not Now would hide a colour about to be added.
          unavailable={waitingForVersion && reason("versionHistory.savingFirst.reason")}
          onClick={onLater}
        >
          {t("colour.addLater")}
        </Button>
        <Button
          type="submit"
          size="sm"
          // Off while it waits for a version to be saved first, saying so from the start (#1949,
          // UI rules §3), and for a moment while it adds (#2187).
          unavailable={
            whyNotAdd || (adding && !savingFirst && componentReason("colour.addConfirm.adding"))
          }
        >
          {t("colour.addConfirm")}
        </Button>
      </div>
      {/* The spinner and its words beside the button, after a second (UI rules §8.1). */}
      <SavingFirstNote siteWide={adding ? saving : undefined} className="flex-row justify-end" />
    </form>
  );
}

/**
 * The Edit panel's renderer for colour fields (R11): {@link ColourField}, the same in either mode
 * (TC-2, #1219). Made once (R9).
 */
export function colourFieldRenderer(context: ColourFieldContext): FieldRenderer<"color"> {
  return function SessionColourField(props: FieldRendererProps<"color">) {
    return <ColourField {...props} {...context} />;
  };
}
