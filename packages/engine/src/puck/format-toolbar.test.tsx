// @vitest-environment happy-dom
import { Editor, Mark, Node } from "@tiptap/core";
import { reason } from "@webforge/i18n";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { applyChromeStyles } from "./chrome.js";
import { TIP_ATTRIBUTE, WHY_ATTRIBUTE } from "./frame-tooltips.js";
import { createFormatToolbar } from "./rich-text.js";

// Why Link…, Remove link and Rewrite… are off, in the toolbar over text being edited on the canvas (#2801).

// The smallest schema rich text has: paragraphs of text, and links for Link… to find.
const Doc = Node.create({ name: "doc", topNode: true, content: "block+" });
const Paragraph = Node.create({
  name: "paragraph",
  group: "block",
  content: "inline*",
  parseHTML: () => [{ tag: "p" }],
  renderHTML: () => ["p", 0],
});
const Text = Node.create({ name: "text", group: "inline" });
const Link = Mark.create({
  name: "link",
  parseHTML: () => [{ tag: "a" }],
  renderHTML: () => ["a", 0],
});

const ThemeColor = Mark.create({
  name: "themeColor",
  addAttributes: () => ({ role: { default: null } }),
  parseHTML: () => [],
  renderHTML: () => ["span", 0],
});

const Toolbar = createFormatToolbar(
  () => async () => undefined,
  () => async () => undefined,
);

let root: Root | undefined;
let editor: Editor | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  editor?.destroy();
  document.body.replaceChildren();
});

/** Draws the toolbar for `of`, an editor or, before Puck has made one, null. */
async function draw(of: Editor | null) {
  const element = document.body.appendChild(document.createElement("div"));
  root = createRoot(element);
  await act(async () => {
    root?.render(
      <Toolbar editor={of as never} editorState={null} readOnly={false}>
        {null}
      </Toolbar>,
    );
  });
}

function editorWith(content: string): Editor {
  editor?.destroy();
  editor = new Editor({ extensions: [Doc, Paragraph, Text, Link, ThemeColor], content });
  return editor;
}

const link = () => document.querySelector<HTMLButtonElement>('[title="Link…"]');
const unlink = () => document.querySelector<HTMLButtonElement>('[title="Remove link"]');
const rewrite = () => document.querySelector<HTMLSelectElement>('[aria-label="Rewrite…"]');
/** Why `control` says it's off, as its tooltip finds it: on it or on an element round it. */
const whyOf = (control: Element | null) =>
  control?.closest(`[${WHY_ATTRIBUTE}]`)?.getAttribute(WHY_ATTRIBUTE) ?? null;

describe("the format toolbar's controls for selected text (#2801)", () => {
  it("says no text is selected while only the caret is in it, and nothing once some is", async () => {
    const editor = editorWith("<p>Opening times</p>");
    editor.commands.setTextSelection(3);
    await draw(editor);
    for (const control of [link(), rewrite()]) {
      expect(control?.disabled).toBe(true);
      expect(whyOf(control)).toBe(reason("canvas.richText.noText"));
    }
    // Ours has a tooltip to say it in; Puck's keeps its title, taken as one on pointing at it.
    expect(rewrite()?.getAttribute(TIP_ATTRIBUTE)).toBe("Rewrite…");

    const before = link();
    await act(async () => editor.commands.setTextSelection({ from: 1, to: 8 }));
    for (const control of [link(), rewrite()]) {
      expect(control?.disabled).toBe(false);
      expect(whyOf(control)).toBeNull();
    }
    // The same button, not one put in its place.
    expect(link()).toBe(before);
  });

  it("is on at the caret in a link, for changing it", async () => {
    const editor = editorWith("<p><a>Opening</a> times</p>");
    editor.commands.setTextSelection(3);
    await draw(editor);
    expect(link()?.disabled).toBe(false);
    expect(whyOf(link())).toBeNull();
  });

  it("draws Rewrite… as off only while it is, as Puck draws its own buttons", async () => {
    const stop = applyChromeStyles(document, document);
    try {
      const editor = editorWith("<p>Opening times</p>");
      editor.commands.setTextSelection(3);
      await draw(editor);
      const opacity = () => {
        const control = rewrite();
        return control === null ? null : getComputedStyle(control).opacity;
      };
      expect(opacity()).toBe("0.54");
      await act(async () => editor.commands.setTextSelection({ from: 1, to: 8 }));
      expect(opacity()).not.toBe("0.54");
    } finally {
      stop();
    }
  });

  it("follows the caret into a link and out of it", async () => {
    const editor = editorWith("<p><a>Opening</a> times</p>");
    editor.commands.setTextSelection(12);
    await draw(editor);
    expect(whyOf(link())).toBe(reason("canvas.richText.noText"));
    // Remove link too, in its place whether it's on or off: what's after it never moves (#3079).
    const remove = unlink();
    expect(remove?.disabled).toBe(true);
    expect(whyOf(remove)).toBe(reason("canvas.richText.noLink"));

    await act(async () => editor.commands.setTextSelection(3));
    expect(link()?.disabled).toBe(false);
    expect(whyOf(link())).toBeNull();
    expect(unlink()).toBe(remove);
    expect(remove?.disabled).toBe(false);
    expect(whyOf(remove)).toBeNull();

    await act(async () => editor.commands.setTextSelection(12));
    expect(unlink()).toBe(remove);
    expect(link()?.disabled).toBe(true);
    expect(whyOf(link())).toBe(reason("canvas.richText.noText"));
  });

  it("shows the selected text's own colour as the selection moves", async () => {
    const editor = editorWith("<p>Opening times</p>");
    editor
      .chain()
      .setTextSelection({ from: 1, to: 8 })
      .setMark("themeColor", { role: "brand" })
      .run();
    await draw(editor);
    const colour = () => document.querySelector<HTMLSelectElement>('[aria-label="Text colour"]');
    expect(colour()?.value).toBe("brand");
    await act(async () => editor.commands.setTextSelection({ from: 10, to: 13 }));
    expect(colour()?.value).toBe("");
  });

  it("is off with no reason while there's no editor yet: nothing is wrong with the selection", async () => {
    await draw(null);
    for (const control of [link(), unlink(), rewrite()]) {
      expect(control?.disabled).toBe(true);
      expect(whyOf(control)).toBeNull();
    }
  });
});
