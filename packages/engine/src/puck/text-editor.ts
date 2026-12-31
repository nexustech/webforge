import { PuckRichText } from "@puckeditor/core/rich-text";
import { Editor, Extension, getHTMLFromFragment, isActive } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { DisabledReasonText } from "@webforge/i18n";
import type { TextMarkRole } from "@webforge/model";
import { readCaret } from "./read-caret.js";
import { RICH_TEXT_EXTENSIONS, RICH_TEXT_OPTIONS } from "./rich-text-options.js";
import { createTextKeys, type PickLink, pickLinkInto } from "./text-keys.js";
import { markRoles, type TextMarkName } from "./text-marks.js";
import { inLink, markRole, noTextSelected, removeLink, setMarkRole } from "./text-tools.js";

/** What a button of the format toolbar turns on and off in the selected text. */
export type TextFormat = "bold" | "italic" | "underline" | "bulletList" | "orderedList";

/** Where the format toolbar aligns the selected paragraphs. */
export type TextAlignment = "left" | "center" | "right";

const FORMATS: readonly TextFormat[] = ["bold", "italic", "underline", "bulletList", "orderedList"];
const ALIGNMENTS: readonly TextAlignment[] = ["left", "center", "right"];

/** What a {@link TextEditor}'s toolbar shows of the text at the selection: new on every change. */
export type TextEditorState = {
  readonly formats: readonly TextFormat[];
  /** None while the selection has more than one, or one the toolbar doesn't offer. */
  readonly alignment: TextAlignment | undefined;
  /** The role each colour mark has there, or an empty string for none. */
  readonly roles: Readonly<Record<TextMarkName, TextMarkRole | "">>;
  readonly inLink: boolean;
  /** Why a link can't be made now, or undefined while one can, or the one there changed. */
  readonly linkOff: DisabledReasonText | undefined;
  /** The text's length as it's kept, formatting and all. */
  readonly length: number;
  /** Whether the last change was refused, as it would have made the text longer than it may be. */
  readonly refused: boolean;
};

/** What a {@link TextEditor} starts with. */
export type TextEditorOptions = {
  /** Where its editable box is put. */
  readonly element: HTMLElement;
  /** Its text, as the site keeps it: HTML. */
  readonly text: string;
  /** The longest text it takes, as it's kept. */
  readonly maxLength: number;
  /** The person changed the text: called on every change, at once, with the text as it's kept. */
  readonly onChange: (text: string) => void;
  /** Asks for a link, starting from the one at the caret. */
  readonly pickLink: PickLink;
};

/**
 * An editor of rich text outside the canvas (#2853), for a field that draws its own toolbar: the
 * canvas's schema, marks, keys and paste rules, without Puck round them.
 */
export type TextEditor = {
  /** The roles each colour mark can have, in the menus' order. */
  readonly offeredRoles: Readonly<Record<TextMarkName, readonly TextMarkRole[]>>;
  readonly getState: () => TextEditorState;
  /** Calls `changed` on every change of the text or the selection, until the returned stop. */
  readonly subscribe: (changed: () => void) => () => void;
  /**
   * The text as the site has it now. One it was given or sent last is left alone, however the
   * editor itself would write it; another (an Undo, Find and Replace) takes its place, and isn't
   * a change of the person's.
   */
  readonly setText: (text: string) => void;
  /** The editable box's attributes, its name among them, and whether it can be edited now. */
  readonly setBox: (attributes: Readonly<Record<string, string>>, editable: boolean) => void;
  readonly toggle: (format: TextFormat) => void;
  readonly align: (alignment: TextAlignment) => void;
  readonly setRole: (name: TextMarkName, role: TextMarkRole | "") => void;
  /** Asks for a link for the selected text, or for another in place of the one at the caret. */
  readonly link: () => void;
  readonly removeLink: () => void;
  readonly destroy: () => void;
};

/**
 * Refuses a change that would make the text longer than `max` as `lengthOf` has it, whole: a long
 * paste is never cut short in silence. One already longer can still be made shorter than the site
 * has it (`keptLength`), which can be less than the editor writes for the same text.
 */
function lengthLimit(
  max: number,
  lengthOf: (doc: Node) => number,
  keptLength: () => number,
  onRefused: () => void,
) {
  return Extension.create({
    name: "webforgeLengthLimit",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: new PluginKey("webforgeLengthLimit"),
          filterTransaction: (transaction) => {
            // Text put in by `setText` is the site's, not a change to refuse.
            if (!transaction.docChanged || transaction.getMeta("preventUpdate") === true) {
              return true;
            }
            const length = lengthOf(transaction.doc);
            if (length <= max || length < keptLength()) return true;
            onRefused();
            return false;
          },
        }),
      ];
    },
  });
}

/** Makes a {@link TextEditor}. */
export function createTextEditor({
  element,
  text,
  maxLength,
  onChange,
  pickLink,
}: TextEditorOptions): TextEditor {
  /** The text it was given or sent last: what the site has, as far as it knows. */
  let known = text;
  let refused = false;
  const listeners = new Set<() => void>();
  let shown: { readonly of: Editor["state"]; readonly state: TextEditorState } | undefined;

  // Writing the text out is most of a key's cost, and the limit, the change and the toolbar all
  // need it: once for each document.
  let written: { readonly doc: Node; readonly html: string } | undefined;
  const lengthOf = (doc: Node) => htmlOf(doc).length;

  const editor = new Editor({
    element,
    content: text,
    extensions: [
      PuckRichText.configure(RICH_TEXT_OPTIONS),
      ...RICH_TEXT_EXTENSIONS,
      createTextKeys({ pickLink: () => pickLink }),
      lengthLimit(
        maxLength,
        lengthOf,
        () => known.length,
        () => {
          refused = true;
          // After the change it's asked about: a listener reads the editor.
          queueMicrotask(tell);
        },
      ),
    ],
    // The field styles its own box.
    injectCSS: false,
    onUpdate: () => {
      const html = htmlOf(editor.state.doc);
      if (html === known) return;
      known = html;
      onChange(html);
    },
    onTransaction: ({ transaction }) => {
      if (transaction.docChanged) refused = false;
      tell();
    },
  });

  function htmlOf(doc: Node): string {
    if (written?.doc !== doc) {
      const { schema } = doc.type;
      written = { doc, html: getHTMLFromFragment(doc.content, schema) };
    }
    return written.html;
  }

  function tell() {
    shown = undefined;
    for (const changed of [...listeners]) changed();
  }
  const getState = (): TextEditorState => {
    const { state } = editor;
    if (shown?.of !== state) {
      const link = inLink(state);
      shown = {
        of: state,
        state: {
          formats: FORMATS.filter((format) => isActive(state, format)),
          alignment: ALIGNMENTS.find((textAlign) => editor.isActive({ textAlign })),
          roles: {
            themeHighlight: markRole(state, "themeHighlight"),
            themeColor: markRole(state, "themeColor"),
          },
          inLink: link,
          linkOff: link ? undefined : noTextSelected(state),
          length: lengthOf(state.doc),
          refused,
        },
      };
    }
    return shown.state;
  };

  return {
    offeredRoles: {
      themeHighlight: markRoles("themeHighlight"),
      themeColor: markRoles("themeColor"),
    },
    getState,
    subscribe: (changed) => {
      listeners.add(changed);
      return () => {
        listeners.delete(changed);
      };
    },
    setText: (next) => {
      if (next === known) return;
      known = next;
      const { from, to } = editor.state.selection;
      // The site's text, which isn't a change of the person's.
      editor.commands.setContent(next, { emitUpdate: false });
      // The caret where it was, or at the end of a shorter text.
      editor.commands.setTextSelection({ from, to });
    },
    setBox: (attributes, editable) => {
      editor.setOptions({
        editable,
        editorProps: {
          attributes: { ...attributes },
          handleDOMEvents: {
            // Tab leaves the field, in a list too, where the editor would indent it (UI rules §3):
            // the editor doesn't see the key, and the browser moves the focus.
            // This runs before `ReadCaret`, so a key acted on here reads the caret itself (#3079):
            // once the focus has gone, on to a format button, the editor reads it no more.
            keydown: (view, event) => {
              if (event.key !== "Tab") return false;
              readCaret(view);
              return true;
            },
          },
        },
      });
    },
    toggle: (format) => {
      const chain = editor.chain().focus();
      switch (format) {
        case "bold":
          chain.toggleBold().run();
          return;
        case "italic":
          chain.toggleItalic().run();
          return;
        case "underline":
          chain.toggleUnderline().run();
          return;
        case "bulletList":
          chain.toggleBulletList().run();
          return;
        case "orderedList":
          chain.toggleOrderedList().run();
      }
    },
    align: (alignment) => {
      editor.chain().focus().setTextAlign(alignment).run();
    },
    setRole: (name, role) => setMarkRole(editor, name, role),
    link: () => void pickLinkInto(editor, pickLink),
    removeLink: () => removeLink(editor),
    destroy: () => {
      listeners.clear();
      editor.destroy();
    },
  };
}
