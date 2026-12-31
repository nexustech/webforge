// @vitest-environment happy-dom
import type { Editor } from "@tiptap/core";
import { AllSelection, TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import type { TextEditor } from "./text-editor.js";
import { panelEditor, placeIn } from "./text-editor.test-helper.js";
import { putBack, selectedWords } from "./text-put-back.js";

// How a rewrite goes back into rich text (#3111), in the editor the app uses, with all its text
// selected both ways: Ctrl+A selects the document, and a mouse the words in it.

let made: TextEditor | undefined;
afterEach(() => {
  made?.destroy();
  made = undefined;
  document.body.replaceChildren();
});

function editorOf(text: string): Editor {
  made?.destroy();
  const { editor, tiptap } = panelEditor(text);
  made = editor;
  return tiptap;
}

/** Where `words` start in `editor`'s text. */
const placeOf = ({ state }: Editor, words: string) => placeIn(state.doc, words);

/** Which of its list's items holds the sub-bullet at `place`, from the first. */
function holdersPlace(doc: Editor["state"]["doc"], place: number): number {
  return doc.resolve(place).index(1);
}

/** What's sent of the words selected in `editor`, and the text and the warning with `answer`. */
function rewritten(editor: Editor, answer?: string) {
  const words = selectedWords(editor.state);
  const put = putBack(editor.state, words, answer ?? words.text);
  if (put === undefined) throw new Error("nothing put back");
  put.tr.doc.check();
  editor.view.dispatch(put.tr);
  return { sent: words.text, html: editor.getHTML(), loses: put.loses };
}

/** {@link rewritten} with all of `html` selected, the same by Ctrl+A and by hand. */
function all(html: string, answer?: string) {
  const [byKeys, byHand] = (["keys", "hand"] as const).map((how) => {
    const editor = editorOf(html);
    const { doc, tr } = editor.state;
    const ends = [doc.resolve(0), doc.resolve(doc.content.size)] as const;
    editor.view.dispatch(
      tr.setSelection(how === "keys" ? new AllSelection(doc) : TextSelection.between(...ends)),
    );
    return rewritten(editor, answer);
  });
  expect(byHand).toEqual(byKeys);
  return byKeys;
}

/** {@link rewritten} with the text from the start of `first` to the end of `last` selected. */
function part(html: string, first: string, last: string, answer: string) {
  const editor = editorOf(html);
  const from = placeOf(editor, first);
  editor.commands.setTextSelection({ from, to: placeOf(editor, last) + last.length });
  return rewritten(editor, answer);
}

const ADDRESS = "<p>12 Mill Lane<br>Leeds</p>";
const SELLS = "<p>We sell:</p><ul><li><p>Bread</p></li><li><p>Cakes</p></li></ul>";
const STEPS = "<ol><li><p>Mix</p></li><li><p>Bake</p></li></ol>";
const CENTRED =
  '<p style="text-align: center;">Open daily</p><p style="text-align: center;">Nine to five</p>';
const kept = (html: string, sent: string) => ({ sent, html, loses: false });

describe("a rewrite put back where it was (#3111)", () => {
  it("keeps a line break, and takes one more or one fewer", () => {
    expect(all(ADDRESS)).toEqual(kept(ADDRESS, "12 Mill Lane\nLeeds"));
    expect(all(ADDRESS, "12 Mill Lane, Leeds")?.html).toBe("<p>12 Mill Lane, Leeds</p>");
    expect(all("<p>12 Mill Lane, Leeds</p>", "12 Mill Lane\r\nLeeds")?.html).toBe(ADDRESS);
  });

  it("keeps each paragraph, bullet and step in its place", () => {
    expect(all(SELLS)).toEqual(kept(SELLS, "We sell:\n\nBread\n\nCakes"));
    expect(all(STEPS)).toEqual(kept(STEPS, "Mix\n\nBake"));
    expect(all(CENTRED)).toEqual(kept(CENTRED, "Open daily\n\nNine to five"));
  });

  it("adds what the answer has more of after the last, of its kind", () => {
    expect(all(STEPS, "Mix\n\nWait\n\nBake\n\nEat")).toMatchObject({
      html: "<ol><li><p>Mix</p></li><li><p>Wait</p></li><li><p>Bake</p></li><li><p>Eat</p></li></ol>",
      loses: false,
    });
    expect(all(CENTRED, "a\n\nb\n\nc")?.html).toBe(
      ["a", "b", "c"].map((text) => `<p style="text-align: center;">${text}</p>`).join(""),
    );
  });

  it("deletes what the answer has fewer of, and warns once a list or an alignment has gone", () => {
    expect(all(STEPS, "Mix and bake")).toMatchObject({
      html: "<ol><li><p>Mix and bake</p></li></ol>",
      loses: false,
    });
    expect(all(SELLS, "We sell bread and cakes.")).toMatchObject({
      html: "<p>We sell bread and cakes.</p>",
      loses: true,
    });
  });

  it("warns when the words of one kind may be in the place of another", () => {
    // The first line left out: a bullet's words are the paragraph's now, though a list is there.
    expect(all(SELLS, "Bread\n\nCakes")).toMatchObject({
      html: "<p>Bread</p><ul><li><p>Cakes</p></li></ul>",
      loses: true,
    });
  });

  it("keeps a quotation, and warns once one has gone or its words may be others (#3143)", () => {
    const quoted = "<p>Hi</p><blockquote><p>Best bread</p></blockquote>";
    expect(all(quoted, "Hello\n\nGreat bread")).toMatchObject({
      html: "<p>Hello</p><blockquote><p>Great bread</p></blockquote>",
      loses: false,
    });
    expect(all(quoted, "Hello")).toMatchObject({ html: "<p>Hello</p>", loses: true });
    // One with nothing written in it yet, between the words, goes too.
    const blank = "<p>Hi</p><blockquote><p></p></blockquote><p>Bye</p>";
    expect(all(blank, "Hello")).toMatchObject({ html: "<p>Hello</p>", loses: true });
    // Every kind is still there, but “Bye” is quoted now.
    expect(all(quoted, "Hello\n\nGreat bread\n\nBye")).toMatchObject({ loses: true });
    // Two people's words made one's, or a third paragraph given to one of them.
    const two =
      "<blockquote><p>Best bread</p></blockquote><blockquote><p>Lovely staff</p></blockquote>";
    expect(all(two, "Great bread\n\nKind staff")).toMatchObject({ loses: false });
    expect(all(two, "Great bread and staff")).toMatchObject({ loses: true });
    expect(all(two, "Great bread\n\nKind staff\n\nBye")).toMatchObject({ loses: true });
    // One person's, said in fewer paragraphs.
    const one = "<blockquote><p>Best bread</p><p>Lovely staff</p></blockquote>";
    expect(all(one, "Great bread and staff")).toMatchObject({ loses: false });
  });

  it("takes single new lines as paragraphs, unless the text had line breaks", () => {
    expect(all(SELLS, "We bake:\nRye\nBuns")?.html).toBe(
      "<p>We bake:</p><ul><li><p>Rye</p></li><li><p>Buns</p></li></ul>",
    );
    expect(all(`${ADDRESS}<p>Open daily</p>`, "a\nb\nc")?.html).toBe("<p>a<br>b<br>c</p>");
  });

  it("keeps formatting all the words have, and never spreads what some have", () => {
    expect(all("<p><strong>Open</strong> <strong>daily</strong></p>", "Every day")).toMatchObject({
      html: "<p><strong>Every day</strong></p>",
      loses: false,
    });
    const link = '<a href="https://a.example">Our menu</a>';
    expect(all(`<p>${link}</p>`, "What we bake")).toMatchObject({
      html: '<p><a href="https://a.example">What we bake</a></p>',
      loses: false,
    });
    expect(all("<p><strong>Open</strong> daily</p>", "Every day")).toMatchObject({
      html: "<p>Every day</p>",
      loses: true,
    });
  });

  it("puts HTML, Markdown and bullets a model typed in as they're written", () => {
    const answer = '- <a href="javascript:x()">Bread</a> **now**';
    const editor = editorOf(STEPS);
    editor.commands.selectAll();
    rewritten(editor, answer);
    expect(editor.getText().trim()).toBe(answer);
    expect(editor.getHTML()).toContain("- &lt;a href=");
  });

  it("changes only the words selected in part of a text, and keeps the spaces round them", () => {
    const list =
      "<ul><li><p>Fresh bread daily</p></li><li><p>Nice cakes</p></li><li><p>Pies</p></li></ul>";
    expect(part(list, "bread", "Nice", "loaves\n\nGood").html).toBe(
      "<ul><li><p>Fresh loaves</p></li><li><p>Good cakes</p></li><li><p>Pies</p></li></ul>",
    );
    expect(part(list, "bread", "Nice", "loaves\n\nTea\n\nGood").html).toBe(
      "<ul><li><p>Fresh loaves</p></li><li><p>Tea</p></li><li><p>Good cakes</p></li><li><p>Pies</p></li></ul>",
    );
    // As a double click on Windows selects: the word and the space after it.
    expect(part("<p>Open every day</p>", "every ", "every ", "each")).toMatchObject({
      sent: "every",
      html: "<p>Open each day</p>",
    });
  });

  it("leaves blank paragraphs, and one only touched by the selection, as they are", () => {
    expect(all("<p>One</p><p></p><p>Two</p>", "1\n\n2")?.html).toBe("<p>1</p><p></p><p>2</p>");
    const editor = editorOf("<p>One</p><p>Two</p>");
    editor.commands.setTextSelection({ from: 1, to: placeOf(editor, "Two") });
    expect(rewritten(editor, "1")).toMatchObject({ sent: "One", html: "<p>1</p><p>Two</p>" });
  });

  it("leaves every word outside the selection, whatever is selected", () => {
    const { state } = editorOf(
      `<p>Aa bb</p><ol><li><p>Cc dd</p><ul><li><p>Ee</p></li></ul></li><li><p>Ff gg</p></li></ol><p>Hh</p>`,
    );
    const { doc } = state;
    const wordsIn = (of: typeof doc, from: number, to: number) =>
      of.textBetween(from, to, " ").replaceAll(" ", "");
    const wrong: string[] = [];
    for (let from = 1; from < doc.content.size; from++) {
      for (let to = from + 1; to < doc.content.size; to++) {
        const selection = TextSelection.between(doc.resolve(from), doc.resolve(to));
        const selected = state.apply(state.tr.setSelection(selection));
        const words = selectedWords(selected);
        for (const answer of ["1", "1\n\n2", "1\n\n2\n\n3\n\n4\n\n5\n\n6"]) {
          const after = putBack(selected, words, answer)?.tr.doc;
          if (after === undefined) continue;
          after.check();
          const expected = [
            wordsIn(doc, 0, selection.from),
            answer.replaceAll("\n", ""),
            wordsIn(doc, selection.to, doc.content.size),
          ].join("");
          if (wordsIn(after, 0, after.content.size) !== expected) {
            wrong.push(`${from} to ${to}, "${answer}": ${after.toString()}`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it("keeps two line breaks in a row, in a paragraph or a bullet, as they are", () => {
    const bullets = "<ul><li><p>Bread<br><br>Fresh</p></li><li><p>Cakes</p></li></ul>";
    expect(all(bullets)).toEqual(kept(bullets, "Bread\n\nFresh\n\nCakes"));
    const mixed = "<p>Hello<br><br>We sell</p><ul><li><p>Bread</p></li></ul>";
    expect(all(mixed)).toEqual(kept(mixed, "Hello\n\nWe sell\n\nBread"));
    const lines = "<p>Open daily<br><br>Call us</p>";
    expect(all(lines)).toEqual(kept(lines, "Open daily\n\nCall us"));
    expect(all(lines, "Open every day\n\nRing us")).toMatchObject({
      html: "<p>Open every day<br><br>Ring us</p>",
      loses: false,
    });
    expect(all(lines, "Open daily: call us")?.html).toBe("<p>Open daily: call us</p>");
  });

  const under = (...items: readonly string[]) =>
    `<ul>${items.map((item) => `<li><p>${item}</p></li>`).join("")}</ul>`;
  const steps = (...items: readonly string[]) => `<ol>${items.join("")}</ol>`;
  const step = (words: string, below = "") => `<li><p>${words}</p>${below}</li>`;

  /** The line breaks the sweeps put between a paragraph's two words. */
  const LINES = ["", "<br>", "<br><br>", "<br> <br><br>"];
  /** The sweeps' text: a paragraph, two steps with `below` under each, and another paragraph. */
  const textOf = (below: string, pair: (one: string, two: string) => string) =>
    `<p>${pair("Aa", "Bb")}</p>${steps(step(pair("Cc", "Dd"), below), step(pair("Ff", "Gg"), below.replace("Ee", "Hh")))}<p>Ii</p>`;

  it("warns when a step added takes the sub-bullets of the one before it", () => {
    const mix = steps(step("Mix", under("flour", "water")), step("Bake"));
    expect(part(mix, "Mix", "Mix", "Mix well\n\nRest it")).toMatchObject({
      html: steps(step("Mix well"), step("Rest it", under("flour", "water")), step("Bake")),
      loses: true,
    });
    expect(part(mix, "Mix", "Mix", "Mix well")).toMatchObject({
      html: steps(step("Mix well", under("flour", "water")), step("Bake")),
      loses: false,
    });
    // A step with nothing under it, added to the same way, has nothing to lose.
    expect(part(mix, "Bake", "Bake", "Bake\n\nEat").loses).toBe(false);
    // Added before the last one, its sub-bullets are still its own.
    expect(
      part(
        steps(step("Tea"), step("Cakes", under("Plain"))),
        "Tea",
        "Cakes",
        "Tea\n\nCoffee\n\nCakes",
      ).html,
    ).toBe(steps(step("Tea"), step("Coffee"), step("Cakes", under("Plain"))));
  });

  it("warns when the sub-bullets of a step left out pass to the one before it", () => {
    const menu = steps(step("Tea"), step("Cakes", under("Plain")));
    expect(part(menu, "Tea", "Cakes", "Tea and cakes")).toMatchObject({
      html: steps(step("Tea and cakes", under("Plain"))),
      loses: true,
    });
  });

  it("takes formatting off the blank lines between words that lose it, and warns (#3111)", () => {
    expect(all("<p><strong>Bread<br><br>Fresh</strong><br><br>Daily</p>")).toEqual({
      sent: "Bread\n\nFresh\n\nDaily",
      html: "<p>Bread<br><br>Fresh<br><br>Daily</p>",
      loses: true,
    });
    expect(
      all(
        '<p><a href="https://a.example">Our menu<br><br>Prices</a> today</p>',
        "Menu\n\nPrices today",
      ),
    ).toMatchObject({ html: "<p>Menu<br><br>Prices today</p>", loses: true });
    // All of the words have it: so do those put in their place, and the lines between.
    const bold = "<p><strong>Bread<br><br>Fresh</strong></p>";
    expect(all(bold)).toEqual(kept(bold, "Bread\n\nFresh"));
    // On the blank line alone, nobody sees it go.
    expect(all("<p>Bread<strong><br><br></strong>Fresh</p>")).toEqual(
      kept("<p>Bread<br><br>Fresh</p>", "Bread\n\nFresh"),
    );
  });

  it.each([
    ["bold", "<strong>", "</strong>"],
    ["a link", '<a href="https://a.example">', "</a>"],
    ["a colour", '<span class="text-primary">', "</span>"],
  ])("never loses %s on words unsaid, nor leaves it with no words", (_mark, open, close) => {
    type Marked = { readonly words: string; readonly marks: readonly string[] };
    /** What's from `from` to `to` in `doc`, words and line breaks apart, each with its marks. */
    const marked = (doc: Editor["state"]["doc"], from: number, to: number) => {
      const found: { words: Marked[]; breaks: Marked[] } = { words: [], breaks: [] };
      doc.nodesBetween(from, to, (node, at) => {
        if (!node.isInline) return;
        const words = (node.text ?? "").slice(Math.max(0, from - at), to - at).trim();
        const marks = node.marks.map((mark) => JSON.stringify(mark.toJSON()));
        if (words !== "") found.words.push({ words, marks });
        else if (!node.isText) found.breaks.push({ words, marks });
      });
      return found;
    };
    const marksOf = (each: readonly Marked[]) => new Set(each.flatMap(({ marks }) => marks));
    const wrong: string[] = [];
    const seen = { silent: 0, warned: 0 };
    for (const lines of LINES) {
      for (const below of ["", under("Ee")]) {
        for (const over of ["one line", "the blank line", "all of it"]) {
          const { state } = editorOf(
            textOf(below, (one, two) => {
              if (over === "one line") return `${open}${one}${close}${lines}${two}`;
              if (over === "all of it") return `${open}${one}${lines}${two}${close}`;
              return `${one}${open}${lines}${close}${two}`;
            }),
          );
          const { doc } = state;
          // The editor reads each as a mark: one it doesn't know would test nothing.
          const all = marked(doc, 0, doc.content.size);
          if (over !== "the blank line") expect(marksOf(all.words).size).toBe(1);
          else if (lines !== "") expect(marksOf(all.breaks).size).toBe(1);
          // Each end of the words and of the line breaks: where formatting starts and ends too.
          const ends: number[] = [];
          for (let at = 1; at < doc.content.size; at++) {
            const place = doc.resolve(at);
            if (place.parent.isTextblock && place.textOffset === 0) ends.push(at);
          }
          for (const from of ends) {
            for (const to of ends.filter((each) => each > from)) {
              const selection = TextSelection.between(doc.resolve(from), doc.resolve(to));
              const selected = state.apply(state.tr.setSelection(selection));
              const words = selectedWords(selected);
              const [first, last] = [words.paragraphs[0], words.paragraphs.at(-1)];
              if (first === undefined || last === undefined) continue;
              for (const answer of [words.text, "new", `${words.text}\n\nnew`]) {
                const put = putBack(selected, words, answer);
                if (put === undefined) continue;
                const { doc: now, mapping } = put.tr;
                const [start, end] = [mapping.map(first.from, -1), mapping.map(last.to)];
                const [before, after] = [marked(doc, first.from, last.to), marked(now, start, end)];
                const [had, has] = [marksOf(before.words), marksOf(after.words)];
                const lost = [...had].some((mark) => !has.has(mark));
                const empty = [...marksOf(after.breaks)].some((mark) => !has.has(mark));
                // What wasn't selected keeps its own.
                const beside =
                  JSON.stringify(marked(doc, 0, first.from).words) !==
                    JSON.stringify(marked(now, 0, start).words) ||
                  JSON.stringify(marked(doc, last.to, doc.content.size).words) !==
                    JSON.stringify(marked(now, end, now.content.size).words);
                seen[put.loses ? "warned" : "silent"]++;
                const same = answer === words.text && now.textContent !== doc.textContent;
                if ((lost && !put.loses) || empty || beside || same) {
                  wrong.push(`${doc.toString()}, ${from} to ${to}, "${answer}": ${now.toString()}`);
                }
                // An answer that keeps every line warns only of what has gone.
                if (answer === words.text && put.loses && !lost) {
                  wrong.push(`${doc.toString()}, ${from} to ${to}: warned of nothing`);
                }
              }
            }
          }
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(seen.silent).toBeGreaterThan(500);
    expect(seen.warned).toBeGreaterThan(500);
  });

  it("changes nothing by an answer that keeps every line, and never moves a sub-bullet unsaid", () => {
    /** Each paragraph's words, with its parent bullet's: what holds it. */
    const holders = (doc: Editor["state"]["doc"]) => {
      const found = new Map<string, string>();
      doc.descendants((node, at) => {
        if (!node.isTextblock) return;
        const around = doc.resolve(at);
        const item = around.depth >= 3 ? around.node(-2) : undefined;
        found.set(
          node.textContent,
          item?.type.name === "listItem" ? (item.firstChild?.textContent ?? "") : "",
        );
      });
      return found;
    };
    const wrong: string[] = [];
    let tried = 0;
    let unsaid = 0;
    for (const lines of LINES) {
      for (const below of ["", under("Ee")]) {
        const { state } = editorOf(textOf(below, (one, two) => `${one}${lines}${two}`));
        const html = `"${lines}", "${below}"`;
        const { doc } = state;
        for (let from = 1; from < doc.content.size; from++) {
          for (let to = from + 1; to < doc.content.size; to++) {
            const selection = TextSelection.between(doc.resolve(from), doc.resolve(to));
            const selected = state.apply(state.tr.setSelection(selection));
            const words = selectedWords(selected);
            const same = putBack(selected, words, words.text);
            if (same === undefined) continue;
            tried++;
            if (!same.tr.doc.eq(doc) || same.loses) {
              wrong.push(
                `${html}, ${from} to ${to}, kept: ${same.tr.doc.toString()}, ${same.loses}`,
              );
            }
            const count = words.paragraphs.length;
            for (const many of new Set([1, count - 1, count + 1, count + 2])) {
              if (many < 1 || many === count) continue;
              const answer = Array.from({ length: many }, (_, nth) => `new${nth}`).join("\n\n");
              const put = putBack(selected, words, answer);
              if (put === undefined || put.loses) continue;
              put.tr.doc.check();
              const [before, after] = [holders(doc), holders(put.tr.doc)];
              for (const child of ["Ee", "Hh"]) {
                const holder = before.get(child);
                const now = after.get(child);
                // Untouched, it is held by the same words, or by those put in their place.
                if (holder === undefined || now === undefined || now === holder) continue;
                unsaid++;
                const place = placeIn(doc, child);
                const put0 = put.tr.mapping.map(place);
                if (
                  !now.includes("new") ||
                  holdersPlace(doc, place) !== holdersPlace(put.tr.doc, put0)
                )
                  wrong.push(`${html}, ${from} to ${to}, "${answer}": ${put.tr.doc.toString()}`);
              }
            }
          }
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(tried).toBeGreaterThan(1000);
    expect(unsaid).toBeGreaterThan(0);
  });

  it("puts nothing in for an answer with no words", () => {
    const editor = editorOf(ADDRESS);
    editor.commands.selectAll();
    expect(putBack(editor.state, selectedWords(editor.state), " \n\n ")).toBeUndefined();
  });
});
