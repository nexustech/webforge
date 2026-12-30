import type { BusinessKind, OpeningHours, ThemeTokens } from "@webforge/model";
import { DEFAULT_THEME } from "@webforge/model";
import {
  type PageRecipe,
  recipesFor,
  type TemplateCategory,
  type TemplateId,
} from "@webforge/templates";
import {
  type BrandProposal,
  brandedTheme,
  brandFromImage,
  CURATED_THEMES,
  hexToOklch,
  type ImageColour,
  themePreset,
} from "@webforge/themes";
import type { SiteBrief } from "../../shared/ipc/ai.js";
import type { NewSiteRequest } from "../../shared/ipc/project.js";
import type { TemplateSummary } from "../../shared/ipc/templates.js";
import type { SiteLanguage } from "../../shared/site-languages.js";

/**
 * The colours the quick start's last step chose (QS-1): the theme's own, another preset's brand
 * colours fitted to it, those of the person's logo (its main colours, fitted to whichever theme is
 * chosen, as Theme Studio's palette from an image does), or one brand colour of their own.
 */
export type QuickStartColours =
  | { readonly kind: "theme" }
  | { readonly kind: "palette"; readonly preset: string }
  | { readonly kind: "logo"; readonly colours: readonly ImageColour[] }
  | { readonly kind: "colour"; readonly hex: string };

/** What the person answered in the quick start (QS-1, 3.11b); each step's answers can be left. */
export type QuickStartAnswers = {
  /** *Your business*: the business type, the name, and one line of what it does. */
  readonly category: TemplateCategory | null;
  /**
   * Its kind for search engines (SEO-1), such as *Vehicle repair*: an AI app's brief gives it
   * (4.12a); the person chooses it in Site Settings. Dropped when the type changes.
   */
  readonly businessKind?: BusinessKind;
  readonly name: string;
  readonly whatYouDo: string;
  /**
   * *Tell us about your business* (QS-7, #873): a paragraph the assistant drafts the home and
   * About pages' words from, once the site opens. Asked only while the assistant is on.
   */
  readonly about: string;
  /**
   * *Site language* (#3150), asked with it: the language the assistant writes in and the site is
   * made in. `null` while the person leaves it as it starts, so main chooses as for any new site.
   */
  readonly language: SiteLanguage | null;
  /** The site's style brief from an AI app's brief (AS-1, #2773): empty when it gave none. */
  readonly styleBrief: string;
  /** *A look*: the template, the theme preset. */
  readonly template: TemplateId | null;
  readonly theme: string;
  /** *Pages*: the template's pages left out, and the recipes ticked, by id. */
  readonly leaveOut: readonly string[];
  readonly recipes: readonly string[];
  /** *One page* rather than separate pages (GA10, 5.9): the pages kept become its sections. */
  readonly onePage: boolean;
  /** *Colours and details*: the colours, then the optional contact details (QS-6). */
  readonly colours: QuickStartColours;
  readonly phone: string;
  readonly email: string;
  readonly address: string;
  readonly openingHours: readonly OpeningHours[];
  /** The site's web address (SEO-9), asked at the end so the export rarely has to. */
  readonly webAddress: string;
};

/**
 * The answers before any is given: no type, no name (the field shows the untitled one, which an
 * empty name gets, #1167), the default theme.
 */
export function emptyAnswers(): QuickStartAnswers {
  return {
    category: null,
    name: "",
    whatYouDo: "",
    about: "",
    language: null,
    styleBrief: "",
    template: null,
    theme: DEFAULT_THEME.preset,
    leaveOut: [],
    recipes: [],
    onePage: false,
    colours: { kind: "theme" },
    phone: "",
    email: "",
    address: "",
    openingHours: [],
    webAddress: "",
  };
}

/** The templates of business type `category`, or all of them while it isn't chosen. */
export const templatesOf = (
  templates: readonly TemplateSummary[],
  category: TemplateCategory | null,
) => (category === null ? templates : templates.filter((each) => each.category === category));

/**
 * The answers with template `template` chosen (`null` for Blank): its theme, which can then be
 * changed, and all its pages, since those left out were another template's.
 */
export const withTemplate = (
  answers: QuickStartAnswers,
  template: TemplateSummary | null,
): QuickStartAnswers => ({
  ...answers,
  template: template?.id ?? null,
  theme: template?.theme ?? answers.theme,
  leaveOut: [],
});

/**
 * The answers with business type `category` (QS-1: the answers drive the choices). The type's
 * first template (Blank for a type without one) is chosen in place of one of another type; a
 * template of the type stays, as does any while no type is chosen. The recipes ticked were the old
 * type's, so none are.
 */
export function withCategory(
  answers: QuickStartAnswers,
  category: TemplateCategory | null,
  templates: readonly TemplateSummary[],
): QuickStartAnswers {
  const { businessKind: _kind, ...rest } = answers;
  // A kind is its type's: another type's isn't kept.
  const next = { ...(category === answers.category ? answers : rest), category, recipes: [] };
  const current = templates.find((each) => each.id === answers.template);
  if (category === null || current?.category === category) return next;
  return withTemplate(next, templatesOf(templates, category)[0] ?? null);
}

/** The page recipes the Pages step offers: the business type's, or none without a type. */
export const recipesOffered = (category: TemplateCategory | null): readonly PageRecipe[] =>
  category === null ? [] : recipesFor(category);

/**
 * The palettes the last step offers for `theme` (QS-1): three curated presets' brand colours (2.13),
 * fitted to the theme's own surfaces as a logo's would be, so each stays readable on it. The three
 * after the theme in the curated order (the first three for a theme that isn't one), so each theme
 * offers different ones and never its own.
 */
export function palettesFor(theme: string): readonly string[] {
  const curated = CURATED_THEMES.map((preset) => preset.preset);
  const at = curated.indexOf(theme);
  return [1, 2, 3].flatMap((step) => curated[(at + step) % curated.length] ?? []);
}

/** The brand colours `colours` give `theme`, or none for the theme's own. */
function brandFor(colours: QuickStartColours, theme: ThemeTokens): BrandProposal | undefined {
  switch (colours.kind) {
    case "theme":
      return undefined;
    case "logo":
      return brandFromImage(colours.colours, theme);
    case "colour":
      return brandFromImage([{ color: hexToOklch(colours.hex), share: 1 }], theme);
    case "palette": {
      const preset = themePreset(colours.preset);
      if (preset === undefined) return undefined;
      // The preset's own three, as an image with three colours would give them.
      const roles = ["primary", "secondary", "accent"] as const;
      return brandFromImage(
        roles.map((role, index) => ({ color: preset.colors[role], share: 3 - index })),
        theme,
      );
    }
  }
}

/** The theme the answers make: the preset, with the chosen brand colours on it. */
export function themeOf(answers: QuickStartAnswers): ThemeTokens {
  const theme = themePreset(answers.theme) ?? DEFAULT_THEME;
  const brand = brandFor(answers.colours, theme);
  return brand === undefined ? theme : brandedTheme(theme, brand);
}

/** The languages offered that run from right to left, which a site's layout doesn't (#1056). */
const RIGHT_TO_LEFT: ReadonlySet<string> = new Set<SiteLanguage>(["ar", "fa", "he", "ur"]);

/**
 * What the person is told beside the language they chose (#3150): nothing for an English, which the
 * templates are in; otherwise what will be in it, which depends on whether they've told the
 * assistant about the business (`written`), and whether the layout doesn't follow it.
 */
export function languageNote({
  language,
  about,
}: Pick<QuickStartAnswers, "language" | "about">):
  | { readonly written: boolean; readonly rightToLeft: boolean }
  | undefined {
  if (language === null || language === "en" || language.startsWith("en-")) return undefined;
  return { written: given(about) !== undefined, rightToLeft: RIGHT_TO_LEFT.has(language) };
}

/** Text without its ends' spaces, or nothing when nothing is left. */
const given = (text: string) => {
  const trimmed = text.trim();
  return trimmed === "" ? undefined : trimmed;
};

/**
 * New Site's request for the answers (QS-1): the name (or the untitled one), the template and
 * theme, the person's business in place of the template's sample (QS-2), the Pages step's choices
 * (QS-3) and the colours. What was left out stays the template's (QS-6).
 */
export function quickStartRequest(answers: QuickStartAnswers, untitled: string): NewSiteRequest {
  const name = given(answers.name) ?? untitled;
  const description = given(answers.whatYouDo);
  const phone = given(answers.phone);
  const email = given(answers.email);
  const address = given(answers.address);
  const webAddress = given(answers.webAddress);
  const about = given(answers.about);
  const styleBrief = given(answers.styleBrief);
  return {
    name,
    theme: answers.theme,
    ...(answers.template === null ? {} : { template: answers.template }),
    business: {
      ...(description === undefined ? {} : { description }),
      ...(phone === undefined ? {} : { phone }),
      ...(email === undefined ? {} : { email }),
      ...(address === undefined ? {} : { address }),
      ...(answers.openingHours.length === 0 ? {} : { openingHours: [...answers.openingHours] }),
      ...(webAddress === undefined ? {} : { webAddress }),
      ...(answers.category === null ? {} : { businessType: answers.category }),
      ...(answers.businessKind === undefined || answers.category === null
        ? {}
        : { businessKind: answers.businessKind }),
    },
    pages: {
      leaveOut: [...answers.leaveOut],
      recipes: [...answers.recipes],
      ...(answers.onePage ? { onePage: true } : {}),
    },
    ...(answers.colours.kind === "theme" ? {} : { themeTokens: themeOf(answers) }),
    ...(about === undefined ? {} : { about }),
    ...(styleBrief === undefined ? {} : { styleBrief }),
    ...(answers.language === null ? {} : { language: answers.language }),
  };
}

/**
 * The answers an AI app's brief gives (4.12a, AIB-5), as the person would have given them: the
 * business type first, which chooses its first template unless the brief names one; then the rest,
 * each left as the quick start would leave it when the brief doesn't say.
 */
export function answersFromBrief(
  brief: SiteBrief,
  templates: readonly TemplateSummary[],
): QuickStartAnswers {
  let answers = withCategory(emptyAnswers(), brief.businessType, templates);
  const chosen = templates.find((template) => template.id === brief.template);
  if (chosen !== undefined) answers = withTemplate(answers, chosen);
  const colours: QuickStartColours | undefined =
    brief.colours === undefined
      ? undefined
      : "colour" in brief.colours
        ? { kind: "colour", hex: brief.colours.colour.toLowerCase() }
        : { kind: "palette", preset: brief.colours.palette };
  return {
    ...answers,
    // One of BUSINESS_KINDS' types: the brief's schema takes no other.
    ...(brief.businessKind === undefined
      ? {}
      : { businessKind: brief.businessKind as BusinessKind }),
    name: brief.name,
    whatYouDo: brief.whatYouDo ?? "",
    styleBrief: brief.styleBrief ?? "",
    ...(brief.theme === undefined ? {} : { theme: brief.theme }),
    leaveOut: [...(brief.leaveOut ?? [])],
    recipes: [...(brief.recipes ?? [])],
    ...(colours === undefined ? {} : { colours }),
    phone: brief.phone ?? "",
    email: brief.email ?? "",
    address: brief.address ?? "",
    openingHours: [...(brief.openingHours ?? [])],
    webAddress: brief.webAddress ?? "",
  };
}
