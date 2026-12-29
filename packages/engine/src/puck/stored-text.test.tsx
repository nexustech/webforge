// @vitest-environment happy-dom

import type { Editor } from "@tiptap/core";
import { DEFAULT_THEME, type NodeDoc, type PageDoc } from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { CanvasEngine, EngineEdit } from "../canvas-engine.js";
import { RICH_TEXT_MENU } from "./puck-dom.js";
import { createPuckEngine } from "./puck-engine.js";
import { createTextEditor } from "./text-editor.js";

// How a stored rich text reads in an editor (#3056), on the canvas as Puck mounts one and in the
// Edit panel: the same in both, and as the page draws it. And what a text changed from outside
// leaves of the toolbar over it (#3077; our Puck patch, ADR 0007 item 16).

/** Texts as a site may have them, with what an editor makes of each. */
const TEXTS: Readonly<Record<string, readonly [stored: string, read: string]>> = {
  // A line's end alone between formatted words: Tiptap drops it as it starts and as it's set.
  formatted: [
    "<p><strong>Open</strong>\n<em>daily</em></p>",
    "<p><strong>Open</strong> <em>daily</em></p>",
  ],
  indented: [
    "<p><b>Open</b>\r\n    <i>daily</i></p>",
    "<p><strong>Open</strong> <em>daily</em></p>",
  ],
  // The editor writes this one as it's stored, so Puck never sets it: read right as it starts.
  wrapped: ["<p>Baked\ndaily</p>", "<p>Baked daily</p>"],
  spacesRound: [
    "<p><b>Baked </b>\n <i> daily</i></p>",
    "<p><strong>Baked </strong><em>daily</em></p>",
  ],
  edges: ["<p>\n  Baked <b>daily\n </b>\n</p>", "<p>Baked <strong>daily</strong></p>"],
  besideBreak: ["<p>Mon<br />\n  Tue \n<br>Wed</p>", "<p>Mon<br>Tue<br>Wed</p>"],
  // What someone typed: no line's end among the spaces.
  twoSpaces: ["<p>Fri.  <b>Closed</b>  Sat</p>", "<p>Fri.  <strong>Closed</strong>  Sat</p>"],
  spacesAtEdge: ["<p> Fri </p><p> </p>", "<p> Fri </p><p> </p>"],
  // A fixed space isn't a line's own space.
  fixedBefore: ["<p>10&nbsp;\nam</p>", "<p>10&nbsp; am</p>"],
  fixedAfter: ["<p>10\n&nbsp;am</p>", "<p>10 &nbsp;am</p>"],
  fixedAtEdge: ["<p>\n&nbsp;am</p>", "<p>&nbsp;am</p>"],
  list: [
    "<ul>\n  <li>Rye\n  </li>\n  <li>\n    <p>Oat</p>\n  </li>\n</ul>\n\n<p>Fresh</p>\n",
    "<ul><li><p>Rye</p></li><li><p>Oat</p></li></ul><p>Fresh</p>",
  ],
  aroundList: [
    "<ul><li>Rye\nloaf<ul><li>Dark\n</li></ul></li></ul>",
    "<ul><li><p>Rye loaf</p><ul><li><p>Dark</p></li></ul></li></ul>",
  ],
  afterBlock: ["<ul><li><p>Rye</p>\nloaf</li></ul>", "<ul><li><p>Rye</p><p>loaf</p></li></ul>"],
  spacesBetweenBlocks: [
    "<ul> <li>Rye</li> <li>Oat</li> </ul> <p>Fresh</p>",
    "<ul><li><p>Rye</p></li><li><p>Oat</p></li></ul><p>Fresh</p>",
  ],
  noParagraph: ["Fish &amp;\nchips", "<p>Fish &amp; chips</p>"],
  empty: ["", "<p></p>"],
  blank: ["<p>\n</p>", "<p></p>"],
};

const text = {
  label: "Text",
  fields: { body: { kind: "richtext", label: "Text", inline: true } },
  defaults: { body: "" },
  render: ({ id, values }) => <div className={`t-${id}`}>{values.body as never}</div>,
} satisfies ComponentLibrary["components"][string];
const library: ComponentLibrary = { components: { Text: text } };

const settle = (ms = 50) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

let engine: CanvasEngine | undefined;
let element: HTMLElement | undefined;
afterEach(async () => {
  engine?.destroy();
  await settle(20);
  element?.remove();
});

const pageOf = (bodies: Readonly<Record<string, string>>): PageDoc => ({
  root: { props: {} },
  content: Object.entries(bodies).map(
    ([id, body]): NodeDoc => ({ type: "Text", props: { id, body } }),
  ),
});

/** A canvas with a Text for each of `bodies`, by its id, and the edits it reports. */
async function canvas(bodies: Readonly<Record<string, string>>) {
  const host = document.body.appendChild(document.createElement("div"));
  const made = createPuckEngine({ iframe: false });
  element = host;
  engine = made;
  const edits: EngineEdit[] = [];
  made.onUserEdit((edit) => edits.push(edit));
  await act(async () => {
    made.mount(host, { library, theme: { ...DEFAULT_THEME, preset: "test" } });
    made.loadPage(pageOf(bodies), { header: [], footer: [] });
  });
  await settle();
  const box = (id: string) => {
    const found = host.querySelector<HTMLElement & { editor?: Editor }>(`.t-${id} .ProseMirror`);
    if (found?.editor === undefined) throw new Error(`no editor in ${id}`);
    return { element: found, editor: found.editor };
  };
  /** Puts the focus in the text `id`, as a click does. */
  const edit = async (id: string) => {
    await act(async () => made.select(id));
    await settle();
    await act(async () => box(id).element.focus());
    await settle();
  };
  /** Changes texts from outside the canvas, as Undo and Find and Replace do. */
  const change = async (next: Readonly<Record<string, string>>) => {
    await act(async () => made.applyChange({ page: pageOf(next) }));
    await settle();
  };
  /** The text `id` as the canvas last sent it. */
  const sent = (id: string) =>
    edits.at(-1)?.page?.content.find((node) => node.props.id === id)?.props.body;
  const toolbar = () => host.querySelector(RICH_TEXT_MENU) !== null;
  const press = (name: string) =>
    act(async () => {
      const button = host.querySelector<HTMLButtonElement>(
        `${RICH_TEXT_MENU} button[title="${name}"]`,
      );
      if (button == null) throw new Error(`no ${name}`);
      button.click();
    });
  return { made, box, edit, change, edits, sent, toolbar, press };
}

const stored = Object.fromEntries(Object.entries(TEXTS).map(([id, [html]]) => [id, html]));
const read = Object.fromEntries(Object.entries(TEXTS).map(([id, [, html]]) => [id, html]));

describe("a stored text in an editor (#3056)", () => {
  it("reads on the canvas as the page draws it, its spaces kept, and is no edit as it's opened", async () => {
    const { box, edit, edits } = await canvas(stored);
    const now = Object.fromEntries(Object.keys(TEXTS).map((id) => [id, box(id).editor.getHTML()]));
    expect(now).toEqual(read);

    for (const id of ["formatted", "wrapped", "twoSpaces", "empty"]) {
      await edit(id);
      await act(async () => box(id).element.blur());
    }
    // Past the moment Puck holds an edit back.
    await settle(300);
    expect(edits).toEqual([]);
  });

  it("reads the same in the Edit panel, as it opens and as the site changes it", () => {
    const at = document.body.appendChild(document.createElement("div"));
    const sent: string[] = [];
    for (const [id, [html, expected]] of Object.entries(TEXTS)) {
      const inPanel = (first: string) => {
        const editor = createTextEditor({
          element: at,
          text: first,
          maxLength: 20_000,
          onChange: (next) => sent.push(next),
          pickLink: async () => null,
        });
        const written = () =>
          at.querySelector<HTMLElement & { editor?: Editor }>(".ProseMirror")?.editor?.getHTML();
        return { editor, written };
      };
      const opened = inPanel(html);
      expect(opened.written(), id).toBe(expected);
      opened.editor.destroy();
      const changed = inPanel("<p>Other</p>");
      changed.editor.setText(html);
      expect(changed.written(), id).toBe(expected);
      changed.editor.destroy();
      at.replaceChildren();
    }
    expect(sent).toEqual([]);
    at.remove();
  });

  it("keeps the space in what the first key saves", async () => {
    const { box, edit, sent } = await canvas(stored);
    await edit("formatted");
    await act(async () => {
      box("formatted").editor.commands.insertContentAt(11, "!");
    });
    await settle(300);
    expect(sent("formatted")).toBe("<p><strong>Open</strong> <em>daily!</em></p>");
    // The others are as they were stored.
    expect(sent("wrapped")).toBe(stored.wrapped);
  });

  it("puts HTML in as it reads it whatever the options, and Tiptap's own content as it is", async () => {
    const { box, edit, edits, sent } = await canvas({ t: "<p>Rye</p>" });
    await edit("t");
    const { editor } = box("t");
    const html = "<p><b>Open</b>\n<i>daily</i></p>";
    for (const parseOptions of [undefined, { preserveWhitespace: "full" as const }]) {
      editor.commands.setContent(html, { emitUpdate: false, parseOptions });
      expect(editor.getHTML()).toBe("<p><strong>Open</strong> <em>daily</em></p>");
      editor.commands.setContent("<p>Rye</p>", { emitUpdate: false, parseOptions });
    }
    await settle(300);
    expect(edits).toEqual([]);

    editor.commands.setContent({ type: "doc", content: [{ type: "paragraph" }] });
    expect(editor.getHTML()).toBe("<p></p>");
    // Tiptap's own check of HTML the text can't hold still refuses it.
    expect(() =>
      editor.commands.setContent("<table></table>", { errorOnInvalidContent: true }),
    ).toThrow();
    // Without the option, a change is sent; an emptied text is one empty paragraph.
    await act(async () => {
      editor.commands.setContent(html);
    });
    await settle(300);
    expect(sent("t")).toBe("<p><strong>Open</strong> <em>daily</em></p>");
    editor.commands.clearContent();
    expect(editor.getHTML()).toBe("<p></p>");
    expect(editor.state.doc.childCount).toBe(1);
  });
});

describe("16. the toolbar over a text (ADR 0007, #3077)", () => {
  const TWO = { a: "<p>Rye</p>", b: "<p>Oat</p>" };

  it("goes as a change from outside replaces the text's editor, and is back on the text's focus", async () => {
    const { box, edit, change, edits, sent, toolbar, press } = await canvas(TWO);
    await edit("a");
    const old = box("a").editor;
    expect(toolbar()).toBe(true);
    // Focus elsewhere, as in Find and Replace: Puck keeps the toolbar then.
    await act(async () => box("a").element.blur());
    expect(toolbar()).toBe(true);

    await change({ ...TWO, a: "<p>Spelt</p>" });
    expect(box("a").editor).not.toBe(old);
    expect(toolbar()).toBe(false);
    expect(edits).toEqual([]);

    await edit("a");
    await press("Bulleted list");
    await settle(300);
    expect(sent("a")).toBe("<ul><li><p>Spelt</p></li></ul>");
  });

  it("stays as another text changes", async () => {
    const { edit, change, toolbar } = await canvas(TWO);
    await edit("a");
    await change({ ...TWO, b: "<p>Barley</p>" });
    expect(toolbar()).toBe(true);
  });

  it("stays and works on the new editor, where the person was typing in the old", async () => {
    const { made, box, edit, sent, toolbar, press } = await canvas(TWO);
    await edit("a");
    const old = box("a").editor;
    // Every editor mounts anew, and the engine puts the focus back in the text being typed.
    await act(async () => made.setLibrary({ components: { Text: { ...text } } }));
    await settle();
    expect(box("a").editor).not.toBe(old);
    expect(document.activeElement === box("a").element).toBe(true);
    expect(toolbar()).toBe(true);
    await press("Bulleted list");
    await settle(300);
    expect(sent("a")).toBe("<ul><li><p>Rye</p></li></ul>");
  });

  it("stays over the text edited now, as the one edited before it goes", async () => {
    const { edit, change, toolbar } = await canvas(TWO);
    await edit("a");
    await edit("b");
    await change({ ...TWO, a: "<p>Spelt</p>" });
    expect(toolbar()).toBe(true);
    await change({ b: "<p>Oat</p>" });
    expect(toolbar()).toBe(true);
  });
});
