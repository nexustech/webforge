import { scaledTestTimeout } from "@webforge/test-run";
import { shortLimit } from "@webforge/test-run/limits";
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

// Its own limit, which a regression runs past: nothing here reads a clock, which a busy machine
// stretches (#1052).
const LINEAR_MS = scaledTestTimeout(
  shortLimit(5_000, "a speed check: 200 KB of bold left open took half a minute"),
);

describe("Markdown that never closes (#974)", { timeout: LINEAR_MS }, () => {
  // Each took seconds to minutes before (quadratic, or worse), on the window's main thread: a
  // megabyte of bold left open, a quarter of an hour, and 200 KB of it, half a minute. Converting
  // a megabyte takes a few milliseconds now, as a paragraph is formatted to 10,000 characters;
  // formatting 200 KB of it in full, and asking whether it reads as Markdown, a few dozen.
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
      // 200 KB: a megabyte took up to 7.6 s here, too near the limit; quadratic, 200 KB wouldn't end.
      const run = mark.repeat(KB_200);
      expect(inlineMarkdown(run)).toBe(run);
      // Runs split by letters.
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
      // Italics around bold with its own mark in it (#2407).
      "_a **b_** ".repeat(KB_200 / 10),
      // Runs that close and find none to pair with, after ever more that are open (#2508): a
      // search goes back only as far as the last of its kind.
      `${"_a ".repeat(KB_200 / 6)}${"b* ".repeat(KB_200 / 6)}`,
      `${"**a".repeat(KB_200 / 6)}${"*** b".repeat(KB_200 / 10)}`,
      "*a_".repeat(KB_200 / 3),
      "(*(**(_".repeat(KB_200 / 7),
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

  it("keeps 200 KB of footnote marks as text in linear time (#2825)", () => {
    for (const text of ["a**,".repeat(KB_200 / 4), "a**(_b ".repeat(KB_200 / 8)]) {
      expect(inlineMarkdown(text)).toBe(text);
    }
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

  it("nests emphasis in emphasis, never across it (#2407)", () => {
    // The property's counterexample, and others like it.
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
    // Bold italic: three marks, or two and one ending together, nest both.
    expect(inlineMarkdown("***a***")).toBe("<strong><em>a</em></strong>");
    expect(inlineMarkdown("___a___")).toBe("<strong><em>a</em></strong>");
    expect(inlineMarkdown("***a**b*")).toBe("<em><strong>a</strong>b</em>");
    expect(inlineMarkdown("**a *b***")).toBe("<strong>a <em>b</em></strong>");
    expect(markdownToRichText("***Sale*** today")).toBe(
      "<p><strong><em>Sale</em></strong> today</p>",
    );
    // A tag written in the text is text.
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
    expect(markdownToRichText("__a.*__*")).toBe("<p><strong>a.*</strong>*</p>");
    // The other mark is text in it, and an element is something.
    expect(inlineMarkdown("**_**")).toBe("<strong>_</strong>");
    expect(inlineMarkdown("*__a__*")).toBe("<em><strong>a</strong></em>");
    expect(inlineMarkdown("_**a**_")).toBe("<em><strong>a</strong></em>");
    expect(inlineMarkdown("***a***")).toBe("<strong><em>a</em></strong>");
    // Marks that close inside bold leave no italics around a lone `_` after it (#2492).
    expect(inlineMarkdown("**__**__")).toBe("<strong>__</strong>__");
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

  it("makes well-formed rich text of any text, within the limit", () => {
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

describe("bold and italic, paired as CommonMark pairs them (#2508)", () => {
  /** Each text as a line's inline Markdown, and as a paragraph of its own. */
  const expectEach = (rows: readonly (readonly [text: string, html: string])[]) => {
    for (const [text, html] of rows) {
      expect(inlineMarkdown(text), text).toBe(html);
      expect(markdownToRichText(text), text).toBe(`<p>${html}</p>`);
    }
  };

  it("closes a single mark at the start of a run of two", () => {
    expectEach([
      ["_a__", "<em>a</em>_"],
      ["*a**", "<em>a</em>*"],
      ["__a_", "_<em>a</em>"],
      ["_a_a__", "<em>a_a</em>_"],
      ["_**_**__", "<em>**</em>**__"],
    ]);
  });

  it("pairs each run with the nearest that can open, leaving what's open between them as text", () => {
    // Every row is what cmark, CommonMark's reference, makes of it. Those of PR 2512's review
    // first; then where a mark would once have paired inside bold made before it.
    expectEach([
      ["_**_**__*", "<em>**</em>**__*"],
      ["_**_**__**", "<em>**</em><strong>__</strong>"],
      ["_**_**__*a", "<em>**</em>**__*a"],
      ["_**__**__*", "_<strong>__</strong>__*"],
      ["__**_**_*", "__<strong>_</strong>_*"],
      ["__**_**_**", "__<strong>_</strong>_**"],
      ["__**_**_*a", "__<strong>_</strong>_*a"],
      ["__**_**__a", "__<strong>_</strong>__a"],
      ["__**__**__", "<strong>**</strong>**__"],
      ["**__****_**_", "<strong>__****_</strong>_"],
      ["_____*_", "____<em>*</em>"],
      ["_a **b_ c** d_", "<em>a **b</em> c** d_"],
      ["_**_**_", "<em>**</em>**_"],
      ["*__*__*", "<em>__</em>__*"],
    ]);
  });

  it("writes italics inside bold where the same marks make both, as the text editor does", () => {
    expectEach([
      ["word***bold***", "word<strong><em>bold</em></strong>"],
      ["a***b***c", "a<strong><em>b</em></strong>c"],
    ]);
  });

  it("keeps one `*` beside a letter or digit, and bold beside punctuation, unlike CommonMark", () => {
    expectEach([
      ["2*3*4", "2*3*4"],
      ["a*b*", "a*b*"],
      ["**Hours:**Mon", "<strong>Hours:</strong>Mon"],
      ["**Sale!**now", "<strong>Sale!</strong>now"],
      ["now**(sale)**", "now<strong>(sale)</strong>"],
      // Only for `*`: `__` in a word is a name's, as CommonMark has it.
      ["__Hours:__Mon", "__Hours:__Mon"],
    ]);
  });

  it("closes uneven runs beside punctuation, as CommonMark does", () => {
    expectEach([
      ["*Offer ends soon**.", "<em>Offer ends soon</em>*."],
      ["*Note**: x", "<em>Note</em>*: x"],
      ["(**a*)", "(*<em>a</em>)"],
      ["**Hours:****Mon**", "**Hours:**<strong>Mon</strong>"],
      // What only the looser rule for `**` lets a run do makes no italics of its own.
      ["Price**, terms* apply", "Price**, terms* apply"],
    ]);
  });

  it("keeps a price list's footnote stars as text: the looser rule for `**` makes bold alone", () => {
    expectEach([
      ["Adults £10***, children £5*", "Adults £10***, children £5*"],
      ["Price***, see terms*.", "Price***, see terms*."],
      ["Wow***! So good*", "Wow***! So good*"],
      ["***Hours:***Mon", "<strong><em>Hours:</em></strong>Mon"],
      ["**Mon:***closed*", "<strong>Mon:</strong><em>closed</em>"],
      ["*Yum!***New** menu", "*Yum!*<strong>New</strong> menu"],
    ]);
  });

  it("keeps a footnote mark used twice as text, before what ends or separates (#2825)", () => {
    const asWritten = [
      "Adults £10**, children £5**",
      "Haircut £20**, colour £40**.",
      "Free Wi-Fi**. Parking**.",
      "Adults £10***, children £5***",
      "Adults £10**; children £5**",
      "Adults £10**: children £5**",
      "Adults £10**! Children £5**!",
      "Adults £10**? Children £5**?",
      "Adults (£10**), children (£5**)",
      "Adults £10**/children £5**",
      "Adults £10**-£15**",
      "Adults £10**–£15**",
      "Adults £10**+£2**",
      "“Adults £10**”, “children £5**”",
      "大人**，小孩**",
      // Bold with no space before it, lost with them: as CommonMark has it.
      "Call**+44 20**",
    ];
    expectEach(asWritten.map((text) => [text, text]));
    expectEach([
      [
        "Adults £10**, children £5**, **Sundays free**",
        "Adults £10**, children £5**, <strong>Sundays free</strong>",
      ],
    ]);
    expect(asWritten.filter(looksLikeMarkdown)).toEqual([]);
  });

  it("keeps bold straight after a letter that starts with what starts something (#2825)", () => {
    const rows = [
      ["Open**(weekdays)**", "Open<strong>(weekdays)</strong>"],
      ["看**《红楼梦》**吧", "看<strong>《红楼梦》</strong>吧"],
      ["这是**“重点”**内容", "这是<strong>“重点”</strong>内容"],
      ['Our**"best"**bread', "Our<strong>&quot;best&quot;</strong>bread"],
      ["Our**'best'**bread", "Our<strong>'best'</strong>bread"],
      ["now**£5**each", "now<strong>£5</strong>each"],
      ["店**＂重点＂**吧", "店<strong>＂重点＂</strong>吧"],
      ["店**＇重点＇**吧", "店<strong>＇重点＇</strong>吧"],
      ["now**🎉Sale**", "now<strong>🎉Sale</strong>"],
      ["now**‼️Sale**", "now<strong>‼️Sale</strong>"],
      ["hoy**¡Oferta!**", "hoy<strong>¡Oferta!</strong>"],
      ["hoy**¿Listo?**", "hoy<strong>¿Listo?</strong>"],
      ["关注**@rosas**吧", "关注<strong>@rosas</strong>吧"],
      ["话题**#面包**吧", "话题<strong>#面包</strong>吧"],
      ["关注**＠rosas**吧", "关注<strong>＠rosas</strong>吧"],
      ["タグ**＃パン**です", "タグ<strong>＃パン</strong>です"],
      ["Use**`code`**", "Use<strong><code>code</code></strong>"],
      ["See**[us](https://e.x)**", 'See<strong><a href="https://e.x">us</a></strong>'],
    ] as const;
    expectEach(rows);
    expect(rows.filter(([text]) => !looksLikeMarkdown(text))).toEqual([]);
  });

  it("keeps a footnote mark used twice before the same character as text (#2825)", () => {
    const asWritten = [
      "Adults £10**(weekdays), children £5**(weekends)",
      "Adults 10**€, children 5**€",
      "„Adults £10**“, „children £5**“",
      "'Adults £10**', 'children £5**'",
      // Bold between two of the same bracket with no spaces, lost with them.
      "Open**(weekdays) only**(ask)",
    ];
    expectEach(asWritten.map((text) => [text, text]));
    expect(asWritten.filter(looksLikeMarkdown)).toEqual([]);
    const quoted = '"Adults £10**", "children £5**"';
    expect(inlineMarkdown(quoted)).toBe(quoted.replaceAll('"', "&quot;"));
    expect(looksLikeMarkdown(quoted)).toBe(false);
    // A known limit: with a bracket after the first alone, it reads as `now**£5**each` does.
    expectEach([
      [
        "Adults £10**(weekdays), children £5**",
        "Adults £10<strong>(weekdays), children £5</strong>",
      ],
    ]);
  });

  it("leaves what is around a footnote's marks as it was (#2825)", () => {
    expectEach([
      // Neither of the two pairs with a mark after them.
      ["Call**+44 20**now,**free**today", "Call**+44 20**now,<strong>free</strong>today"],
      ["电话**+86 10**咨询，**免费**", "电话**+86 10**咨询，<strong>免费</strong>"],
      [
        "新品**【限定】蛋糕**【上架】，送**礼品**一份",
        "新品**【限定】蛋糕**【上架】，送<strong>礼品</strong>一份",
      ],
      // Italics around one of them still close.
      ["£10**, _children £5**, weekends_", "£10**, <em>children £5**, weekends</em>"],
      // Bold before a different bracket is bold, and spreads no further.
      ["推荐**《红楼梦》作者**（曹雪芹）", "推荐<strong>《红楼梦》作者</strong>（曹雪芹）"],
      [
        "now**£5**(was £7), only**today**",
        "now<strong>£5</strong>(was £7), only<strong>today</strong>",
      ],
    ]);
  });

  it("keeps each phrase meant as bold, and only those, in a paragraph of several (#2825)", () => {
    // What someone means is known here, as each paragraph is built from its bold phrases.
    const phrases = [
      ...["£5", "100元", "free", "免费", "@rosas", "🎉Sale", "‼️Sale", "Sale!", "+44 20"],
      ...["(sale)", "“重点”", "《红楼梦》作者", "【限定】蛋糕"],
    ];
    const after = [" now", "吧，送", "(was £7)", ", only"];
    /** `text`'s phrases between `[` and `]`: bold, and as `**` writes it. */
    const wrong = (text: string) => {
      const written = text.replace(/[[\]]/g, "**");
      const html = text.replaceAll("[", "<strong>").replaceAll("]", "</strong>");
      return inlineMarkdown(written) === html ? [] : [written];
    };
    /** `phrase` after `before`: bold, but as written where no `**` may open (`Call**+44 20**`). */
    const bold = (before: string, phrase: string) =>
      phrase.startsWith("+") && /[\p{L}\p{N}]$/u.test(before)
        ? `${before}**${phrase}**`
        : `${before}[${phrase}]`;
    const footnotes = ["**, ", "**; ", "**. ", "**，", "**/", "**(a), "].map(
      (mark) => `Adults £10${mark}children £5${mark}`,
    );
    const failed = ["Now", "店", "Now "].flatMap((lead) =>
      phrases.flatMap((first) =>
        after.flatMap((between) => [
          ...phrases.flatMap((second) =>
            after.flatMap((end) => wrong(bold(bold(lead, first) + between, second) + end)),
          ),
          ...footnotes.flatMap((footnote) => [
            ...wrong(`${bold(footnote + lead, first)}${between}`),
            ...wrong(`${bold(lead, first)}${between} ${footnote}`),
          ]),
        ]),
      ),
    );
    expect(failed).toEqual([]);
  });

  it("writes bold in bold and italics in italics once, however many marks there are", () => {
    const stars = "*".repeat(4_999);
    expectEach([
      ["****NOTICE****", "<strong>NOTICE</strong>"],
      ["**a *b**", "*<em>a b</em>"],
      [`${stars}a${stars}`, "<strong><em>a</em></strong>"],
      [
        `${"*a ".repeat(1_666)}${"b* ".repeat(1_666).trim()}`,
        `<em>${"a ".repeat(1_666)}${"b ".repeat(1_666).trim()}</em>`,
      ],
      [
        `${"**a *b ".repeat(700)}${"c* d** ".repeat(700).trim()}`,
        `<strong>a <em>b ${"a b ".repeat(699)}${"c d ".repeat(699)}c</em> d</strong>`,
      ],
    ]);
  });

  it("reads letters and symbols of every alphabet beside a mark", () => {
    expectEach([
      ["été__nom__x", "été__nom__x"],
      ["Café_menu_été", "Café_menu_été"],
      ["这是*重点*内容", "这是<em>重点</em>内容"],
      ["这是_重点_内容", "这是_重点_内容"],
      // Written as two code units each: a letter, then an emoji.
      ["𠀀_a_", "𠀀_a_"],
      ["_a_𠀀", "_a_𠀀"],
      ["😀_a_", "😀<em>a</em>"],
      ["_a_😀", "<em>a</em>😀"],
    ]);
  });

  it("formats beside code and links, and in a link's label", () => {
    expectEach([
      ["_a_`c`", "<em>a</em><code>c</code>"],
      ["`c`_a_", "<code>c</code><em>a</em>"],
      ["_a_[l](https://e.x)", '<em>a</em><a href="https://e.x">l</a>'],
      ["[_l_ **m**](https://e.x)", '<a href="https://e.x"><em>l</em> <strong>m</strong></a>'],
    ]);
  });

  it("pairs no marks across a line break", () => {
    for (const lineBreak of ["\n", "\r", "\u2028", "\u2029"]) {
      const text = `**a _b${lineBreak}c_ d** *e*`;
      expect(inlineMarkdown(text)).toBe(`**a _b${lineBreak}c_ d** <em>e</em>`);
    }
  });

  it("asks for bold or a link before pasted text reads as Markdown, a link however far along", () => {
    expect(looksLikeMarkdown("__bold__")).toBe(false);
    expect(looksLikeMarkdown("*a* ** b")).toBe(false);
    expect(looksLikeMarkdown("Now ***on***")).toBe(true);
    expect(looksLikeMarkdown(`${"a ".repeat(6_000)}[b](https://e.x)`)).toBe(true);
    // Bold as far along isn't looked for: a paragraph isn't formatted there.
    expect(looksLikeMarkdown(`${"a ".repeat(6_000)}**b**`)).toBe(false);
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
