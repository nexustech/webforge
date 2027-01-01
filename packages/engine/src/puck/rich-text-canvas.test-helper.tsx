import type { Editor } from "@tiptap/core";
import { DEFAULT_THEME, type NodeDoc, type PageDoc, type SharedSectionsDoc } from "@webforge/model";
import type { ComponentDef, ComponentLibrary } from "@webforge/site-components";
import { act } from "react";
import type { CanvasEngine, EngineEdit } from "../canvas-engine.js";
import { componentSelector, RICH_TEXT, RICH_TEXT_MENU } from "./puck-dom.js";
import { createPuckEngine } from "./puck-engine.js";
import { settle } from "./settle.test-helper.js";

/** An element that is one rich text, its `body`. */
export const TEXT: ComponentDef = {
  label: "Text",
  fields: { body: { kind: "richtext", label: "Text", inline: true } },
  defaults: { body: "" },
  render: ({ values }) => <div>{values.body as never}</div>,
};

/** A change made outside the canvas. */
type DocChange = Parameters<CanvasEngine["applyChange"]>[0];

/** How long Puck's editors take to mount, or to take a change. */
const DRAW_MS = 50;

let engine: CanvasEngine | undefined;
let host: HTMLElement | undefined;

/** Closes the canvas a test opened: for `afterEach`. */
export async function closeCanvas(): Promise<void> {
  engine?.destroy();
  engine = undefined;
  await settle();
  host?.remove();
}

/** A page with a {@link TEXT} for each of `bodies`, by its id. */
export const textsPage = (bodies: Readonly<Record<string, string>>): PageDoc => ({
  root: { props: {} },
  content: Object.entries(bodies).map(
    ([id, body]): NodeDoc => ({ type: "Text", props: { id, body } }),
  ),
});

/**
 * A canvas as the app mounts one, with Puck's own rich-text editors, showing `page`; and the edits
 * it reports. An editor is found by its element's id and, in one with several, by its place.
 */
export async function richTextCanvas(
  page: PageDoc,
  library: ComponentLibrary = { components: { Text: TEXT } },
  shared?: SharedSectionsDoc,
) {
  const at = document.body.appendChild(document.createElement("div"));
  const made = createPuckEngine({ iframe: false });
  host = at;
  engine = made;
  const edits: EngineEdit[] = [];
  made.onUserEdit((edit) => edits.push(edit));
  await act(async () => {
    made.mount(at, { library, theme: { ...DEFAULT_THEME, preset: "test" } });
    made.loadPage(page, { header: [], footer: [] }, shared);
  });
  await settle(DRAW_MS);
  const box = (id: string, place = 0) => {
    const found = at.querySelectorAll<HTMLElement & { editor?: Editor }>(
      `${componentSelector(id)} ${RICH_TEXT}`,
    )[place];
    if (found?.editor === undefined) throw new Error(`no editor in ${id}`);
    return { element: found, editor: found.editor };
  };
  /** Puts the focus in the text `id`, as a click does. */
  const edit = async (id: string, place = 0) => {
    await act(async () => made.select(id));
    await settle(DRAW_MS);
    await act(async () => box(id, place).element.focus());
    await settle(DRAW_MS);
  };
  /** Types `words` at the end of the text `id`. Puck may still hold them back. */
  const type = async (id: string, words: string, place = 0) => {
    const { editor } = box(id, place);
    await act(async () => {
      editor.commands.insertContentAt(editor.state.doc.content.size - 1, words);
    });
  };
  /** Changes the page from outside the canvas, as Undo and the Edit panel do. */
  const apply = async (next: DocChange, wait = DRAW_MS) => {
    await act(async () => made.applyChange(next));
    await settle(wait);
  };
  const toolbar = () => at.querySelector(RICH_TEXT_MENU) !== null;
  const press = (name: string) =>
    act(async () => {
      const button = at.querySelector<HTMLButtonElement>(
        `${RICH_TEXT_MENU} button[title="${name}"]`,
      );
      if (button == null) throw new Error(`no ${name}`);
      button.click();
    });
  return { made, host: at, box, edit, type, apply, edits, toolbar, press };
}

/** {@link richTextCanvas} on a page of {@link TEXT}s, its texts given and changed by id. */
export async function textsCanvas(bodies: Readonly<Record<string, string>>) {
  const canvas = await richTextCanvas(textsPage(bodies));
  return {
    ...canvas,
    /** Changes texts from outside the canvas, as Undo and Find and Replace do. */
    change: (next: Readonly<Record<string, string>>, wait?: number) =>
      canvas.apply({ page: textsPage(next) }, wait),
    /** The text `id` as the canvas last sent it. */
    sent: (id: string) =>
      canvas.edits.at(-1)?.page?.content.find((node) => node.props.id === id)?.props.body,
  };
}
