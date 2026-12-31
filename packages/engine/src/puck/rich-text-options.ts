import type { Field } from "@puckeditor/core";
import { RICH_TEXT_FILE_LINK, RICH_TEXT_LIST_LINK, RICH_TEXT_PAGE_LINK } from "@webforge/model";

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
