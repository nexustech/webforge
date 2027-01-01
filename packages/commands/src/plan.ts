import { type PageId, pageEntryOf, type SiteDoc } from "@webforge/model";
import type { Catalogue } from "@webforge/site-components/catalogue-data";
import type { ThemeContrast } from "@webforge/themes";
import { z } from "zod";
import type {
  ChangeKind,
  CodeProblem,
  CommandHost,
  CommandTarget,
  Confirmation,
  LinksLeft,
  Refusal,
  StartingWords,
  WrittenCode,
} from "./types.js";

/** What a command will do: one undo step, and the confirmation it waits for, if any (D7). */
export type Plan = {
  /** The step's action, before the app's name: "Added Hero". */
  readonly action: string;
  /** Changes the page's structure: refused in Content mode (1.26). */
  readonly structural: boolean;
  /** What Content mode's refusal of it adds: who can make the change, and where (#3151). */
  readonly contentModeNote?: string;
  /** What kind of change it is, as the editor's own are: a removal offers Undo in a toast (D4). */
  readonly kind: ChangeKind;
  /** Asked first, for a change to more than one page (D7); `{app}` is the app's name. */
  readonly confirm?: ((app: string) => Confirmation) | undefined;
  readonly recipe: (draft: SiteDoc) => void;
  /** What it makes: a new element's or page's id. */
  readonly id?: string;
  /** Which version of a component's code it writes (#3203), for the app's next change of it. */
  readonly codeVersion?: string;
  /** The pages it deletes: the window shows the Home page instead, if it showed one of them. */
  readonly removesPages?: readonly PageId[];
  /** Where a new picture cleared the alt text that described the old one (#1371). */
  readonly clearedAlt?: readonly ClearedAlt[];
  /** The fields flagged as examples whose text came back as it was, so weren't marked (#3081). */
  readonly lateFlags?: readonly LateFlag[];
  /** The elements whose new layout shows the words in them as somebody's, marked for it (#3142). */
  readonly nowSaid?: readonly string[];
  /** What else the app is told once it has run, in sentences: of a component it wrote (#2169). */
  readonly notes?: readonly string[];
  /** The component it wrote, and what's known of its starting words (#2169). */
  readonly madeUp?: Omit<WrittenCode, "by"> & { readonly words: StartingWords };
  /** A theme change's pairs of colours left hard to read, and the shades that read (AS-6). */
  readonly contrast?: ThemeContrast;
  /**
   * The page, and the element on it, that it changes, for the assistant's _Show_ (6.9b): none for
   * one that removes a page or changes no one page (the theme, the Header, the Footer, a shared
   * section, Site Settings, a plan of several). Each command says so of itself (#1990).
   */
  readonly target?: CommandTarget;
};

/** An element's image field whose alt text a new picture cleared (#1371), or a list's item's. */
export type ClearedAlt = {
  readonly nodeId: string;
  readonly field: string;
  readonly item?: { readonly id: string; readonly field: string };
};

/** A field an app flagged as holding an example, too late to mark it (#3081). */
export type LateFlag = { readonly nodeId: string; readonly field: string };

/** What an app is told of the {@link LateFlag}s it sent, each element and field once. */
function lateFlagsNote(late: readonly LateFlag[]): string {
  const places = new Set(late.map(({ nodeId, field }) => `element "${nodeId}" ("${field}")`));
  // pieces: an answer to an AI app, in English
  return `Not marked as holding an example, because the text came back as it was, in ${[...places].join(", ")}. If one does hold a detail you weren't given, tell the person, or write that text anew and flag it.`;
}

/** What an app is told of the elements {@link Plan.nowSaid} names, each once. */
function nowSaidNote(elements: readonly string[]): string {
  // pieces: an answer to an AI app, in English
  const places = [...new Set(elements)].map((id) => `element "${id}"`).join(", ");
  return `The words and names of the slides in ${places} are now marked as examples, as they're shown as customers' words: tell the person to check them.`;
}

/** What an app is told of the links its removal left going to something that's gone (#2873). */
function linksLeftNote({ count, places }: LinksLeft): string {
  const [links, them] = count === 1 ? ["1 link", "it"] : [`${count} links`, "them"];
  return `This left ${links} on the website going to what was removed, from ${places}: runSiteCheck lists ${them}. Tell the person, or point ${them} somewhere else.`;
}

/**
 * What the app should tell the person, or ask them, once `plan` has run: none for most. `linksLeft`
 * is what it left behind.
 */
export function noteOf(
  { clearedAlt = [], lateFlags = [], nowSaid = [], notes: more = [] }: Plan,
  linksLeft?: LinksLeft,
): string | undefined {
  const notes = [
    ...(clearedAlt.length === 0 ? [] : [clearedAltNote(clearedAlt)]),
    ...(lateFlags.length === 0 ? [] : [lateFlagsNote(lateFlags)]),
    ...(nowSaid.length === 0 ? [] : [nowSaidNote(nowSaid)]),
    ...(linksLeft === undefined ? [] : [linksLeftNote(linksLeft)]),
    ...more,
  ];
  return notes.length === 0 ? undefined : notes.join(" ");
}

/**
 * What an app is told when new pictures cleared alt text that described the old ones (#1371): each
 * element and field once, and what to do once, so a plan of many swaps stays a short answer.
 */
function clearedAltNote(cleared: readonly ClearedAlt[]): string {
  const seen = new Set<string>();
  const places: string[] = [];
  for (const { nodeId, field, item } of cleared) {
    const inItem = item === undefined ? "" : `, item "${item.id}", "${item.field}"`;
    const place = `element "${nodeId}" ("${field}"${inItem})`;
    if (seen.has(place)) continue;
    seen.add(place);
    places.push(place);
  }
  // pieces: an answer to an AI app, in English
  return `A new picture cleared the alt text that described the old one, in ${places.join(", ")}. Ask the person to describe each new picture, or set it with updateFields as { mediaId, alt }.`;
}

/**
 * What a query reads with besides the site: its list of components as data (#2158), the open
 * site's, which may hold components of its own (ADR 0028). Never the built-in `CATALOGUE`.
 */
export type ReadContext = {
  readonly catalogue: Catalogue;
};

/**
 * What a command is planned with besides the site: what the window knows of it. Every caller
 * gives it, so a published site is never planned as if it weren't (#1990), nor with another
 * site's components (#2158).
 */
export type PlanContext = ReadContext & {
  /**
   * Whether the site has been published (the window's `lastPublishedAt`): a page's new address
   * then keeps its old one working, as the person's own rename does (#862, #925).
   */
  readonly published: boolean;
  /**
   * The site as it was before the plan this is a step of (4.12a): what the plan's own steps wrote
   * isn't something the person gave (#3069), and a value put back is as it was (#3081). None for a
   * command run by itself, which `site` is that for.
   */
  readonly before?: SiteDoc;
  /** The host's record of made-up starting words ({@link CommandHost.madeUp}); none knows of none. */
  readonly madeUp?: CommandHost["madeUp"]["of"];
  /** The details the person told the app that asks (#3075), by their keys. */
  readonly told?: ReadonlySet<string>;
};

/** What every failure has. */
type Failed = { readonly status: Refusal; readonly message: string };

/** Why a command can't be planned, or a query has nothing to give: the one way either fails (#1990). */
export type Failure = Failed & {
  /** What the check found wrong with the code it was given (#2169): only a refusal for that has it. */
  readonly problems?: readonly CodeProblem[];
};

/** A {@link Failure} whose status is passed on: a plan's step failed. */
export const fail = (status: Refusal, message: string): Failure => ({ status, message });

/** The input isn't what it takes. */
export const invalid = (message: string) => ({ status: "invalid", message }) as const;

/** A page, element, shared section or file it names isn't there. */
export const notFound = (message: string) => ({ status: "not-found", message }) as const;

/** Not allowed: a place a component can't go, Custom Code, a colour still in use. */
export const refused = (message: string) => ({ status: "refused", message }) as const;

/** What {@link invalid} makes. */
export type Invalid = ReturnType<typeof invalid>;

/** What {@link refused} makes. */
export type Refused = ReturnType<typeof refused>;

/**
 * Why `api.query` has nothing to give: never busy or declined. Main may still answer an app's query
 * busy, by its own limits or with no window to answer it.
 */
export type QueryFailure = Invalid | ReturnType<typeof notFound> | Refused;

/** `zod`'s problems with an app's input, in its words (`APP_PARSE`), as an invalid failure. */
export const invalidInput = (error: z.ZodError): Invalid => invalid(z.prettifyError(error));

/** Whether a planning step failed. */
export const failed = (value: object): value is Failed => "status" in value;

/**
 * What a plan does, for its one question (D7): counted and named. Each command adds what it does
 * to it with its own `summarize` (#981).
 */
export type PlanSummary = {
  readonly pagesAdded: string[];
  readonly pagesRemoved: string[];
  /** Pages renamed, by their titles before and after. */
  readonly pagesRenamed: { readonly from: string; readonly to: string }[];
  readonly pagesMoved: Set<string>;
  /** Pages whose Page Settings change, besides their title. */
  readonly pagesSet: Set<string>;
  theme: boolean;
  elements: { added: number; changed: number; moved: number; removed: number };
  /** The questions its commands would each have asked: the question, and what it names. */
  readonly asks: string[];
  /** Those that name where visitors' money or details go, or change Site Settings (S30). */
  readonly asksFirst: string[];
};

/** Page `pageId`'s title, as a summary names it: none for a page that isn't there. */
export const pageTitleOf = (site: SiteDoc, pageId: string): string =>
  pageEntryOf(site.pages, pageId)?.title ?? "";

/** Page `pageId` renamed `to`, in `summary`, when that's another title than its own. */
export function summarizeRename(
  summary: PlanSummary,
  site: SiteDoc,
  pageId: string,
  to: string | undefined,
): void {
  const page = pageEntryOf(site.pages, pageId);
  if (page !== undefined && to !== undefined && to.trim() !== page.title) {
    summary.pagesRenamed.push({ from: page.title, to: to.trim() });
  }
}
