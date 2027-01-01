import type { Field } from "@puckeditor/core";
import type { Extensions } from "@tiptap/core";
import { RICH_TEXT_FILE_LINK, RICH_TEXT_LIST_LINK, RICH_TEXT_PAGE_LINK } from "@webforge/model";
import { MarkdownPaste } from "./markdown-paste.js";
import { StoredText } from "./parse-rich-text.js";
import { Quotation } from "./quotation.js";
import { ReadCaret } from "./read-caret.js";
import { ThemeColor, ThemeHighlight } from "./text-marks.js";
import { TypedSpaces } from "./typed-spaces.js";

/** Puck's rich-text field, whose options choose its editor's formatting. */
type RichtextField = Extract<Field, { type: "richtext" }>;

/**
 * Link addresses rich text may hold: the site's own pages and documents (1.28), web pages, email
 * and phone. Others are dropped, pasted ones too.
 */
const ALLOWED_LINK = new RegExp(
  `^(https?:|mailto:|tel:|${RICH_TEXT_PAGE_LINK}|${RICH_TEXT_FILE_LINK}|${RICH_TEXT_LIST_LINK})`,
  "i",
);

/**
 * The formatting rich text allows (F-ED-3, C1, ST-3): bold, italic, underline, links, bullet and
 * numbered lists and alignment, in paragraphs, and a highlight or text colour from the theme's roles
 * (`text-marks.ts`). The editor's schema has nothing else, so text pasted from Word or a web page
 * keeps only that: headings become paragraphs, and fonts, colours of their own, tables, images,
 * strikethrough and the like are dropped. Puck always adds alignment itself.
 *
 * A quotation is kept but not made (`quotation.ts`, #3143), so Puck's own is off.
 */
export const RICH_TEXT_OPTIONS: NonNullable<RichtextField["options"]> = {
  blockquote: false,
  code: false,
  codeBlock: false,
  heading: false,
  horizontalRule: false,
  strike: false,
  // Mod+U (ST-3). Site Check's tip says underlined text can be taken for a link.
  underline: {},
  link: {
    // A click in the editor places the caret; it doesn't follow the link.
    openOnClick: false,
    autolink: false,
    // The address, and `target="_blank"` where the link dialog asks for a new tab; no `rel` (the
    // export adds `noopener`).
    HTMLAttributes: { target: null, rel: null },
    isAllowedUri: (url) => ALLOWED_LINK.test(url),
  },
};

/**
 * What both editors of rich text, the canvas's and the Edit panel's, have besides
 * {@link RICH_TEXT_OPTIONS}: the caret read before it's used (#3079), how a stored text is read
 * (#3056), several spaces typed in a row kept (#3204), quotations kept (#3143), the theme's highlight and text colour (ST-3), and Markdown pasted
 * as the formatting it stands for (BS9-4). A text one of them keeps, the other does.
 */
export const RICH_TEXT_EXTENSIONS: Extensions = [
  ReadCaret,
  StoredText,
  TypedSpaces,
  Quotation,
  ThemeHighlight,
  ThemeColor,
  MarkdownPaste,
];
