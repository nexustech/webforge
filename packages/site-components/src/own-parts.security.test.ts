import { shortLimit } from "@webforge/test-run/limits";
import { describe, expect, it } from "vitest";
import { classesIn, cleanOwnHtml, reachesOut, reachesPast } from "./own-html.js";
import { OWN_FRAMES_MAX, OWN_SLIDES_MAX, withPartsReady } from "./own-parts.js";

const cleaned = (html: string) => cleanOwnHtml(html);
/** `html` as a component drew it, cleaned, and then as its parts ask for it to be. */
const read = (html: string) => withPartsReady(cleaned(html));
const problemOf = (html: string) => {
  const made = read(html);
  return "problem" in made ? made.problem : undefined;
};
const ready = (html: string) => {
  const made = read(html);
  return "html" in made ? made.html : made.problem;
};

const mark = (asked: string, inside = "", tag = "div", more = "") =>
  `<${tag} data-wf-behaviour="${asked}"${more}>${inside}</${tag}>`;
const SLIDE = mark("slide", "One");
const TAB = mark("tab", mark("tab-label", "Prices", "p"));
const NEXT = mark("next", "Go", "button");
const PREVIOUS = mark("previous", "Back", "button");

describe("a script of Webforge's that a component asks for (S22, #2164)", () => {
  it.each([
    '<img data-wf-behaviour="lightbox">',
    '<p title=" data-wf-behaviour=" class="p-4">Hi</p>',
    "<p>&lt;img data-wf-behaviour=&quot;consent&quot;&gt;</p>",
    "<p>Hi</p>",
  ])("isn't refused in %s", (html) => {
    expect(problemOf(html)).toBeUndefined();
  });

  it.each([
    '<div data-wf-behaviour="consent"></div>',
    '<div data-wf-behaviour="lightbox"></div>',
    '<img data-wf-behaviour="lightbox consent">',
    '<img data-wf-behaviour="Lightbox">',
    '<img data-wf-behaviour="constructor">',
    '<img data-wf-behaviour="">',
    "<img data-wf-behaviour>",
    '<p>Hi</p><ul><li><button data-wf-behaviour="menu">Go</button></li></ul>',
    '<svg><path data-wf-behaviour="lightbox"></path></svg>',
  ])("is refused, by a name or on a tag that isn't offered, in %s", (html) => {
    expect(problemOf(html)).toBe("unknown-behaviour");
  });

  it.each([
    'data-wf-carousel=""',
    'data-wf-tabs=""',
    'data-wf-lightbox="" data-wf-lightbox-single=""',
    'data-wf-enlarge=""',
    'data-wf-consent=""',
    'data-measurement-id="G-1"',
    'data-embed-src="https://x.example"',
  ])("can't be reached by the attributes it reads: %s", (attributes) => {
    expect(cleaned(`<div ${attributes}>Hi</div>`)).toBe("<div>Hi</div>");
    expect(cleaned(`<dialog ${attributes}>Hi</dialog>`)).toBe("Hi");
  });

  it("opens no picture larger in a link or a button, however deep", () => {
    const picture = '<img data-wf-behaviour="lightbox" />';
    const deep = `<div><p>${picture}</p></div>`;
    expect(ready(`<a>${deep}</a>${picture}`)).toBe(`<a><div><p><img /></p></div></a>${picture}`);
    const slide = (inside: string) => mark("carousel", mark("slide", inside));
    expect(ready(slide('<a><button class="btn">Go</button></a>'))).toBe(
      slide('<a><span class="btn">Go</span></a>'),
    );
    expect(ready(`<button>${deep}</button>${picture}`)).toBe(
      `<button type="button"><div><p><img /></p></div></button>${picture}`,
    );
  });
});

describe("a carousel and tabs a component marks (S22, #2164)", () => {
  it.each([
    mark("carousel", SLIDE),
    mark("carousel dots-under fade autoplay-10", SLIDE + SLIDE),
    mark("carousel", mark("carousel-controls", `<p>${NEXT}</p>${PREVIOUS}`) + SLIDE),
    mark("carousel", mark("carousel-controls") + SLIDE),
    mark("tabs", TAB + mark("tab", `${mark("tab-label", "A", "p")}<p>B</p>`)),
    mark("tabs", mark("tab", mark("tab-label", "A", "p") + mark("carousel", SLIDE))),
    mark("tabs", mark("tab", mark("tab-label", "A", "p") + mark("tabs", TAB))),
    `<section>${mark("carousel", SLIDE)}${mark("tabs", TAB)}</section>`,
  ])("is taken as its helpers write it: %s", (html) => {
    expect(problemOf(html)).toBeUndefined();
  });

  it.each([
    ["an option that isn't offered", mark("carousel autoplay-1", SLIDE)],
    ["an option twice", mark("carousel fade fade", SLIDE)],
    ["an option of another part", mark("tabs fade", TAB)],
    ["a part on another tag", mark("carousel", SLIDE, "section")],
    ["an arrow that's a link", mark("carousel", mark("carousel-controls", mark("next", "", "a")))],
  ])("isn't one with %s", (_, html) => {
    expect(problemOf(html)).toBe("unknown-behaviour");
  });

  it.each([
    ["a slide in no carousel", SLIDE],
    ["a slide deeper in one", mark("carousel", `<div>${SLIDE}</div>`)],
    ["a slide in tabs", mark("tabs", SLIDE)],
    ["words straight in it", mark("carousel", `${SLIDE}Hello`)],
    ["words before its first slide", mark("carousel", `Hello${SLIDE}`)],
    ["another tag straight in it", mark("carousel", `${SLIDE}<p>Hello</p>`)],
    ["another tag alone in it", mark("tabs", "<p>Hello</p>")],
    ["a picture straight in it", mark("carousel", '<img data-wf-behaviour="lightbox">')],
    ["its arrows after its slides", mark("carousel", SLIDE + mark("carousel-controls", NEXT))],
    [
      "arrows in two places",
      mark("carousel", mark("carousel-controls", NEXT) + mark("carousel-controls", PREVIOUS)),
    ],
    ["an arrow out of its place", NEXT],
    ["an arrow in a slide", mark("carousel", mark("slide", NEXT))],
    ["an arrow in a link", mark("carousel", mark("carousel-controls", `<a>${NEXT}</a>`) + SLIDE)],
    ["two of one arrow", mark("carousel", mark("carousel-controls", NEXT + NEXT) + SLIDE)],
    ["a carousel in a carousel", mark("carousel", mark("slide", mark("carousel", SLIDE)))],
    ["tabs in a carousel", mark("carousel", mark("slide", mark("tabs", TAB)))],
    ["a carousel in a link", `<a><div>${mark("carousel", SLIDE)}</div></a>`],
    ["tabs in a button", `<button>${mark("tabs", TAB)}</button>`],
    ["a tab in no tabs", TAB],
    ["a tab with no label", mark("tabs", mark("tab", "<p>Hello</p>"))],
    ["a tab whose label isn't first", mark("tabs", mark("tab", `A${mark("tab-label", "", "p")}`))],
    ["a label in no tab", mark("tab-label", "Prices", "p")],
  ])("isn't one with %s", (_, html) => {
    expect(problemOf(html)).toBe("misplaced-part");
  });

  it("is left out with nothing in it, and only it", () => {
    const controls = mark("carousel-controls", NEXT);
    expect(ready(`<p>A</p>${mark("carousel", controls)}<p>B</p>${mark("tabs")}<p>C</p>`)).toBe(
      "<p>A</p><p>B</p><p>C</p>",
    );
    const nested = mark("tabs", mark("tab", mark("tab-label", "A", "p") + mark("carousel")));
    expect(ready(nested)).toBe(mark("tabs", mark("tab", mark("tab-label", "A", "p"))));
  });

  it("has as many slides or tabs as its script can go through, and no more", () => {
    expect(problemOf(mark("carousel", SLIDE.repeat(OWN_SLIDES_MAX)))).toBeUndefined();
    expect(problemOf(mark("carousel", SLIDE.repeat(OWN_SLIDES_MAX + 1)))).toBe("values");
    expect(problemOf(mark("tabs", TAB.repeat(OWN_SLIDES_MAX + 1)))).toBe("values");
  });

  it("is one of as many carousels and tabs as can be drawn at once, and no more", () => {
    const pair = mark("carousel", SLIDE) + mark("tabs", TAB);
    expect(problemOf(pair.repeat(OWN_FRAMES_MAX / 2))).toBeUndefined();
    expect(problemOf(pair.repeat(OWN_FRAMES_MAX / 2) + mark("tabs", TAB))).toBe("values");
  });

  it("is the same cleaned again", () => {
    const once = ready(
      `<div class="*:p-4 p-2">${mark("carousel", mark("carousel-controls", NEXT) + SLIDE)}</div>`,
    );
    expect(ready(once)).toBe(once);
  });

  it("is read in time however deep it is", () => {
    const deep = 9_000;
    const html = `${"<b>".repeat(deep)}${mark("tabs", TAB)}${"</b>".repeat(deep)}`;
    const start = performance.now();
    expect(withPartsReady(html)).toEqual({ html });
    expect(performance.now() - start).toBeLessThan(
      shortLimit(2_000, "a speed check: it takes a fraction of a second"),
    );
  });
});

describe("a class that could reach the controls Webforge draws (S22, #2164)", () => {
  const REACHES = [
    "*:hidden",
    "**:hidden",
    "md:*:hidden",
    "*:data-x:hidden",
    "[&_button]:hidden",
    "[&_[data-wf-carousel-play]]:hidden",
    "[&>*]:hidden",
    "[&_>_*]:hidden",
    "[&~*]:hidden",
    "[&+div]:hidden",
    "[&:hover_button]:hidden",
    "[&,&_button]:hidden",
    "[_&_button]:hidden",
    "hover:[&_button]:hidden",
    "[&_button]:hover:hidden",
    "[&_button]:hidden!",
    "-space-y-96",
    "space-x-4",
    "md:divide-y",
    "toast",
    "hover:swap",
  ];
  const STAYS = [
    "p-4",
    "[&:hover]:p-4",
    "[&:has(>_button)]:p-4",
    "[&[title='a_b']]:p-4",
    "[&_]:p-4",
    "group-hover:p-4",
    "before:p-4",
    "[mask-type:luminance]",
    "card",
    "hero",
    "grid",
  ];

  /** Those that style what comes after the tag that has them, or could. */
  const PAST = [
    "[&~*]:hidden",
    "[&+div]:hidden",
    "[&_~_*]:hidden",
    "[&_a,&+*]:hidden",
    "md:[&~*]:p-1",
  ];

  it("is told by how it's written", () => {
    expect([...REACHES, ...PAST].filter((name) => !reachesOut(name))).toEqual([]);
    expect(STAYS.filter(reachesOut)).toEqual([]);
    expect([...REACHES, ...PAST].filter(reachesPast)).toEqual([
      "[&~*]:hidden",
      "[&+div]:hidden",
      ...PAST,
    ]);
    expect(["[&_p+p]:mt-4", "[&>*~*]:mt-4", ...STAYS].filter(reachesPast)).toEqual([]);
  });

  const classed = (name: string, tag = "div", inside = "") =>
    `<${tag} class="${name.replaceAll("&", "&amp;").replaceAll(">", "&gt;")} p-1">${inside}</${tag}>`;
  const own = (asked: string, name: string, inside: string, tag = "div") =>
    mark(
      asked,
      inside,
      tag,
      ` class="${name.replaceAll("&", "&amp;").replaceAll(">", "&gt;")} p-1"`,
    );
  const FRAMES = [mark("carousel", SLIDE), mark("tabs", TAB)];

  it.each(REACHES)("is taken off what's round them, or theirs: %s", (name) => {
    for (const frame of FRAMES) {
      for (const html of [
        classed(name, "div", frame),
        classed(name, "div", `<div><div>${frame}</div></div>`),
        own("carousel", name, SLIDE),
        own("tabs", name, TAB),
        mark("carousel", mark("carousel-controls", classed(name, "div", NEXT)) + SLIDE),
        mark("carousel", mark("carousel-controls", own("next", name, "", "button")) + SLIDE),
      ]) {
        expect(ready(html).match(/class="[^"]*"/)?.[0], html).toBe('class="p-1"');
      }
    }
  });

  /** Each with `name` before `frame`, where only a class that styles what's after it reaches. */
  const before = (name: string, frame: string) => [
    `${classed(name)}${frame}`,
    `<div>${classed(name)}<p>A</p><div>${frame}</div></div>`,
    // Before a tab that has a carousel in it.
    mark(
      "tabs",
      own("tab", name, mark("tab-label", "A", "p")) +
        mark("tab", mark("tab-label", "B", "p") + frame),
    ),
  ];

  it.each(PAST)("is taken off what's before them when it styles what's after it: %s", (name) => {
    for (const html of FRAMES.flatMap((frame) => before(name, frame))) {
      expect(ready(html).match(/class="[^"]*"/)?.[0], html).toBe('class="p-1"');
    }
  });

  it("stays before them when it styles only what's in its own tag, as rich text's do", () => {
    for (const name of ["[&_a]:underline", "[&_p+p]:mt-4", "*:p-4", "space-y-2", "rating"]) {
      for (const html of FRAMES.flatMap((frame) => before(name, frame))) {
        expect(ready(html), html).toBe(cleaned(html));
      }
    }
  });

  it("is taken off an arrow, or what's round it, when it could make it small or hide it", () => {
    const scaled = ["scale-50", "hover:scale-x-90", "-scale-[.5]", "zoom-50", "[scale:.5]"];
    const cut = [
      "sr-only",
      "mask",
      "mask-circle",
      "[clip-path:inset(50%)]",
      "transform-[scale(0)]",
      "[all:unset]",
    ];
    const seenThrough = ["opacity-0!", "!opacity-0", "[opacity:0]", "group-hover:opacity-5!"];
    const inControls = (html: string) =>
      ready(mark("carousel", mark("carousel-controls", html) + SLIDE));
    for (const name of [...scaled, ...cut, ...seenThrough]) {
      for (const html of [classed(name, "div", NEXT), own("next", name, "", "button")]) {
        expect(inControls(html).match(/class="[^"]*"/)?.[0], name).toBe('class="p-1"');
      }
      // Not off what's in the arrow or beside it: words for a screen reader alone would show.
      const beside = classed(name, "span", "Go");
      expect(inControls(beside + mark("next", beside, "button")).split(beside)).toHaveLength(3);
    }
    for (const name of ["scale-110", "-scale-x-100", "scale-none", "opacity-0", "rotate-180"]) {
      const html = classed(name, "div", own("next", name, "", "button"));
      expect(inControls(html).split(name), name).toHaveLength(3);
    }
  });

  it("is found, whatever a title says", () => {
    const html = `<div title=" class=" class="*:hidden p-1">${FRAMES[0]}</div>`;
    expect(ready(html)).toContain('<div title=" class=" class="p-1">');
    expect([...classesIn(cleaned(html))]).toEqual(["*:hidden", "p-1"]);
  });

  it("stays where it can't get out to them", () => {
    const name = "*:p-4";
    for (const html of [
      classed(name),
      `<div>${classed(name)}</div>${FRAMES[0]}`,
      `${FRAMES[0]}${classed(name)}`,
      mark("carousel", mark("slide", classed(name)) + SLIDE),
      mark("carousel", own("slide", name, "A") + SLIDE),
      mark("tabs", mark("tab", mark("tab-label", "A", "p") + classed(name))),
    ]) {
      expect(ready(html), html).toContain(name);
    }
  });
});
