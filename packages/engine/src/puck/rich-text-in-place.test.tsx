// @vitest-environment happy-dom

import {
  copiedNodeId,
  type PageDoc,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SharedSectionsDoc,
} from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { siteLibrary } from "@webforge/site-components";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { closeCanvas, richTextCanvas, TEXT, textsCanvas } from "./rich-text-canvas.test-helper.js";
import { settle } from "./settle.test-helper.js";
import { CARET_CHANGES, caretsIn, selectedIn } from "./text-editor.test-helper.js";

// A rich text changed from outside the canvas, as by the Edit panel, Undo or an AI app (ADR 0004,
// point 6): it goes in the editor that's there, as making another for each letter typed in the panel
// fell behind on a slow computer (#3183). Only a text typed in on the canvas gets a new editor, as
// Puck's ignores a change from outside for 200 ms after each letter. Puck's own editors, mounted.

/** Longer than Puck holds an edit back, or ignores a change from outside. */
const PAST_TYPING_MS = 300;

afterEach(closeCanvas);

describe("a text changed from outside the canvas (#3183)", () => {
  it("goes in the editor that's there, letter by letter, as no edit", async () => {
    const { box, change, edits } = await textsCanvas({ a: "<p>Rye</p>", b: "<p>Oat</p>" });
    const { editor } = box("a");
    let words = "Rye";
    for (const letter of " loaves") {
      words += letter;
      await change({ a: `<p>${words}</p>`, b: "<p>Oat</p>" }, 0);
      expect(editor.getHTML()).toBe(`<p>${words}</p>`);
    }
    expect(box("a").editor === editor).toBe(true);
    await settle(PAST_TYPING_MS);
    expect(edits).toEqual([]);
  });

  it("gets one new editor after typing on the canvas, and goes in that one from then on", async () => {
    const { box, edit, type, change } = await textsCanvas({ a: "<p>Rye</p>" });
    await edit("a");
    await type("a", "!");
    await act(async () => box("a").element.blur());
    const typedIn = box("a").editor;

    await change({ a: "<p>Rye!b</p>" });
    const made = box("a").editor;
    expect(made === typedIn).toBe(false);
    for (const words of ["Rye!br", "Rye!bre", "Rye!bread"]) {
      await change({ a: `<p>${words}</p>` }, 0);
      expect(box("a").editor.getHTML()).toBe(`<p>${words}</p>`);
    }
    expect(box("a").editor === made).toBe(true);
  });

  it("shows at once in a text just typed in, with the focus in it or gone (#146)", async () => {
    for (const leave of [false, true]) {
      const { box, edit, type, change } = await textsCanvas({ a: "<p>Rye</p>" });
      await edit("a");
      await type("a", "!");
      if (leave) await act(async () => box("a").element.blur());
      await change({ a: "<p>Rye</p>" });
      expect(box("a").editor.getHTML(), `left: ${leave}`).toBe("<p>Rye</p>");
      await closeCanvas();
    }
  });

  it("shows in a text where a letter was typed and deleted, so its words are as they were", async () => {
    const { box, edit, type, change } = await textsCanvas({ a: "<p>Rye</p>" });
    await edit("a");
    await type("a", "!");
    await act(async () => {
      box("a").editor.commands.deleteRange({ from: 4, to: 5 });
    });
    expect(box("a").editor.getHTML()).toBe("<p>Rye</p>");
    await act(async () => box("a").element.blur());
    await change({ a: "<p>Spelt</p>" });
    expect(box("a").editor.getHTML()).toBe("<p>Spelt</p>");
  });

  it("shows in a text just typed in after a change to another one in between", async () => {
    const { box, edit, type, change } = await textsCanvas({ a: "<p>Rye</p>", b: "<p>Oat</p>" });
    await edit("a");
    await type("a", "!");
    await act(async () => box("a").element.blur());
    await change({ a: "<p>Rye!</p>", b: "<p>Barley</p>" }, 0);
    await change({ a: "<p>Rye</p>", b: "<p>Barley</p>" });
    expect(box("a").editor.getHTML()).toBe("<p>Rye</p>");
    expect(box("b").editor.getHTML()).toBe("<p>Barley</p>");
  });

  it("doesn't count a format chosen with nothing selected, or a text put in, as typing", async () => {
    const { box, edit, change, press } = await textsCanvas({ a: "<p>Rye</p>" });
    await change({ a: "<p>Oat</p>" });
    await edit("a");
    await press("Bold");
    expect(box("a").editor.state.storedMarks?.map(({ type }) => type.name)).toEqual(["bold"]);
    await act(async () => box("a").element.blur());
    const { editor } = box("a");
    await change({ a: "<p>Spelt</p>" });
    expect(box("a").editor === editor).toBe(true);
    expect(editor.getHTML()).toBe("<p>Spelt</p>");
  });
});

describe("the caret and the selected words in a text changed from outside (#3183)", () => {
  const HOURS = "<p>Open daily</p><p>Closed on feast days</p><p>Ring first</p>";
  const typedInPanel = HOURS.replace("first", "first!");

  for (const elsewhere of [false, true]) {
    it(`stay in their paragraph, for the toolbar and an Undo${elsewhere ? ", after typing in another text" : ""}`, async () => {
      const other = elsewhere ? "<p>Rye bread and cakes!</p>" : "<p>Rye bread and cakes</p>";
      const { box, edit, type, change, press, sent } = await textsCanvas({
        a: HOURS,
        b: "<p>Rye bread and cakes</p>",
      });
      if (elsewhere) {
        await edit("b");
        await type("b", "!");
        await settle(PAST_TYPING_MS);
      }
      await edit("a");
      const { editor, element } = box("a");
      await act(async () => void editor.commands.setTextSelection(5));
      await act(async () => element.blur());
      for (const a of [typedInPanel, HOURS, typedInPanel]) {
        await change({ a, b: other });
        expect(editor.getHTML()).toBe(a);
        expect(editor.state.selection.from).toBe(5);
      }
      await press("Bulleted list");
      await settle(PAST_TYPING_MS);
      expect(sent("a")).toBe(
        "<ul><li><p>Open daily</p></li></ul><p>Closed on feast days</p><p>Ring first!</p>",
      );
    });
  }

  for (const { change: what, from, to } of CARET_CHANGES) {
    it(`stay in their paragraphs: ${what}`, async () => {
      const { box, edit, change } = await textsCanvas({ a: from });
      await edit("a");
      const { editor, element } = box("a");
      await act(async () => element.blur());
      for (const selected of caretsIn(editor)) {
        await act(async () => void editor.commands.setTextSelection(selected));
        const words = selectedIn(editor);
        for (const a of [to, from]) {
          await change({ a }, 0);
          expect(editor.getHTML()).toBe(a);
          expect(selectedIn(editor)).toEqual(words);
        }
      }
      expect(box("a").editor === editor).toBe(true);
    });
  }

  it("stay selected as words come before them, and a format goes on them", async () => {
    const { box, edit, change, press, sent } = await textsCanvas({ a: HOURS });
    await edit("a");
    const { editor, element } = box("a");
    // "Closed"
    await act(async () => void editor.commands.setTextSelection({ from: 13, to: 19 }));
    await act(async () => element.blur());
    await change({ a: HOURS.replace("Open", "We open") });
    await press("Bold");
    await settle(PAST_TYPING_MS);
    expect(sent("a")).toBe(
      "<p>We open daily</p><p><strong>Closed</strong> on feast days</p><p>Ring first</p>",
    );
  });
});

describe("the same, in an element with two rich texts, and in a shared section used twice", () => {
  const library: ComponentLibrary = {
    components: {
      Text: TEXT,
      Pair: {
        label: "Pair",
        fields: {
          one: { kind: "richtext", label: "One", inline: true },
          two: { kind: "richtext", label: "Two", inline: true },
        },
        defaults: { one: "", two: "" },
        render: ({ values }) => (
          <div>
            <div>{values.one as never}</div>
            <div>{values.two as never}</div>
          </div>
        ),
      },
    },
  };

  it("shows each text of an element after typing in the other", async () => {
    const page = (one: string, two: string): PageDoc => ({
      root: { props: {} },
      content: [{ type: "Pair", props: { id: "p", one, two } }],
    });
    const { box, edit, type, apply } = await richTextCanvas(
      page("<p>Rye</p>", "<p>Oat</p>"),
      library,
    );
    await edit("p", 1);
    await type("p", "!", 1);
    await apply({ page: page("<p>Spelt</p>", "<p>Oat!</p>") });
    expect([box("p", 0), box("p", 1)].map(({ editor }) => editor.getHTML())).toEqual([
      "<p>Spelt</p>",
      "<p>Oat!</p>",
    ]);
    await apply({ page: page("<p>Spelt</p>", "<p>Oat</p>") });
    expect(box("p", 1).editor.getHTML()).toBe("<p>Oat</p>");
  });

  it("shows in both copies of a shared section, one of them just typed in", async () => {
    const HOURS = "shared-hours" as SharedSectionId;
    const shared = (body: string): SharedSectionsDoc => ({
      [HOURS]: {
        id: HOURS,
        name: "Hours",
        section: { type: "Text", props: { id: "hours", body } },
      },
    });
    const page: PageDoc = {
      root: { props: {} },
      content: ["c1", "c2"].map((id) => ({
        type: SHARED_COPY_TYPE,
        props: { id, sharedSectionId: HOURS },
      })),
    };
    const { box, edit, type, apply } = await richTextCanvas(page, library, shared("<p>Nine</p>"));
    const [first, second] = ["c1", "c2"].map((copy) => copiedNodeId(copy, "hours"));
    if (first === undefined || second === undefined) throw new Error("no copies");
    await edit(first);
    await type(first, "!");
    for (const body of ["<p>Ten</p>", "<p>Ten to</p>", "<p>Ten to five</p>"]) {
      await apply({ page, shared: shared(body) }, 0);
      expect([first, second].map((id) => box(id).editor.getHTML())).toEqual([body, body]);
    }
  });
});

it("shows each change from outside in every component with a rich text on the canvas, typed in just before or not", async () => {
  const RICH = Object.entries(siteLibrary.components).flatMap(([type, def]) => {
    const names = Object.entries(def.fields)
      .filter(([, field]) => field.kind === "richtext" && field.inline === true)
      .map(([name]) => name);
    return names.length === 0 ? [] : [{ type, def, names }];
  });
  expect(RICH.map(({ type }) => type)).toEqual(
    expect.arrayContaining(["Text", "FaqItem", "MenuItem", "Quote", "Faq", "Gallery"]),
  );
  const textsOf = (names: readonly string[], words: string) =>
    names.map((name) => `<p>${name} ${words}</p>`);
  /** One of each of them, its texts saying `words`, or `own` in the element `id`. */
  const page = (words: string, id?: string, own = words): PageDoc => ({
    root: { props: {} },
    content: RICH.map(({ type, def, names }) => ({
      type,
      props: {
        ...def.defaults,
        // A text that can be left out (`OPTIONAL_TEXT_FIELDS`) is shown.
        ...("showText" in def.fields ? { showText: true } : {}),
        id: type,
        ...Object.fromEntries(
          names.map((name, at) => [name, textsOf(names, type === id ? own : words)[at]]),
        ),
      },
    })),
  });
  const { box, edit, type: typeIn, apply } = await richTextCanvas(page("one"), siteLibrary);
  const shown = (type: string, names: readonly string[]) =>
    names.map((_, at) => box(type, at).editor.getHTML()).sort();
  // A change, its Undo and its Redo, of the whole page.
  for (const words of ["one", "two", "one", "two"]) {
    await apply({ page: page(words) });
    for (const { type, names } of RICH) {
      expect(shown(type, names), type).toEqual(textsOf(names, words).sort());
    }
  }
  for (const { type, names } of RICH) {
    for (const [at] of names.entries()) {
      await edit(type, at);
      await typeIn(type, "!", at);
      await act(async () => box(type, at).element.blur());
      for (const words of ["three", "two"]) {
        await apply({ page: page("two", type, words) }, 0);
        expect(shown(type, names), type).toEqual(textsOf(names, words).sort());
      }
    }
  }
});
