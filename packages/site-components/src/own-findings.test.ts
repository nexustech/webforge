import {
  COMPONENT_PROBLEMS_MAX,
  COMPONENT_SOURCE_MAX,
  OWN_DRAWING_PROBLEMS,
} from "@webforge/model";
import { describe, expect, it } from "vitest";
import { cleanedDrawing, OWN_DRAWING_MAX } from "./own-cleaned.js";
import { problemsFoundIn, stoppedBy, takenOutOf, worthSayingOf } from "./own-findings.js";

/** Each thing found, as `code name`. */
const told = (found: ReturnType<typeof takenOutOf>) =>
  found.map(({ code, name }) => (name === undefined ? code : `${code} ${name}`));

const lost = (html: string) => told(takenOutOf(html));

const said = (html: string) => {
  const shown = cleanedDrawing({ html });
  if ("problem" in shown) throw new Error(shown.problem);
  return told(worthSayingOf(html, shown.html));
};

describe("what a drawing loses (C8, #2166)", () => {
  it.each([
    ["", []],
    // All the contract offers, as React writes it.
    [
      '<section class="p-4 md:p-8 [&amp;_a]:underline" aria-label="A" style="color:red;gap:1px"><h2 id="a">A &lt;b&gt;</h2><img data-wf-field="photo" class="w-full" sizes="50vw" data-wf-behaviour="lightbox"/><a data-wf-field="go" class="btn">Go</a><a href="tel:123">Call</a><svg viewBox="0 0 1 1" stroke-width="2"><path d="M0 0h1"></path></svg><hr/></section>',
      [],
    ],
    // One tag as a tag, and one as only words.
    ['<p>&lt;video&gt;</p><video controls=""></video>', ["taken-out <video>"]],
    [
      '<p tabindex="0">a</p><p tabindex="0" data-x="1">b</p>',
      ["taken-out tabindex", "taken-out data-x"],
    ],
    ['<svg><clipPath id="a"></clipPath></svg>', ["taken-out <clipPath>"]],
    // It may go in a page, but not in a drawing.
    ["<svg><b>a</b></svg><b>b</b>", ["taken-out <b>"]],
    ["<script>a()</script>", ["script"]],
    ['<form><label>A<input name="a"/></label><select><option>b</option></select></form>', ["form"]],
    [
      '<p class="modal p-4 p-[theme(--a)] bg-[url(a.png)] [body_&amp;]:p-1">a</p>',
      [
        "class-page modal",
        "class-function p-[theme(--a)]",
        "class-loads bg-[url(a.png)]",
        "class-page [body_&]:p-1",
      ],
    ],
    ['<a href="https://x.test/a">a</a>', ["address https://x.test/a"]],
    [
      '<a href="/about">a</a><img src="a.png"/>',
      ["address-in-text /about", "address-in-text a.png"],
    ],
    ['<a href="javascript:a()">a</a>', ["taken-out href"]],
    ['<a href="">a</a><img src=" "/>', ["taken-out href", "taken-out src"]],
    // A picture in the code is kept, but no SVG.
    ['<img src="data:image/png;base64,AA=="/><img src="data:image/svg+xml,a"/>', ["taken-out src"]],
    // A style goes whole.
    ['<p style="color:red;background:url(data:a)">a</p>', ["taken-out style"]],
    ['<p style="background:url(&quot;https://x.test/a.png&quot;)">a</p>', ["taken-out style"]],
    // Its own HTML may quote as it likes.
    [
      "<a href='https://x.test/a'>a</a><img src=a.png>",
      ["address https://x.test/a", "address-in-text a.png"],
    ],
    // Kept with something in them, as a text or a date with nothing yet leaves each: no fault.
    [
      '<p title="" id="" lang="" dir="" style="">a</p><time datetime="">b</time><img width=""/>',
      [],
    ],
    ['<a target="" href="#a">a</a><svg><path d="" stroke=""></path></svg>', []],
    // And these never are.
    [
      '<p tabindex="" hidden="" title="">a</p><details open="">b</details>',
      ["taken-out tabindex", "taken-out hidden", "taken-out open"],
    ],
    // As React writes one with no attributes.
    ["<input/><progress/><br/>", ["form", "taken-out <progress>"]],
    // React's own, for a picture with an address.
    ['<link rel="preload" as="image" href="https://x.test/a.png"/><p>a</p>', []],
  ])("%s", (html, expected) => {
    expect(lost(html)).toEqual(expected);
  });

  it("says why it can't be shown, for each reason but those a check never meets", () => {
    const silent = OWN_DRAWING_PROBLEMS.filter((each) => stoppedBy(each, "a") === undefined);
    expect(silent).toEqual(["untrusted", "newer"]);
    expect(stoppedBy("code", "a")).toEqual({ code: "moves" });
    // Longer once it's cleaned, with each `&` written out.
    expect(stoppedBy("values", "&".repeat(OWN_DRAWING_MAX / 2))).toEqual({
      code: "drawing-too-long",
    });
    expect(stoppedBy("values", "a")).toEqual({ code: "too-many-slides" });
  });
});

describe("what's worth saying of a drawing (C8, #2166)", () => {
  const carousel = '<div data-wf-behaviour="carousel"><div data-wf-behaviour="slide">a</div></div>';

  it.each([
    [`<div class="space-y-4 p-4">${carousel}</div>`, ["class-round-parts space-y-4"]],
    ['<div class="space-y-4"><p>a</p></div>', []],
    [
      carousel.replace(
        '<div data-wf-behaviour="slide',
        '<div class="mask" data-wf-behaviour="carousel-controls"><button class="btn active:scale-95 *:p-4" data-wf-behaviour="next">a</button></div>$&',
      ),
      ["class-arrow mask", "class-arrow active:scale-95", "class-round-parts *:p-4"],
    ],
    ["<p>a</p><button>b</button>", ["dead-button"]],
    ['<p>a</p><a class="btn">b</a>', ["dead-button"]],
    // The person has yet to choose where it goes.
    ['<p>a</p><a class="btn" data-wf-field="-">b</a>', []],
    ['<a class="btn" href="tel:1">b</a>', []],
  ])("%s", (html, expected) => {
    expect(said(html)).toEqual(expected);
  });

  it.each([
    ['<div class="bg-base-100 text-lg"><p>a</p></div>', ["bg-base-100"]],
    ['<div class="bg-primary"><div data-wf-field="blurb"></div></div>', ["bg-primary"]],
    ['<div class="bg-slate-900 p-4">a</div>', ["bg-slate-900"]],
    ['<div class="bg-base-content text-[1.5rem]">a</div>', ["bg-base-content"]],
    ['<div class="bg-base-100 text-base-content"><p>a</p></div>', []],
    ['<div class="bg-base-100"><p class="text-base-content">a</p></div>', []],
    ['<div class="text-base-content"><div class="bg-base-200">a</div></div>', []],
    ['<div class="bg-base-200" style="color:red">a</div>', []],
    // Nothing to read on it, or only what has a colour of its own.
    ['<div class="bg-primary h-2"></div><p>a</p>', []],
    ['<div class="bg-base-200"><a class="btn" href="tel:1">b</a></div>', []],
    // An icon's name, which only a screen reader has, and a text by it.
    ['<div class="bg-primary"><svg><title>a</title><desc>b</desc></svg></div>', []],
    ['<div class="bg-primary"><svg><title>a</title></svg>b</div>', ["bg-primary"]],
    // A tint, and one that only shows under a pointer.
    ['<div class="bg-primary/10 hover:bg-primary">a</div>', []],
    // What comes after it isn't on it.
    ['<div><div class="bg-primary"></div>a</div>', []],
  ])("a background with no text colour: %s", (html, expected) => {
    expect(said(html)).toEqual(expected.map((name) => `background ${name}`));
  });
});

describe("where a thing found is in the source (C8, #2166)", () => {
  const SOURCE = `const p = "p-4";
<div className="p-40 p-4" tabIndex={0}>
  <progress value={1} /><Picture
    alt="a" /> {values.titel}
  <path strokeWidth="1" /><label />`;

  it.each([
    [{ code: "class-page", name: "p-4" }, 1, 2],
    [{ code: "class-page", name: "p-40" }, 2],
    [{ code: "taken-out", name: "tabindex" }, 2],
    [{ code: "taken-out", name: "<progress>" }, 3],
    [{ code: "taken-out", name: "stroke-width" }, 5],
    [{ code: "taken-out", name: "--" }, undefined],
    [{ code: "option-needed", name: "value", field: "Picture" }, 3],
    [{ code: "no-such-option", name: "alt", field: "Picture" }, 4],
    [{ code: "no-such-field", name: "titel" }, 4],
    [{ code: "form" }, 5],
    // Put together as it runs, or nothing that has a name.
    [{ code: "class-page", name: "p-4x" }, undefined],
    [{ code: "dead-button" }, undefined],
  ] as const)("%o", (found, line, ...alsoOn: number[]) => {
    expect(problemsFoundIn(SOURCE)(found)).toEqual([
      { ...found, ...(line && { line }), ...(alsoOn.length > 0 && { alsoOn, guessed: true }) },
    ]);
  });

  it("gives every line that has it, each once (#3140)", () => {
    const on = (source: string, found: Parameters<ReturnType<typeof problemsFoundIn>>[0]) =>
      problemsFoundIn(source)(found)[0];
    const tab = { code: "taken-out", name: "tabindex" } as const;
    const source =
      "<p tabIndex={0} /><p tabIndex={1} />\n<p />\n<p tabIndex={2} />\n<p tabIndex />";
    expect(on(source, tab)).toEqual({ ...tab, line: 1, alsoOn: [3, 4], guessed: true });
    // Every use of the helper, most of them right.
    const needed = { code: "option-needed", name: "value", field: "Link" } as const;
    expect(on("<Link />\n<Link value={a} />", needed)).toEqual({ ...needed, line: 1 });
  });

  it("reads the longest source, with each of the most it tells of on every line", () => {
    const names = Array.from({ length: COMPONENT_PROBLEMS_MAX }, (_, n) => `a${n}`);
    const line = `${names.join(" ")}\n`;
    const source = line.repeat(Math.floor(COMPONENT_SOURCE_MAX / line.length));
    const problem = problemsFoundIn(source);
    for (const code of ["class-written", "class-page", "class-sign", "background"] as const) {
      for (const name of names) {
        expect(problem({ code, name })[0]).toMatchObject({ line: 1, alsoOn: { length: 1_000 } });
      }
    }
  });

  it("looks for none too long to be told whole, which could take the browser's reader too far", () => {
    const found = { code: "taken-out", name: `${"a-".repeat(4_000)}a` } as const;
    expect(problemsFoundIn("a".repeat(90_000))(found)[0]).not.toHaveProperty("line");
  });

  it("looks for as many of a code as are told, each once, and gives no more", () => {
    const problem = problemsFoundIn("a1");
    const all = Array.from({ length: 30 }, (_, n) =>
      problem({ code: "class-written", name: `a${n}` }),
    );
    expect(all.flat()).toHaveLength(COMPONENT_PROBLEMS_MAX);
    // One it has told, in another draw, and one of another code.
    expect(problem({ code: "class-written", name: "a1" }, "emptied")).toEqual([
      { code: "class-written", name: "a1", line: 1, when: "emptied" },
    ]);
    expect(problem({ code: "class-page", name: "a1" })).toHaveLength(1);
  });
});
