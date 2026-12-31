import { type ComponentMessageKey, plural, t } from "@webforge/i18n/components";
import {
  type ColorRole,
  colorFieldsIn,
  eachNode,
  type FontRef,
  type NodeDoc,
  newId,
  type Oklch,
  type SiteDoc,
  sameJson,
  TEXT_STYLES,
  type TextStyle,
  type ThemeTokens,
} from "@webforge/model";
import type {
  BrandProposal,
  EssentialColour,
  FontPairing,
  FontRole,
  TextScale,
  TokenSetting,
} from "@webforge/themes";
import {
  brandedTheme,
  COLOUR_ROLE_KEYS,
  FONT_ROLES,
  inverseColors,
  isEssentialColour,
  pairedFonts,
  setTokenValue,
  shownColors,
  switchedTheme,
  textScaleOf,
  textScaleSizes,
  tokenValue,
  withHeading,
} from "@webforge/themes";
import type { EditorSession } from "../editor/editor-session.js";
import type { ThemeChange } from "../editor/theme-preview.js";
import type { SiteWideConfirm } from "../shell/confirm-site-wide.js";
import { presetName } from "../shell/theme-names.js";

/** What the theme's edits change the site through: its history, as labelled undo steps. */
export type ThemeSession = Pick<EditorSession, "edit" | "library"> & {
  readonly history: Pick<EditorSession["history"], "document">;
};

/**
 * What a theme change asks of the window's site-wide confirmations, and whether one waits for a
 * version to be saved first, which its control says (#1949).
 */
export type ThemeSiteWide = Pick<
  SiteWideConfirm,
  "confirmSiteWide" | "beforeUnaskedChange" | "savingFirst" | "subscribe"
>;

/**
 * What a theme change asks first: before choosing another theme or restyling a kind of element on
 * every page (D7). A colour or font change asks nothing: it applies at once, with an Undo toast that
 * says how far it reached (LF-15). The first change to a built-in theme, which is read-only (2.23,
 * PH2-17), saves the person's own version too, without asking, under {@link ownCopyName}, which
 * `names` keeps clear of theirs.
 */
export type ThemeAsks = {
  /**
   * Asks before a change to every page (D7); a change that asks nothing runs its
   * `beforeUnaskedChange` first, where Version History saves a version (4.6).
   */
  readonly siteWide: ThemeSiteWide;
  /** The person's own themes' names (My themes): see {@link ThemeNames}. */
  readonly names: ThemeNames;
  /**
   * Says that a change was cancelled at one of its questions ("Not changed", #614): an Escape
   * meant for the dialog behind can answer one, and the control goes back as it was. And, from
   * *Style this ‹kind›…*'s `applyStyle`, that a look to apply to the page or the site is there
   * already ("Every Button on this page has this look already").
   */
  readonly notify: (message: string) => void;
};

/** What a theme saved unasked needs of My themes (LF-15). */
type ThemeNames = {
  /** The names of the person's own themes, which a new one's mustn't repeat. */
  taken(): readonly string[];
  /** The name My themes lists the theme `id` under now, if it lists it. */
  nameOf(id: string): string | undefined;
  /** Has those names read, if they aren't: before a theme is given one (#3162). */
  ready(): Promise<void>;
};

/** A question before a change to every page (D7): its title, what it does and its button. */
type SiteWideQuestion = {
  readonly action: string;
  readonly description: string;
  readonly confirm: string;
};

/**
 * How a change to every page is made: after `question` (D7), or at once, saying `toast` with Undo
 * (LF-15), in place of the toast `toastId` when given (one for a run of changes to one thing, M1).
 * Neither, for a change made with nothing to say.
 */
type Reach =
  | { readonly question: SiteWideQuestion; readonly toast?: undefined }
  | {
      readonly question?: undefined;
      readonly toast: (pages: number) => string;
      readonly toastId?: string;
    }
  | undefined;

/**
 * The name the person's own version of the built-in theme `name` is saved under, without asking
 * (LF-15): "Bistro (yours)", or "Bistro (yours, 2)" and on when `taken`, the names of their themes
 * already, has it. Renaming it stays in Theme Studio.
 */
export function ownCopyName(name: string, taken: readonly string[]): string {
  const names = new Set(taken);
  let candidate = t("theme.own.defaultName", { name });
  for (let number = 2; names.has(candidate); number++) {
    candidate = t("theme.own.defaultNameNumbered", { name, number: String(number) });
  }
  return candidate;
}

/** The brand colours, which reversed sections take in their own lightness (#200). */
const BRAND_COLORS: readonly ColorRole[] = ["primary", "secondary", "accent"];

/**
 * Sets page colour `role` in `tokens`, a draft being changed: the one rule for the page's colours,
 * wherever they change (the Theme tab, Theme Studio's Page column, colours from an image; #200,
 * #457 review). A brand colour carries its hue and chroma into reversed sections, at the lightness
 * they have it, when the theme has reversed colours of its own; a theme without them shows its page
 * colours there, so they follow as they are. Only a reversed colour's own row, in the Theme tab or
 * Theme Studio, changes reversed sections' colours on their own.
 */
function setPageColor(tokens: ThemeTokens, role: ColorRole, color: Oklch): void {
  tokens.colors[role] = { ...color };
  const reversed = tokens.inverse?.[role];
  if (reversed !== undefined && BRAND_COLORS.includes(role)) {
    reversed.c = color.c;
    reversed.h = color.h;
  }
}

/** Each essential colour's undo step's name; its own name is `COLOUR_ROLE_KEYS`' (glossary). */
const COLOR_HISTORY: Readonly<Record<EssentialColour, ComponentMessageKey>> = {
  primary: "theme.history.color.brand",
  secondary: "theme.history.color.accent",
  accent: "theme.history.color.secondAccent",
  "base-100": "theme.history.color.surface",
  "base-content": "theme.history.color.text",
};

/** A theme's name: the person's own name for it (2.23), or its preset's. */
export const themeName = (tokens: ThemeTokens): string =>
  tokens.own?.name ?? presetName(tokens.preset);

/** How many pages a theme change changes: all of them. */
const pageCount = (session: ThemeSession) =>
  Object.keys(session.history.document.getState().pages).length;

export const theme = (session: ThemeSession) => session.history.document.getState().theme;

/** Asks `asks.siteWide` before `action` changes every page. */
export async function confirmed(
  session: ThemeSession,
  asks: ThemeAsks,
  action: SiteWideQuestion,
): Promise<boolean> {
  const ok = await asks.siteWide.confirmSiteWide({
    ...action,
    destructive: false,
    skippable: true,
    affectedPages: pageCount(session),
  });
  if (!ok) sayNotChanged(asks);
  return ok;
}

/** Says that a change was cancelled at a question, so nothing changed (#614). */
function sayNotChanged(asks: ThemeAsks): void {
  asks.notify(t("theme.notChanged"));
}

/** The person's own versions saved unasked in each opening of a site, by its history: see below. */
const unaskedCopies = new WeakMap<object, Map<string, NonNullable<ThemeTokens["own"]>>>();

/**
 * The person's own version of built-in theme `preset`, saved unasked at its first change (LF-15):
 * the same one each time the site is back on `preset` in this opening, so trying a colour, undoing
 * it and trying another keeps one theme in My themes, not one a try. Only while My themes lists it,
 * under the name it has there now: one the person deleted meanwhile gives way to a new one, and one
 * they renamed keeps their name.
 */
function unaskedCopy(
  session: ThemeSession,
  preset: string,
  names: ThemeNames,
): NonNullable<ThemeTokens["own"]> {
  const made = unaskedCopies.get(session.history) ?? new Map();
  unaskedCopies.set(session.history, made);
  const before = made.get(preset);
  const listed = before === undefined ? undefined : names.nameOf(before.id);
  if (before !== undefined && listed !== undefined) return { id: before.id, name: listed };
  const own = { id: newId("theme"), name: ownCopyName(presetName(preset), names.taken()) };
  made.set(preset, own);
  return own;
}

/**
 * Changes the theme by `recipe`: one step, `label`. A change to every page asks `reach.question`
 * first (D7), and cancelling it changes nothing, and says so (#614); a colour or font change applies
 * at once, saying `reach.toast` with Undo (LF-15). A built-in theme is read-only (2.23, PH2-17):
 * the first change to one makes it the person's own in the same step, under {@link ownCopyName},
 * without asking, and the same one again after an undo ({@link unaskedCopy}), unless it keeps it
 * built in. Answers what came of it ({@link ThemeChange}).
 *
 * It waits first, for a question or while Version History saves a version, and another change can be
 * made meanwhile. So `recipe` works from the tokens it's given and writes only what it changes:
 * a value read from the theme before the call would put back what the other change replaced. And a
 * change the theme already has by then, as when the same font is chosen twice, makes no step.
 */
export async function changeTheme(
  session: ThemeSession,
  asks: ThemeAsks,
  label: string,
  reach: Reach,
  recipe: (tokens: ThemeTokens) => void,
  {
    site,
    keepBuiltIn = false,
  }: {
    /**
     * What else the step changes in the site, beside its theme, given the theme as it was: a deleted
     * colour's uses (#1218). Not asked when the theme has the change already, which makes no step.
     */
    readonly site?: (draft: SiteDoc, before: ThemeTokens) => void;
    /** Leaves a built-in theme built in: the change is the site's own choice, not the theme's. */
    readonly keepBuiltIn?: boolean;
  } = {},
): Promise<ThemeChange> {
  if (reach?.question !== undefined && !(await confirmed(session, asks, reach.question))) {
    return "declined";
  }
  const pages = pageCount(session);
  if (reach?.question === undefined) {
    await asks.siteWide.beforeUnaskedChange({
      action: label,
      confirm: label,
      destructive: false,
      affectedPages: pages,
    });
  }
  if (!keepBuiltIn && theme(session).own === undefined) await asks.names.ready();
  // Read after any wait: the theme as it is when the change is made.
  const now = theme(session);
  const next = structuredClone(now);
  recipe(next);
  if (sameJson(next, now)) return "already";
  const own =
    !keepBuiltIn && now.own === undefined
      ? unaskedCopy(session, now.preset, asks.names)
      : undefined;
  session.edit(
    "props",
    label,
    (draft) => {
      recipe(draft.theme);
      site?.(draft, now);
      if (own !== undefined) draft.theme.own = { ...own };
    },
    reach?.toast === undefined
      ? undefined
      : {
          announce:
            reach.toastId === undefined
              ? reach.toast(pages)
              : { message: reach.toast(pages), id: reach.toastId },
        },
  );
  return "changed";
}

/**
 * Sets a token the Theme tab and Theme Studio offer as a choice: one step, named for its group, said
 * with Undo in one notice for the group, as a colour's change is (M1): "Changed corner style on 4
 * pages".
 */
export function setToken(
  session: ThemeSession,
  asks: ThemeAsks,
  setting: TokenSetting,
  value: unknown,
): Promise<ThemeChange> {
  if (tokenValue(theme(session), setting) === value) return Promise.resolve("already");
  const change = t(`theme.history.${setting.group}` as ComponentMessageKey);
  return changeTheme(
    session,
    asks,
    change,
    {
      toast: (pages) => plural("theme.changed.style", pages, { change }),
      toastId: `theme-token:${setting.group}`,
    },
    (tokens) => setTokenValue(tokens, setting, value),
    // The site's own choice (Animations) leaves a built-in theme built in: no copy of it is saved.
    { keepBuiltIn: setting.siteWide },
  );
}

/** Every node in `nodes`, at any depth: in a section's content, a list's items. */
function* everyNode(nodes: readonly NodeDoc[]): Generator<NodeDoc> {
  for (const { node } of eachNode(nodes)) yield node;
}

/**
 * How many elements of `type` the site has that a change to their kind's look for `fields` restyles
 * (3.12, CT-1): those that leave one of the fields to it, its whole value unset (on every device),
 * as decision 4 has it. On every page, in the shared Header and
 * Footer, and in each shared section once, which all its copies show.
 */
export function lookReach(site: SiteDoc, type: string, fields: readonly string[]): number {
  const roots = [
    ...Object.values(site.pages).flatMap((page) => page.doc.content),
    ...site.layout.header,
    ...site.layout.footer,
    ...Object.values(site.sharedSections).map((shared) => shared.section),
  ];
  let count = 0;
  for (const node of everyNode(roots)) {
    if (node.type === type && fields.some((field) => node.props[field] === undefined)) count++;
  }
  return count;
}

/**
 * Changes the theme's look for elements of `type`, named `item` ("Button"), by `change` (3.12,
 * CT-1): each field to its value, or taken off for `undefined`, so the kind goes back to its
 * defaults there. One step, "Changed the theme's look for Button". When it restyles anything, it is
 * asked first (D7), saying how many; with `notice` (Theme Studio, M1), it applies at once and says
 * so after, with Undo, in one notice for the kind: "Changed every Button on your site (12)".
 * Answers what came of it.
 */
export function setLook(
  session: ThemeSession,
  asks: ThemeAsks,
  type: string,
  item: string,
  change: Readonly<Record<string, unknown>>,
  { notice = false }: { readonly notice?: boolean } = {},
): Promise<ThemeChange> {
  const look: Readonly<Record<string, unknown>> = theme(session).looks?.[type] ?? {};
  const fields = Object.keys(change).filter((field) => !sameJson(look[field], change[field]));
  if (fields.length === 0) return Promise.resolve("already");
  const reach = lookReach(session.history.document.getState(), type, fields);
  const resets = fields.every((field) => change[field] === undefined);
  return changeTheme(
    session,
    asks,
    t(resets ? "theme.history.lookReset" : "theme.history.look", { item }),
    reach === 0
      ? undefined
      : notice
        ? {
            toast: () => plural("theme.changed.look", reach, { item }),
            toastId: `theme-look:${type}`,
          }
        : {
            question: {
              action: t("theme.look.confirm", { item }),
              description: plural("theme.look.confirm", reach),
              confirm: t("theme.look.confirmButton"),
            },
          },
    (tokens) => {
      const next: Record<string, unknown> = { ...tokens.looks?.[type] };
      for (const field of fields) {
        if (change[field] === undefined) delete next[field];
        else next[field] = structuredClone(change[field]);
      }
      const looks = { ...tokens.looks };
      if (Object.keys(next).length === 0) delete looks[type];
      else looks[type] = next as NonNullable<ThemeTokens["looks"]>[string];
      if (Object.keys(looks).length === 0) delete tokens.looks;
      else tokens.looks = looks;
    },
  );
}

/**
 * Sets every text style's size to `scale`'s (the one Text size, LF-16): one step, "Changed
 * text size", or none if they are that already.
 */
export function setTextScale(
  session: ThemeSession,
  asks: ThemeAsks,
  scale: TextScale,
): Promise<ThemeChange> {
  const current = theme(session);
  if (textScaleOf(current) === scale) return Promise.resolve("already");
  return changeTheme(session, asks, t("theme.history.textScale"), undefined, (tokens) => {
    const sizes = textScaleSizes(tokens, scale);
    for (const style of TEXT_STYLES) tokens.typeScale[style].size = sizes[style];
  });
}

/** How a text style looks: its size, weight and line height. */
type TextStep = ThemeTokens["typeScale"][TextStyle];

/**
 * Sets text style `style`'s size, weight or line height: one step, "Changed text size for Heading 1"
 * for its size alone, else "Changed text style for Heading 1", or none if nothing changes.
 */
export function setTextStep(
  session: ThemeSession,
  asks: ThemeAsks,
  style: TextStyle,
  change: Partial<TextStep>,
): Promise<ThemeChange> {
  const now = theme(session).typeScale[style];
  const next = { ...now, ...change };
  if (next.size === now.size && next.weight === now.weight && next.leading === now.leading) {
    return Promise.resolve("already");
  }
  const sizeOnly = next.weight === now.weight && next.leading === now.leading;
  return changeTheme(
    session,
    asks,
    t(sizeOnly ? "theme.history.textSize" : "theme.history.textStyle", {
      style: t(`theme.textStyle.${style}`),
    }),
    undefined,
    (tokens) => {
      Object.assign(tokens.typeScale[style], change);
    },
  );
}

/**
 * Sets colour `role` of the page's colours or reversed sections': at once, one step ("Changed brand
 * colour", "Changed Brand colour in reversed sections"), with an Undo toast that says how far it
 * reached ("Brand colour changed on 6 pages", LF-15). A page colour follows the one rule for page
 * colours ({@link setPageColor}): a brand colour changes reversed sections' too, in the same step,
 * to its hue and chroma, at the lightness they have it (#200, decided for 2.3a); Surface and Text
 * leave them as they are, meant to be the opposite. A reversed colour changes there alone; a theme
 * without reversed colours of its own starts them from those it shows there
 * ({@link inverseColors}).
 */
export async function setPaletteColor(
  session: ThemeSession,
  asks: ThemeAsks,
  palette: "colors" | "inverse",
  role: ColorRole,
  color: Oklch,
): Promise<ThemeChange> {
  const tokens = theme(session);
  const now = shownColors(tokens, palette)[role];
  if (now.l === color.l && now.c === color.c && now.h === color.h) return "already";
  const name = t(COLOUR_ROLE_KEYS[role]);
  const reversed = palette === "inverse";
  return changeTheme(
    session,
    asks,
    reversed
      ? t("theme.history.colorReversed", { name })
      : isEssentialColour(role)
        ? t(COLOR_HISTORY[role])
        : t("theme.history.color", { name }),
    {
      toast: (pages) =>
        plural(reversed ? "theme.changed.colorReversed" : "theme.changed.color", pages, { name }),
    },
    paletteColor(palette, role, color),
  );
}

/** Sets `palette`'s colour `role` to `color` in `tokens`: the change, or a preview of it (5.30). */
const paletteColor =
  (palette: "colors" | "inverse", role: ColorRole, color: Oklch) => (tokens: ThemeTokens) => {
    if (palette === "colors") {
      setPageColor(tokens, role, color);
      return;
    }
    // Reversed sections' colours as the theme shows them, for a theme without its own.
    tokens.inverse ??= JSON.parse(JSON.stringify(inverseColors(tokens))) as ThemeTokens["colors"];
    tokens.inverse[role] = { ...color };
  };

/**
 * The theme as it would be with `palette`'s colour `role` set to `color`, as {@link setPaletteColor}
 * sets it: what a colour being dragged shows before it's chosen (5.30, OL-18).
 */
export function withPaletteColor(
  tokens: ThemeTokens,
  palette: "colors" | "inverse",
  role: ColorRole,
  color: Oklch,
): ThemeTokens {
  const next = structuredClone(tokens);
  paletteColor(palette, role, color)(next);
  return next;
}

/**
 * Uses the brand colours a palette from image `image` proposes (PG-2, F-DS-7): at once, one step,
 * "Changed brand colours from “Logo.png”", with an Undo toast (LF-15): Brand, Accent and Second accent, each
 * with its text. Reversed sections take each brand colour's hue and chroma at their own lightness
 * (#200), fitted to their own surface with their text as the page's are ({@link reversedBrand},
 * #462 review), so a reversed band stays readable. No step when the theme
 * has them already, as when the same image is chosen again.
 */
export async function setBrandColours(
  session: ThemeSession,
  asks: ThemeAsks,
  proposal: BrandProposal,
  image: string,
): Promise<void> {
  await changeTheme(
    session,
    asks,
    t("theme.history.image", { name: image }),
    { toast: (pages) => plural("theme.changed.image", pages, { name: image }) },
    (tokens) => {
      const branded = brandedTheme(tokens, proposal);
      tokens.colors = branded.colors;
      if (branded.inverse !== undefined) tokens.inverse = branded.inverse;
    },
  );
}

/** The theme `session`'s site has once it takes `next`, by the one rule for it. */
export function themeTaken(session: ThemeSession, next: ThemeTokens): ThemeTokens {
  const site = session.history.document.getState();
  return switchedTheme(site, next, colorFieldsIn(session.library.components));
}

/**
 * Switches the theme to `preset` (D7): asked first, with the pages it changes, then one step,
 * "Changed theme to “Bistro”". What the site keeps of its own, its colours and Animations, is
 * {@link switchedTheme}'s to say.
 */
export async function switchPreset(
  session: ThemeSession,
  asks: ThemeAsks,
  preset: ThemeTokens,
): Promise<boolean> {
  const name = themeName(preset);
  const ok = await confirmed(session, asks, {
    action: t("theme.preset.confirm", { name }),
    description: t("theme.preset.confirmDescription"),
    confirm: t("theme.preset.confirmButton"),
  });
  if (!ok) return false;
  // Read after the question: the site as it is when the change is made.
  const next = themeTaken(session, preset);
  session.edit("props", t("theme.history.preset", { name }), (draft) => {
    draft.theme = next;
  });
  return true;
}

/**
 * Sets the fonts to what `change` makes of the theme's: at once, one step, "Changed fonts", with an
 * Undo toast (LF-15). It's asked again as the change is made, for the fonts there are by then.
 */
async function setFonts(
  session: ThemeSession,
  asks: ThemeAsks,
  change: (fonts: ThemeTokens["fonts"]) => Readonly<Record<FontRole, FontRef>>,
): Promise<ThemeChange> {
  const now = theme(session).fonts;
  const fonts = change(now);
  const changed = FONT_ROLES.filter((role) => now[role].family !== fonts[role].family);
  if (changed.length === 0) {
    return "already";
  }
  // The accent alone changes only what is set in it, so the toast says so (3.22).
  const accentOnly = changed.every((role) => role === "accent");
  return changeTheme(
    session,
    asks,
    t("theme.history.fonts"),
    {
      toast: (pages) =>
        plural(accentOnly ? "theme.changed.accentFont" : "theme.changed.fonts", pages),
    },
    (tokens) => {
      const next = change(tokens.fonts);
      tokens.fonts = {
        heading: { ...next.heading },
        body: { ...next.body },
        accent: { ...next.accent },
      };
    },
  );
}

/** Sets the headings', the body text's or the accent's font: see {@link setFonts}. */
export function setFont(
  session: ThemeSession,
  asks: ThemeAsks,
  which: FontRole,
  font: FontRef,
): Promise<ThemeChange> {
  return setFonts(session, asks, (fonts) =>
    which === "heading" ? withHeading(fonts, font) : { ...fonts, [which]: font },
  );
}

/**
 * Sets the headings' and body text's fonts to a tested pairing's (F-DS-2), the accent with the
 * headings while it is their font: see {@link setFonts} and {@link pairedFonts}.
 */
export function setPairing(
  session: ThemeSession,
  asks: ThemeAsks,
  pairing: FontPairing,
): Promise<ThemeChange> {
  return setFonts(session, asks, (fonts) => pairedFonts(fonts, pairing));
}
