import { t } from "@webforge/i18n";
import {
  escapeHtmlText,
  factKeysIn,
  findNode,
  type GivenFacts,
  givenKeysIn,
  holdsMadeUp,
  isChildList,
  itemExampleKey,
  languageTagSchema,
  markExamples,
  markSaid,
  type NodeDoc,
  type PageId,
  plainText,
  type SiteDoc,
  settingsFactKeys,
} from "@webforge/model";
import {
  asParent,
  type ComponentLibrary,
  isPriceField,
  MAX_TEXT_LENGTH,
  type SaidBy,
  saidFieldsOf,
} from "@webforge/site-components";
import {
  DRAFT_RESULT_MAX,
  DRAFT_TEXT_MAX,
  DRAFT_TEXTS_MAX,
  DRAFT_WRITTEN_MAX,
  type DraftRequest,
} from "../../shared/ipc/assistant.js";
import type { EditorSession } from "../editor/editor-session.js";
import { setTextField, type TextFieldRef, textFieldsOf } from "../find/index.js";
import { assistantLabel } from "./assistant-step.js";

/**
 * One text of the home or About page the assistant writes afresh for the business (QS-7, #873):
 * where it is, what it is ("Home · Hero · Heading") and the template's sample it replaces.
 */
export type BusinessText = TextFieldRef & {
  readonly pageId: PageId;
  readonly nodeId: string;
  readonly rich: boolean;
  /** Whether it's a price by what it's for (#3069): a plan's, a dish's. */
  readonly price: boolean;
  /** What its element says somebody said, if this text is part of it (#1533): a review's words. */
  readonly saidBy?: SaidBy | undefined;
  /** The value the field starts with, which for a Quote only asks for words. */
  readonly starter?: unknown;
  /** The page, the element and the field, for the model and the review. */
  readonly role: string;
  readonly sample: string;
};

/** The longest role the request takes. */
const ROLE_MAX = 100;

/** `html`'s text as a visitor reads it, paragraphs on lines of their own. */
function plain(html: string): string {
  const body = new DOMParser().parseFromString(html, "text/html").body;
  const blocks = [...body.children].map((block) => block.textContent?.trim() ?? "");
  const text = blocks.length > 1 ? blocks.join("\n\n") : (body.textContent ?? "");
  return text.replace(/[^\S\n]+/g, " ").trim();
}

/** The pages the quick start's business words go on: the home page, then About, if there is one. */
function pagesOf(site: SiteDoc): PageId[] {
  const home = site.homePageId;
  const about = Object.values(site.pages).find(
    (page) =>
      page.id !== home &&
      page.kind === "page" &&
      page.folder === undefined &&
      page.slug === "about",
  );
  return about === undefined ? [home] : [home, about.id];
}

/**
 * The texts of the home and About pages a business's words replace (QS-7), in reading order: each
 * text field an owner writes (Find and Replace's), of elements shown, with a sample to replace. The
 * assistant is asked for them in parts ({@link draftParts}).
 */
export function businessTexts(site: SiteDoc, library: ComponentLibrary): BusinessText[] {
  const texts: BusinessText[] = [];
  for (const pageId of pagesOf(site)) {
    const page = site.pages[pageId];
    if (page === undefined) continue;
    const walk = (nodes: readonly NodeDoc[], parent?: NodeDoc) => {
      for (const node of nodes) {
        if (node.props.hidden === true) continue;
        const nodeId = node.props.id;
        const component = library.components[node.type];
        const holder =
          parent === undefined ? undefined : asParent(library.components[parent.type], parent);
        const said = component === undefined ? [] : saidFieldsOf(component, node.props, holder);
        for (const field of textFieldsOf(node, library, parent)) {
          const sample = field.rich ? plain(field.value) : field.value.trim();
          if (sample === "" || typeof nodeId !== "string" || component === undefined) continue;
          const name = field.item?.field ?? field.field;
          const label = component.fields[field.field];
          const fieldLabel =
            field.item === undefined
              ? (label?.label ?? name)
              : label?.kind === "list"
                ? (label.fields[name]?.label ?? name)
                : name;
          texts.push({
            field: field.field,
            ...(field.item === undefined ? {} : { item: field.item }),
            rich: field.rich,
            price: field.item === undefined && isPriceField(component, field.field),
            saidBy: said.includes(field.field) ? component.saidBy : undefined,
            starter: field.item === undefined ? component.defaults[field.field] : undefined,
            pageId,
            nodeId,
            role: [page.title, component.label, fieldLabel].join(" · ").slice(0, ROLE_MAX),
            sample: sample.slice(0, DRAFT_TEXT_MAX),
          });
        }
        for (const value of Object.values(node.props)) {
          if (isChildList(value)) walk(value, node);
        }
      }
    };
    walk(page.doc.content);
  }
  return texts;
}

/**
 * The most characters of sample one part of a draft holds (#3155). In a script whose letters take
 * three tokens each at worst, such as Hindi's or Japanese's, 900 leave room for longer words and
 * the list's marks in the answer's 4,096 tokens.
 */
const PART_CHARACTERS_MAX = 900;

/** `texts` in order, a new part begun wherever the next would take one over `share` of a full one. */
function filled<Text extends Pick<BusinessText, "sample">>(
  texts: readonly Text[],
  share: number,
): Text[][] {
  const parts: Text[][] = [];
  let characters = 0;
  for (const text of texts) {
    const last = parts.at(-1);
    characters += text.sample.length;
    if (
      last === undefined ||
      last.length + 1 > DRAFT_TEXTS_MAX * share ||
      characters > PART_CHARACTERS_MAX * share
    ) {
      parts.push([text]);
      characters = text.sample.length;
    } else {
      last.push(text);
    }
  }
  return parts;
}

/**
 * `texts` in the parts the assistant is asked for one after another (#3155), in order: the fewest
 * that keep each to {@link DRAFT_TEXTS_MAX} texts and {@link PART_CHARACTERS_MAX} characters, as
 * even as they can be. A text longer than that is a part of its own, so none is left out.
 */
export function draftParts<Text extends Pick<BusinessText, "sample">>(
  texts: readonly Text[],
): Text[][] {
  const fewest = filled(texts, 1);
  // The smallest share of a full part that takes no more of them is the evenest split.
  for (let percent = 1; percent < 100; percent++) {
    const parts = filled(texts, percent / 100);
    if (parts.length === fewest.length) return parts;
  }
  return fewest;
}

/** A text already written, as a later part of the draft is told of it (#3155). */
type WrittenText = {
  readonly role: string;
  readonly text: string;
  readonly example: boolean;
};

/** The site's language, as the draft takes it: Site Settings', or English if it isn't one. */
const languageOf = (site: SiteDoc) => {
  const { language } = site.settings.general;
  return languageTagSchema.safeParse(language).success ? language : "en";
};

/**
 * The draft of `texts` for the business `about` describes (QS-7): its name and type from Site
 * Settings, and each text's role and sample; for a later part, what's `written` so far too, the
 * latest if it's more than a request takes. Never anything else of the site (ADR 0026 §6).
 */
export function businessRequest(
  site: SiteDoc,
  about: string,
  texts: readonly BusinessText[],
  written: readonly WrittenText[] = [],
): DraftRequest {
  const { name, businessType } = site.settings.general;
  return {
    kind: "business",
    language: languageOf(site),
    business: {
      name: name.trim().slice(0, 200) || t("site.untitledName"),
      type: businessType === undefined ? "" : t(`template.category.${businessType}`),
      about: about.slice(0, DRAFT_TEXT_MAX),
    },
    ...(written.length === 0
      ? {}
      : {
          written: written.slice(-DRAFT_WRITTEN_MAX).map(({ role, text, example }) => ({
            role,
            text: text.slice(0, DRAFT_RESULT_MAX),
            ...(example ? { example } : {}),
          })),
        }),
    texts: texts.map(({ role, sample }) => ({ role, sample })),
  };
}

/** `text` as a field of its kind holds it: one line, or rich text's paragraphs. */
function fieldValue(text: string, rich: boolean): string {
  if (!rich) return text.replace(/\s+/g, " ").trim();
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter((paragraph) => paragraph !== "")
    .map((paragraph) => `<p>${escapeHtmlText(paragraph)}</p>`)
    .join("");
}

/** What a business draft was, to tell its examples by (#1228, WN-3). */
export type BusinessDraft = {
  /** The texts as drafted, before the person reviewed them. */
  readonly texts: readonly string[];
  /** For each, whether the model flagged it as holding an example. */
  readonly examples: readonly boolean[];
  /** What the person said about their business: facts they gave. */
  readonly told: string;
};

/** Whether the text `index` is still as `draft` wrote it, and not the person's own: spaces aside. */
const isAsDrafted = (draft: BusinessDraft, index: number, word: string) =>
  word.trim() === draft.texts[index]?.trim();

/** The mark's name for `text`'s field: its own, or its list item's by the item's id. */
const markOf = (text: TextFieldRef) =>
  text.item === undefined ? text.field : itemExampleKey(text.field, text.item.id, text.item.field);

/**
 * Whether `text`, kept as `draft` wrote it, holds an example (#1228, WN-3): it's what somebody is
 * said to have said (#1533), the model flagged it, or it has a detail shaped like a fact that nobody
 * gave, neither the person (in what they told the quick start, or Site Settings) nor the draft's
 * request. An empty one holds none, nor do starter words sent back, as `markWritten` in `commands`
 * judges them.
 */
function holdsExample(
  draft: BusinessDraft,
  index: number,
  text: BusinessText | undefined,
  given: GivenFacts,
) {
  const words = draft.texts[index] ?? "";
  if (words.trim() === "") return false;
  if (draft.examples[index] === true) return true;
  if (text?.saidBy !== undefined) {
    const isStarter = fieldValue(words, text.rich) === text.starter;
    if (text.saidBy.samplesAreExamples === true || !isStarter) return true;
  }
  return holdsMadeUp(plainText(words), text?.price === true, given);
}

/**
 * The facts the person gave, to tell a draft's examples by: what they told it, Site Settings, and
 * what they put in its texts by changing them to `words`, which a later part is told of (#3155). A
 * detail that was in the text before they changed it is still the draft's.
 */
function givenFacts(
  site: SiteDoc,
  draft: BusinessDraft | undefined,
  words: readonly string[],
): GivenFacts {
  let known: ReadonlySet<string> | undefined;
  const keys = () => {
    known ??= new Set([
      ...settingsFactKeys(site.settings),
      ...givenKeysIn([draft?.told ?? ""]),
      ...factKeysIn([site.settings.general.name]),
      ...words.flatMap((word, index) => {
        if (draft === undefined || isAsDrafted(draft, index, word)) return [];
        const before = givenKeysIn([draft.texts[index] ?? ""]);
        return [...givenKeysIn([word])].filter((key) => !before.has(key));
      }),
    ]);
    return known;
  };
  return { has: (key) => keys().has(key), language: languageOf(site) };
}

/**
 * For each of `draft`'s texts, whether it's still as drafted and holds an example (#1228, WN-3):
 * what the review lists, and what {@link keepBusinessWords} marks. `words` are the texts as the
 * person has them now: one they changed is their own.
 */
export function draftExamples(
  site: SiteDoc,
  texts: readonly BusinessText[],
  draft: BusinessDraft,
  words: readonly string[],
): boolean[] {
  const given = givenFacts(site, draft, words);
  return draft.texts.map(
    (_, index) =>
      isAsDrafted(draft, index, words[index] ?? "") &&
      holdsExample(draft, index, texts[index], given),
  );
}

/**
 * Keeps the person's reviewed words, `words[i]` for `texts[i]`, as one undo step labelled as the
 * assistant's. A text left empty keeps the template's sample, as does one whose element has gone.
 * With fewer `words` than `texts`, the draft stopped before it was finished (#3155): the rest keep
 * the template's, and the step says it wrote some.
 *
 * A text kept as `draft` wrote it that holds an example is marked as one, which Site Check lists
 * until the person checks it; one the person changed in review is their own. A testimonial drafted
 * is always an example, with the samples left in it (#1228, WN-3).
 */
export function keepBusinessWords(
  session: Pick<EditorSession, "edit">,
  texts: readonly BusinessText[],
  words: readonly string[],
  draft?: BusinessDraft,
): void {
  const label =
    words.length < texts.length ? "assistant.business.historySome" : "assistant.business.history";
  session.edit("props", assistantLabel(t(label)), (site) => {
    const facts = givenFacts(site, draft, words);
    texts.forEach((text, index) => {
      const word = words[index] ?? "";
      const value = fieldValue(word, text.rich);
      if (value === "" || value.length > MAX_TEXT_LENGTH) return;
      const content = site.pages[text.pageId]?.doc.content ?? [];
      const node = findNode(content, (each) => each.props.id === text.nodeId);
      if (node === undefined) return;
      setTextField(node, text, value);
      if (text.saidBy?.samplesAreExamples === true) markSaid(node.props, text.saidBy.fields);
      if (draft === undefined || !isAsDrafted(draft, index, word)) return;
      if (holdsExample(draft, index, text, facts)) markExamples(node.props, [markOf(text)]);
    });
  });
}
