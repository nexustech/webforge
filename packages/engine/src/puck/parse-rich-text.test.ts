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
const blocks = fc.array(block, { maxLength: 2 }).map((some) => some.join(""));

/** A text, and the same with other blocks somewhere in it, or another word in place of one. */
const edited = fc.oneof(
  fc
    .tuple(blocks, blocks, blocks, blocks)
    .map(([start, had, given, end]) => [start + had + end, start + given + end] as const),
  fc.tuple(blocks, fc.nat(), words).map(([had, nth, word]) => {
    const places = [...had.matchAll(/(?<=>)[ab]+(?=<)/g)];
    const place = places[nth % places.length];
    if (place === undefined) return [had, had] as const;
    const end = place.index + place[0].length;
    return [had, had.slice(0, place.index) + word + had.slice(end)] as const;
  }),
);

const schema = getSchema([PuckRichText.configure(RICH_TEXT_OPTIONS), ...RICH_TEXT_EXTENSIONS]);
const read = (html: string) => {
  const from = document.createElement("div");
  from.innerHTML = html;
  return DOMParser.fromSchema(schema).parse(from);
};

it("is the text given, whatever the editor had", () => {
  fc.assert(
    fc.property(edited, ([had, given]) => {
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

/** A paragraph of random texts: its words, which no other has, and how it looks. */
const styled = fc.record({
  list: fc.constantFrom("", "ul", "ol", "blockquote"),
  style: fc.constantFrom("", ' style="text-align: center"'),
  bold: fc.boolean(),
});
type Styled = { readonly list: string; readonly style: string; readonly bold: boolean };
const written = (words: string, { list, style, bold }: Styled) => {
  const own = `<p${style}>${bold ? `<strong>${words}</strong>` : words}</p>`;
  if (list === "") return own;
  return list === "blockquote" ? `<${list}>${own}</${list}>` : `<${list}><li>${own}</li></${list}>`;
};

it("leaves the caret and the selected words in paragraphs whose own words didn't change", () => {
  const paragraphs = fc.array(
    fc.record({
      had: styled,
      given: styled,
      words: fc.constantFrom("kept", "kept", "changed", "gone", "new"),
    }),
    { minLength: 1, maxLength: 6 },
  );
  fc.assert(
    fc.property(paragraphs, fc.nat(), fc.nat(), (all, one, other) => {
      const words = (nth: number) => String.fromCharCode(97 + nth).repeat(3);
      const of = (which: "had" | "given", leftOut: string) =>
        read(
          all
            .map((each, nth) => {
              if (each.words === leftOut) return "";
              const changed = which === "given" && each.words === "changed";
              return written(changed ? words(nth).toUpperCase() : words(nth), each[which]);
            })
            .join("") || "<p>none</p>",
        );
      const [had, next] = [of("had", "new"), of("given", "gone")];
      const kept = all.flatMap((each, nth) => (each.words === "kept" ? [words(nth)] : []));
      const places = [one, other].map((at) => ({ word: kept[at % kept.length], in: at % 4 }));
      const placeIn = (doc: typeof had, { word, in: into }: (typeof places)[number]) => {
        let found = -1;
        doc.descendants((node, at) => {
          if (node.isTextblock && node.textContent === word) found = at + 1 + into;
        });
        return found;
      };
      const [anchor, head] = places.map((place) => placeIn(had, place));
      fc.pre(anchor !== undefined && head !== undefined && anchor > 0 && head > 0);
      const { tr } = EditorState.create({
        doc: had,
        selection: TextSelection.create(had, anchor, head),
      });
      changeInto(tr, next);
      expect(tr.doc.toJSON()).toEqual(next.toJSON());
      expect([tr.selection.anchor, tr.selection.head]).toEqual(
        places.map((place) => placeIn(next, place)),
      );
    }),
    { numRuns: 300 },
  );
});

it("finds its paragraph among others with the same words, and one that changed by its place", () => {
  const moved = (had: string, next: string, place: number) => {
    const doc = read(had);
    const { tr } = EditorState.create({ doc, selection: TextSelection.create(doc, place) });
    changeInto(tr, read(next));
    const { $head } = tr.selection;
    return [$head.index(0), $head.parent.textContent, $head.parentOffset];
  };
  const closed = "<p>Shut</p><p>Shut</p>";
  expect(
    moved(`<p>Mon</p>${closed}<p>Sun</p>`, `<p>Tue</p><p>new</p>${closed}<p>Sat</p>`, 14),
  ).toEqual([3, "Shut", 2]);
  expect(moved("<p>Mon</p><p>Open</p><p>Sun</p>", "<p>Tue</p><p>No</p><p>Sat</p>", 10)).toEqual([
    1,
    "No",
    2,
  ]);
  expect(moved("<p>Mon</p><p>Open</p><p>Sun</p>", "<p>Tue</p>", 10)).toEqual([0, "Tue", 3]);
  // One of two blank lines typed in, or changed altogether: the caret stays in it.
  expect(moved("<p></p><p></p>", "<p>a</p><p></p>", 1)).toEqual([0, "a", 1]);
  const centred = '<p style="text-align: center">Open</p>';
  expect(moved("<p>Shut</p><p>Shut</p>", `${centred}<p>Shut</p>`, 3)).toEqual([0, "Open", 2]);
});
