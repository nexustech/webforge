import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { csvRecords, parseCsv } from "./csv.js";
import {
  frontMatter,
  inlineMarkdown,
  looksLikeMarkdown,
  markdownHeading,
  markdownToRichText,
} from "./markdown.js";

describe("markdownToRichText (6.10b, BS9-4)", () => {
  it("makes paragraphs, bold, italic, code and links", () => {
    expect(
      markdownToRichText(
        "We open **at nine** on *Saturday*,\nwith `coffee`.\n\nSee [our menu](https://rosas.example/menu) or [us](javascript:alert).",
      ),
    ).toBe(
      '<p>We open <strong>at nine</strong> on <em>Saturday</em>, with <code>coffee</code>.</p><p>See <a href="https://rosas.example/menu">our menu</a> or us.</p>',
    );
  });

  it("makes headings bold paragraphs, and lists and quotes", () => {
    expect(
      markdownToRichText(
        "## Opening times\n- Mon\n- Tue\n  and Wed\n\n1. One\n2) Two\n\n> Best bread\n> in town",
      ),
    ).toBe(
      "<p><strong>Opening times</strong></p><ul><li><p>Mon</p></li><li><p>Tue and Wed</p></li></ul><ol><li><p>One</p></li><li><p>Two</p></li></ol><blockquote><p>Best bread in town</p></blockquote>",
    );
  });

  it("escapes everything that isn't Markdown, and keeps formatting out of code", () => {
    expect(markdownToRichText('<script>alert("x")</script> & `**not bold**`')).toBe(
      "<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; <code>**not bold**</code></p>",
    );
    expect(markdownToRichText("snake_case_name and 2*3*4")).toBe(
      "<p>snake_case_name and 2*3*4</p>",
    );
    expect(markdownToRichText("\n \n---\n")).toBe("");
  });

  it("says which pasted text reads as Markdown", () => {
    expect(looksLikeMarkdown("# Title")).toBe(true);
    expect(looksLikeMarkdown("- one\n- two")).toBe(true);
    expect(looksLikeMarkdown("A **bold** claim")).toBe(true);
    expect(looksLikeMarkdown("See [this](https://x.example)")).toBe(true);
    expect(looksLikeMarkdown("Just a sentence, 2 * 3.")).toBe(false);
  });
});

/** The tags in rich text `html`, each closed in the order opened, of the kinds rich text has. */
function wellFormed(html: string): boolean {
  const open: string[] = [];
  for (const [, closing, name] of html.matchAll(/<(\/?)([a-z]+)[^>]*>/g)) {
    if (!["p", "strong", "em", "code", "a", "ul", "ol", "li", "blockquote"].includes(name ?? "")) {
      return false;
    }
    if (closing === "") open.push(name ?? "");
    else if (open.pop() !== name) return false;
  }
  // Every other `<` and `>` is escaped.
  return open.length === 0 && !/[<>]/.test(html.replace(/<\/?[a-z]+[^>]*>/g, ""));
}

describe("Markdown that never closes (#974)", () => {
  // Each took seconds to minutes before (quadratic, or worse), on the window's main thread: a
  // megabyte of bold left open, a quarter of an hour, and 200 KB of it, half a minute. Converting
  // a megabyte takes a few milliseconds now, as a paragraph is formatted to 10,000 characters;
  // formatting 200 KB of it in full, and asking whether it reads as Markdown, a few dozen. So a
  // regression runs past the test's 5 s timeout, which fails it; nothing here reads a clock, which
  // a busy machine stretches (#1052).
  const MB = 1_000_000;
  const KB_200 = 200_000;

  it("converts a megabyte of bold left open in linear time", () => {
    expect(markdownToRichText("**a ".repeat(MB / 4))).toMatch(/^<p>\*\*a /);
    const text = "**a ".repeat(KB_200 / 4);
    expect(inlineMarkdown(text)).toHaveLength(text.length);
    looksLikeMarkdown(text);
    expect(inlineMarkdown("**b** **c _d")).toBe("<strong>b</strong> **c _d");
  });

  it("keeps 200 KB of marks as text in linear time, in one run or many (#2416)", () => {
    for (const mark of ["*", "_"]) {
      // 200 KB: a megabyte took up to 7.6 s here, too near CI's 5 s; quadratic, 200 KB wouldn't end.
      const run = mark.repeat(KB_200);
      expect(inlineMarkdown(run)).toBe(run);
      // Runs split by letters: each pair's check is a subtraction, not a scan.
      const runs = `${mark.repeat(6)}a`.repeat(KB_200 / 7);
      expect(inlineMarkdown(runs)).not.toMatch(/<(strong|em)><\/\1>/);
    }
  });

  it("reads links left open, headings and italics in linear time", () => {
    for (const text of [
      "[".repeat(KB_200),
      "[a](b".repeat(KB_200 / 5),
      '[a](b "'.repeat(KB_200 / 7),
      "*a ".repeat(KB_200 / 3),
      "_a ".repeat(KB_200 / 3),
      // Italics left open around bold with its own mark in it (#2407): the closing mark is looked
      // for once for each element, not once for each mark that opens.
      "_a **b_** ".repeat(KB_200 / 10),
      `# a${" ".repeat(KB_200)}b`,
    ]) {
      markdownToRichText(text);
      inlineMarkdown(text);
      looksLikeMarkdown(text);
    }
    expect(markdownHeading(`# a${" ".repeat(MB)}b ##  `)?.text).toBe(`a${" ".repeat(MB)}b`);
    expect(markdownHeading("## Opening times ##")).toEqual({ level: 2, text: "Opening times" });
    expect(markdownHeading("####### Seven")).toBeUndefined();
    expect(markdownHeading("#hashtag")).toBeUndefined();
  });

  it("nests quotes 16 deep at most, a line quoted deeper in the deepest", () => {
    const html = markdownToRichText(`${">".repeat(10_000)} x`);

    expect(html).toBe(`${"<blockquote>".repeat(16)}<p>x</p>${"</blockquote>".repeat(16)}`);
    expect(markdownToRichText("> a\n> > b")).toBe(
      "<blockquote><p>a</p><blockquote><p>b</p></blockquote></blockquote>",
    );
  });

  it("formats the first 10,000 characters of a paragraph, keeping the rest as text", () => {
    const html = markdownToRichText(`**on** ${"a".repeat(10_000)} **off** <b>`);

    expect(html.startsWith("<p><strong>on</strong> a")).toBe(true);
    expect(html.endsWith("a **off** &lt;b&gt;</p>")).toBe(true);
  });

  it("nests each pass's emphasis in the elements the passes before made, never across one (#2407)", () => {
    // The property's counterexample, and others like it: `__` made a `<strong>`, and `_` or `*`
    // then paired a mark in it with one after it.
    // Its `__` around a lone `_` is a run of marks with nothing between them, so text (#2416).
    expect(markdownToRichText("_____*_")).toBe("<p>_____*_</p>");
    for (const text of [
      "_____*_",
      "**__*_",
      "__a_b__c_",
      "**a *b** c*",
      "_a **b_ c**",
      "**_**_",
      "******",
    ]) {
      expect(wellFormed(markdownToRichText(text)), text).toBe(true);
    }
    // Emphasis around a whole element, or in one, still nests.
    expect(inlineMarkdown("_a **b** c_")).toBe("<em>a <strong>b</strong> c</em>");
    expect(inlineMarkdown("**a _b_ c**")).toBe("<strong>a <em>b</em> c</strong>");
    expect(inlineMarkdown("_a **b_ c** d_")).toBe("<em>a <strong>b_ c</strong> d</em>");
    // Bold italic: three marks, or two and one ending together, nest both. The bold pass leaves a
    // mark right inside its element, and the italic pass opens around it or closes in it.
    expect(inlineMarkdown("***a***")).toBe("<strong><em>a</em></strong>");
    expect(inlineMarkdown("___a___")).toBe("<strong><em>a</em></strong>");
    expect(inlineMarkdown("***a**b*")).toBe("<em><strong>a</strong>b</em>");
    expect(inlineMarkdown("**a *b***")).toBe("<strong>a <em>b</em></strong>");
    expect(markdownToRichText("***Sale*** today")).toBe(
      "<p><strong><em>Sale</em></strong> today</p>",
    );
    // A tag written in the text is text: it holds no element for the marks to be in.
    expect(looksLikeMarkdown("<strong>**</strong>**")).toBe(true);
  });

  it("keeps a run of marks with nothing between them as text, as CommonMark does (#2416)", () => {
    // Fill-in blanks: a run of one mark is one delimiter run, not emphasis around nothing.
    for (const text of ["Name: ______", "Password: ******", "A ****** B", "A ** ** B", "A _ _ B"]) {
      expect(markdownToRichText(text), text).toBe(`<p>${text}</p>`);
      expect(inlineMarkdown(text), text).toBe(text);
    }
    // Spaces are nothing to wrap either. (`** **` on a line of its own is a thematic break.)
    expect(inlineMarkdown("** **")).toBe("** **");
    expect(inlineMarkdown("_ _")).toBe("_ _");
    // A close right after an element needs something between the mark and the element's end.
    expect(markdownToRichText("__a.*__*")).toBe("<p><strong>a.*</strong>*</p>");
    // The other mark is text in it, and an element an earlier pass made is something.
    expect(inlineMarkdown("**_**")).toBe("<strong>_</strong>");
    expect(inlineMarkdown("*__a__*")).toBe("<em><strong>a</strong></em>");
    expect(inlineMarkdown("_**a**_")).toBe("<em><strong>a</strong></em>");
    expect(inlineMarkdown("***a***")).toBe("<strong><em>a</em></strong>");
    // A whole earlier element is something, even when its text is this pass's mark (#2492); an
    // element the mark opens inside isn't, so `**__**__` gets no italics around a lone `_`.
    for (const [text, html] of [
      ["_**_**_", "<em><strong>_</strong></em>"],
      ["*__*__*", "<em><strong>*</strong></em>"],
      ["**__**__", "<strong>__</strong>__"],
    ] as const) {
      expect(inlineMarkdown(text), text).toBe(html);
      expect(markdownToRichText(text), text).toBe(`<p>${html}</p>`);
    }
    // A form line: several blanks, and real emphasis beside them, which stays (PR 2489's review).
    for (const text of [
      "Sign: ____ date: ____",
      "Name: ______ Phone: ______",
      "Password: ****** PIN: ****",
      "Q1: ______. Q2: ______.",
    ]) {
      expect(markdownToRichText(text), text).toBe(`<p>${text}</p>`);
      expect(inlineMarkdown(text), text).toBe(text);
    }
    expect(inlineMarkdown("Password: ****** **required**")).toBe(
      "Password: ****** <strong>required</strong>",
    );
    expect(inlineMarkdown("Name: ______ __Required__")).toBe(
      "Name: ______ <strong>Required</strong>",
    );
    expect(inlineMarkdown("A ****** B **c**")).toBe("A ****** B <strong>c</strong>");
    // A heading with no text is no bold paragraph around nothing; it still ends the one before.
    expect(markdownToRichText("# ")).toBe("");
    expect(markdownToRichText("Text\n## \nMore")).toBe("<p>Text</p><p>More</p>");
  });

  it("never makes an element around nothing from short runs of marks (#2416)", () => {
    // The text that finds one: runs of marks, a letter and a space, so runs with nothing between
    // them, as `******`, come up all the time. The broad property above rarely makes one.
    const marks = fc.string({
      unit: fc.constantFrom("*", "**", "***", "_", "__", "___", "a", " "),
      maxLength: 8,
    });
    fc.assert(
      fc.property(marks, (text) => {
        for (const html of [markdownToRichText(text), inlineMarkdown(text)]) {
          expect(wellFormed(html)).toBe(true);
          expect(html).not.toMatch(/<(strong|em)><\/\1>/);
        }
      }),
      { numRuns: 2_000 },
    );
  });

  it("makes well-formed rich text of any text, within the test's timeout", () => {
    const markdown = fc.string({
      unit: fc.constantFrom(...'**__`[]()>#-+1. \n"<&ahttps:/'.split(""), "\u2028", "\t"),
      maxLength: 20_000,
    });
    fc.assert(
      fc.property(markdown, (text) => {
        const html = markdownToRichText(text);
        expect(wellFormed(html)).toBe(true);
        // Never an element around nothing (#2416).
        expect(html).not.toMatch(/<(strong|em)><\/\1>/);
      }),
      { numRuns: 60 },
    );
  });
});

describe("frontMatter (6.10b)", () => {
  it("reads its keys, quoted values and lists, and gives the text after it", () => {
    const { data, body } = frontMatter(
      '---\nTitle: "Spring opening"\ndate: 2026-03-01\ntags: [News, "Events"]\ncategories:\n  - Bread\n  - Cakes\n---\n# Hello\n',
    );

    expect(data).toEqual({
      title: "Spring opening",
      date: "2026-03-01",
      tags: "News, Events",
      categories: "Bread, Cakes",
    });
    expect(body).toBe("# Hello\n");
    expect(frontMatter("No front matter")).toEqual({ data: {}, body: "No front matter" });
  });
});

describe("parseCsv and csvRecords (6.10b)", () => {
  it("reads quoted fields with commas, quotes and line breaks, and skips empty lines", () => {
    expect(parseCsv('a,b\r\n"one, two","say ""hi""\nthere"\n\n3,\n')).toEqual([
      ["a", "b"],
      ["one, two", 'say "hi"\nthere'],
      ["3", ""],
    ]);
  });

  it("reads semicolons where a spreadsheet saved them, and records by column name", () => {
    expect(csvRecords("Title;Date;__proto__\nSpring;2026-03-01;x\nSummer")).toEqual([
      { title: "Spring", date: "2026-03-01" },
      { title: "Summer", date: "" },
    ]);
    expect(csvRecords("")).toEqual([]);
  });
});
