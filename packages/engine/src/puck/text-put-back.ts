import type { Mark, Node, NodeType, Schema } from "@tiptap/pm/model";
import { type EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";

// How a rewrite's plain text goes back into rich text (#3111): each of its paragraphs in the place
// of the one it was written from, so line breaks, lists, numbering, quotations and alignment stay.

/**
 * A selected paragraph's words: a paragraph of its own, or a bullet's or a step's. One with blank
 * lines in it (two line breaks in a row) is several, one for the words between each, as an answer
 * can't tell those lines from the ones between paragraphs.
 */
type Words = {
  readonly from: number;
  readonly to: number;
  readonly text: string;
  /**
   * The lists it's in, which quotations, and its alignment, for telling one kind of paragraph from
   * another. Two quotations are two kinds, as each may be somebody else's words.
   */
  readonly kind: string;
};

/** The words selected in rich text, for a rewrite to read and replace. */
export type SelectedWords = {
  /** The words, a blank line between paragraphs and a new line for a line break. */
  readonly text: string;
  readonly paragraphs: readonly Words[];
  /** The formatting all of them have, which stays on the words that replace them. */
  readonly marks: readonly Mark[];
};

const isBreak = (type: NodeType) => type.name === "hardBreak";
const hasWords = (node: Node) => node.isText && node.text?.trim() !== "";
/** A list or a quotation (#3143): what a paragraph can be in that ordinary text isn't. */
const isShape = ({ name }: NodeType) => name.endsWith("List") || name === "blockquote";

/** The alignment of `node`, if it has one other than the left. */
const alignmentOf = ({ attrs: { textAlign } }: Node): string | undefined =>
  typeof textAlign === "string" && textAlign !== "left" ? textAlign : undefined;

/**
 * The words selected in `state`, however they were: all the text, or by hand. A paragraph with only
 * spaces in the selection isn't one of them, and the spaces round a paragraph's words stay where
 * they are, as they part them from the words beside them.
 */
export function selectedWords({ doc, selection }: EditorState): SelectedWords {
  const { from, to } = TextSelection.between(
    doc.resolve(selection.from),
    doc.resolve(selection.to),
  );
  const paragraphs: Words[] = [];
  doc.nodesBetween(from, to, (node, at) => {
    if (!node.isTextblock) return;
    const start = Math.max(from, at + 1);
    // A character for each place in it, as a line break takes one too.
    const all = doc.textBetween(start, Math.min(to, at + 1 + node.content.size), "", (leaf) =>
      isBreak(leaf.type) ? "\n" : " ",
    );
    if (all.trim() === "") return;
    const around = doc.resolve(start);
    const shapes = Array.from({ length: around.depth }, (_, depth) => {
      const { type } = around.node(depth);
      if (!isShape(type)) return [];
      return type.name === "blockquote" ? `${type.name}@${around.before(depth)}` : type.name;
    }).flat();
    const kind = [...shapes, alignmentOf(node)].join(" ");
    // From one character that isn't a space to another, with no blank line between them.
    for (const { 0: text, index } of all.matchAll(/\S(?:(?!\n\s*\n)[\s\S])*(?<=\S)/g)) {
      paragraphs.push({ from: start + index, to: start + index + text.length, text, kind });
    }
  });
  let marks: readonly Mark[] | undefined;
  for (const words of paragraphs) {
    doc.nodesBetween(words.from, words.to, (node) => {
      // A space between two bold words needn't be bold for all of them to be.
      if (!hasWords(node)) return;
      marks = marks?.filter((mark) => mark.isInSet(node.marks)) ?? node.marks;
    });
  }
  return { text: paragraphs.map(({ text }) => text).join("\n\n"), paragraphs, marks: marks ?? [] };
}

/**
 * The paragraphs of a rewrite's `answer`: a blank line parts them. One that has only new lines, for
 * several paragraphs that had no line breaks, means them as paragraphs too: small models answer so.
 */
function answeredParagraphs(answer: string, { paragraphs }: SelectedWords): readonly string[] {
  const written = (parts: readonly string[]) =>
    parts.map((part) => part.trim()).filter((part) => part !== "");
  const text = answer.replace(/\r\n?/g, "\n");
  const parted = written(text.split(/\n\s*\n/));
  const linesAreParagraphs =
    parted.length === 1 &&
    paragraphs.length > 1 &&
    paragraphs.every((words) => !words.text.includes("\n"));
  return linesAreParagraphs ? written(text.split("\n")) : parted;
}

/** `paragraph` as an editor's content: text and line breaks, never HTML, all with `marks`. */
function contentOf(paragraph: string, schema: Schema, marks: readonly Mark[]): Node[] {
  return paragraph.split("\n").flatMap((line, nth) => {
    const text = line.trim();
    const lineBreak = nth === 0 ? undefined : schema.nodes.hardBreak?.create(null, null, marks);
    return [
      ...(lineBreak === undefined ? [] : [lineBreak]),
      ...(text === "" ? [] : [schema.text(text, marks)]),
    ];
  });
}

/**
 * The formatting there is from `from` to `to`: each mark on words, each kind of list, a
 * quotation and each alignment. A line break's marks aren't seen, so they aren't counted.
 */
function formattingOf(doc: Node, from: number, to: number): ReadonlySet<string> {
  const found = new Set<string>();
  doc.nodesBetween(from, to, (node) => {
    if (hasWords(node)) for (const mark of node.marks) found.add(JSON.stringify(mark.toJSON()));
    if (isShape(node.type)) found.add(node.type.name);
    const alignment = alignmentOf(node);
    if (alignment !== undefined) found.add(alignment);
  });
  return found;
}

/** Whether the bullet or step that `place` is in has more under its paragraph, as sub-bullets. */
function hasMoreUnder(doc: Node, place: number): boolean {
  const around = doc.resolve(place);
  return (
    around.node(-1).type.name === "listItem" && around.indexAfter(-1) < around.node(-1).childCount
  );
}

/** What {@link putBack} would do. */
export type PutBack = {
  readonly tr: Transaction;
  /** Whether formatting the selected words had is lost by it, or may be on other words. */
  readonly loses: boolean;
};

/**
 * Puts `answer` in place of `words`, selected in `state`: its first paragraph where their first one
 * was, and so on, each keeping its bullet, number and alignment. What it has fewer of goes, as
 * pressing Delete on it would, and each it has more of follows the last, as another like it.
 * Undefined for an answer with no words.
 */
export function putBack(
  state: EditorState,
  words: SelectedWords,
  answer: string,
): PutBack | undefined {
  const answered = answeredParagraphs(answer, words);
  const { paragraphs, marks } = words;
  const kept = paragraphs.slice(0, answered.length);
  const [first] = paragraphs;
  const [last, end] = [kept.at(-1), paragraphs.at(-1)];
  if (first === undefined || last === undefined || end === undefined) return undefined;
  const { schema, tr } = state;
  // From the end back, so the places before it stay as they were.
  if (last !== end) tr.delete(last.to, end.to);
  for (const more of answered.slice(kept.length).reverse()) {
    // A bullet or a step is a paragraph in an item: another of it splits both.
    const depth = tr.doc.resolve(last.to).node(-1).type.name === "listItem" ? 2 : 1;
    tr.split(last.to, depth);
    tr.insert(last.to + depth * 2, contentOf(more, schema, marks));
  }
  for (const [nth, { from, to }] of [...kept.entries()].reverse()) {
    tr.replaceWith(from, to, contentOf(answered[nth] ?? "", schema, marks));
  }
  const [start, after] = [tr.mapping.map(first.from, -1), tr.mapping.map(end.to)];
  // The line breaks between the words stay, but not formatting the words no longer have: a link
  // with no words would be left there.
  const left = new Set<Mark>();
  tr.doc.nodesBetween(start, after, (node) => {
    if (node.isInline) for (const mark of node.marks) if (!mark.isInSet(marks)) left.add(mark);
  });
  for (const mark of left) tr.removeMark(start, after, mark);
  tr.setSelection(TextSelection.near(tr.doc.resolve(after), -1));

  const now = formattingOf(tr.doc, start, after);
  const gone = [...formattingOf(state.doc, first.from, end.to)].some((each) => !now.has(each));
  // With another number of paragraphs, the words of one kind can be in the place of another.
  const moved =
    answered.length !== paragraphs.length && new Set(paragraphs.map(({ kind }) => kind)).size > 1;
  // What's under the last bullet goes with its end: to one added after it, or to the one kept
  // before it. That may be right, as only the person can tell.
  const passedOn =
    (answered.length > paragraphs.length ||
      !state.doc.resolve(last.to).sameParent(state.doc.resolve(end.to))) &&
    hasMoreUnder(state.doc, end.to);
  return { tr, loses: gone || moved || passedOn };
}
