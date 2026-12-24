// @vitest-environment happy-dom

import { t } from "@webforge/i18n";
import type { PageDoc } from "@webforge/model";
import { DEFAULT_THEME } from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { act } from "react";
import { afterEach, expect, it } from "vitest";
import type { CanvasEngine, EngineEdit } from "../canvas-engine.js";
import { createPuckEngine } from "./puck-engine.js";

/** What the test needs of the Tiptap editor, which keeps itself on its `.ProseMirror` element. */
type TypingEditor = {
  readonly state: { readonly doc: { readonly content: { readonly size: number } } };
  readonly commands: { insertContentAt(at: number, text: string): boolean };
};

const text = {
  label: "Text",
  fields: { body: { kind: "richtext", label: "Text", inline: true } },
  defaults: { body: "<p>Text</p>" },
  render: ({ values }) => <div className="t-text">{values.body as never}</div>,
} satisfies ComponentLibrary["components"][string];
const library: ComponentLibrary = { components: { Text: text } };

const page: PageDoc = {
  root: { props: {} },
  content: [{ type: "Text", props: { id: "t", body: "<p>Tell visitors what you do.</p>" } }],
};

let engine: CanvasEngine | undefined;
let element: HTMLDivElement | undefined;

afterEach(async () => {
  engine?.destroy();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  element?.remove();
});

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

it("sends the text being typed, and keeps the person typing, as it draws with another list of components (#2158)", async () => {
  element = document.createElement("div");
  document.body.append(element);
  engine = createPuckEngine({ iframe: false });
  const edits: EngineEdit[] = [];
  engine.onUserEdit((edit) => edits.push(edit));
  await act(async () => {
    engine?.mount(element as HTMLDivElement, {
      library,
      theme: { ...DEFAULT_THEME, preset: "test" },
    });
    engine?.loadPage(page, { header: [], footer: [] });
  });
  await settle();
  await act(async () => engine?.select("t"));
  await settle();
  const editable = element.querySelector(".ProseMirror") as
    | (HTMLElement & { editor?: TypingEditor })
    | null;
  if (editable?.editor === undefined) throw new Error("No rich-text editor");
  const tiptap = editable.editor;
  await act(async () => editable.focus());
  await settle();

  // A keystroke Puck still holds back, then another list of components.
  tiptap.commands.insertContentAt(tiptap.state.doc.content.size - 1, " Indeed.");
  engine.setLibrary({ components: { Text: { ...text } } });
  await settle();

  // Every element is drawn anew, the editor too: what was typed has reached the document, and the
  // person types on in the new editor, never into nothing.
  const typed = edits.filter((edit) => JSON.stringify(edit.page).includes("Indeed."));
  expect(typed.length).toBeGreaterThan(0);
  const now = element.querySelector(".ProseMirror");
  expect(now).not.toBe(editable);
  expect(document.activeElement).toBe(now);
});

it("draws a page that comes with another list of components after the list, while text is held (C1)", async () => {
  element = document.createElement("div");
  document.body.append(element);
  engine = createPuckEngine({ iframe: false });
  await act(async () => {
    engine?.mount(element as HTMLDivElement, {
      library,
      theme: { ...DEFAULT_THEME, preset: "test" },
    });
    engine?.loadPage(page, { header: [], footer: [] });
  });
  await settle();
  await act(async () => engine?.select("t"));
  await settle();
  const editable = element.querySelector(".ProseMirror") as
    | (HTMLElement & { editor?: TypingEditor })
    | null;
  if (editable?.editor === undefined) throw new Error("No rich-text editor");
  const tiptap = editable.editor;
  await act(async () => editable.focus());
  await settle();

  // Every text the canvas shows from here on: never Puck's stand-in for an unknown component.
  const shown: string[] = [];
  const observer = new MutationObserver(() => shown.push(element?.textContent ?? ""));
  observer.observe(element, { childList: true, subtree: true, characterData: true });

  // A keystroke Puck still holds back, then a list with a Badge and a page that has one.
  tiptap.commands.insertContentAt(tiptap.state.doc.content.size - 1, " Indeed.");
  const badge = {
    label: "Badge",
    fields: {},
    defaults: {},
    render: () => <span className="t-badge">New badge</span>,
  } satisfies ComponentLibrary["components"][string];
  engine.setLibrary({ components: { Text: text, Badge: badge } });
  engine.applyChange({
    page: { ...page, content: [...page.content, { type: "Badge", props: { id: "b" } }] },
  });
  await settle();
  observer.disconnect();

  expect(element.querySelector(".t-badge")?.textContent).toBe("New badge");
  expect(shown.filter((text) => text.includes(t("puck.canvas.unknownElement")))).toEqual([]);
});
