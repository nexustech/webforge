// @vitest-environment happy-dom
import { PuckRichText } from "@puckeditor/core/rich-text";
import { getSchema } from "@tiptap/core";
import { DOMParser } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import fc from "fast-check";
import { expect, it } from "vitest";
import { changeInto } from "./parse-rich-text.js";
import { RICH_TEXT_EXTENSIONS, RICH_TEXT_OPTIONS } from "./rich-text-options.js";

// Only what differs of a text goes in an editor that has another (#3183): it has to end up as the
// whole text put in would, whatever the two are.

const words = fc.stringMatching(/^[ab]{1,3}$/);
const run = fc.oneof(
  words,
  words.map((text) => `<strong>${text}</strong>`),
  words.map((text) => `<em>${text}</em>`),
  fc.constant("<br>"),
);
const line = fc.array(run, { maxLength: 3 }).map((runs) => runs.join(""));
const paragraph = fc
  .tuple(line, fc.constantFrom("", ' style="text-align: center"'))
  .map(([text, style]) => `<p${style}>${text}</p>`);
const list = fc
  .tuple(
    fc.constantFrom("ul", "ol"),
    fc.array(fc.tuple(paragraph, fc.option(paragraph)), { minLength: 1, maxLength: 3 }),
  )
  .map(
    ([tag, items]) =>
      `<${tag}>${items.map(([own, under]) => `<li>${own}${under === null ? "" : `<ul><li>${under}</li></ul>`}</li>`).join("")}</${tag}>`,
  );
const block = fc.oneof(
  paragraph,
  list,
  paragraph.map((text) => `<blockquote>${text}</blockquote>`),
);
const text = fc.array(block, { minLength: 1, maxLength: 4 }).map((blocks) => blocks.join(""));

const schema = getSchema([PuckRichText.configure(RICH_TEXT_OPTIONS), ...RICH_TEXT_EXTENSIONS]);
const read = (html: string) => {
  const from = document.createElement("div");
  from.innerHTML = html;
  return DOMParser.fromSchema(schema).parse(from);
};

it("is the text given, whatever the editor had", () => {
  fc.assert(
    fc.property(text, text, (had, given) => {
      const { tr } = EditorState.create({ doc: read(had) });
      const next = read(given);
      changeInto(tr, next);
      tr.doc.check();
      expect(tr.doc.toJSON()).toEqual(next.toJSON());
    }),
    { numRuns: 300 },
  );
});

it("leaves a caret after the part that differs with its words", () => {
  // The letter put in is the one before it again, so it can be told from both sides.
  const had = read("<p>loaf</p><p>Rye</p>");
  const { tr } = EditorState.create({ doc: had, selection: TextSelection.create(had, 9) });
  const next = read("<p>loaaf</p><p>Rye</p>");
  changeInto(tr, next);
  expect(tr.doc.eq(next)).toBe(true);
  expect(tr.selection.from).toBe(10);
});
