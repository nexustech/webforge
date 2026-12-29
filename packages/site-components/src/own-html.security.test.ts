import { describe, expect, it } from "vitest";
import {
  behaviourFaultIn,
  cleanOwnHtml,
  hiddenAsIn,
  isOwnClass,
  looseTagIn,
  pressedAsOne,
} from "./own-html.js";

// What a site's own component drew reaches visitors with this cleaning alone (S22, ADR 0028 point
// 7): someone else's code wrote it. Each thing it keeps has a hostile twin here that it refuses.

/** `html` cleaned, which cleaning again doesn't change. */
const cleaned = (html: string): string => {
  const once = cleanOwnHtml(html);
  expect(cleanOwnHtml(once)).toBe(once);
  return once;
};

describe("a component's HTML, cleaned (S22, #2163)", () => {
  it.each([
    ['<img srcset="https://x.example/a.jpg 2x">', "<img />"],
    ['<img srcset="data:image/png;base64,AA 2x" loading="eager">', "<img />"],
    ['<picture><source srcset="https://x.example/a.webp"><img></picture>', "<img />"],
    ['<img src="https://x.example/a.jpg">', "<img />"],
    ['<img src="//x.example/a.jpg">', "<img />"],
    ['<img src="images/logo.png">', "<img />"],
    ['<img src="data:text/html,x">', "<img />"],
    ['<img src=" data:image/png;base64,AA" onerror="x()">', "<img />"],
    // Nothing in an SVG picture is cleaned, and clips in one can keep Chromium drawing for ever.
    ['<img src="data:image/svg+xml,%3Csvg/%3E">', "<img />"],
    ['<img src="DATA:image/SVG+xml;base64,AAAA">', "<img />"],
    ['<img src="data:image/pngx,AA">', "<img />"],
    ['<img src="data:image/,AA">', "<img />"],
  ])("loads no picture but one written into the code: %s", (html, kept) => {
    expect(cleaned(html)).toBe(kept);
  });

  it.each(["png", "jpeg", "jpg", "gif", "webp", "avif"])(
    "keeps a picture written into the code: %s",
    (kind) => {
      const picture = `<img src="data:image/${kind};base64,AAAA" alt="Logo" />`;
      expect(cleaned(picture)).toBe(picture);
    },
  );

  it.each([
    "https://x.example",
    "//x.example",
    "about.html",
    "/admin",
    "../secret.html",
    "javascript:alert(1)",
    "java\nscript:alert(1)",
    " javascript:alert(1)",
    "data:text/html,x",
    "webforge:page/home",
  ])("has no link of its own to %j", (href) => {
    expect(cleaned(`<a href="${href}">Go</a>`)).toBe("<a>Go</a>");
  });

  it.each(["mailto:rosa@example.com", "tel:+441632960123", "#prices"])(
    "keeps a link of its own to %s",
    (href) => {
      expect(cleaned(`<a href="${href}">Go</a>`)).toBe(`<a href="${href}">Go</a>`);
    },
  );

  it.each([
    "bg-[url(https://x.example/a.png)]",
    "bg-[URL(x.png)]",
    "md:bg-[url('/a.png')]",
    "bg-[image-set('a.png'_1x)]",
    "bg-[image('x:y')]",
    "[background:src('a')]",
    "[--x:url(a)]",
    "before:content-['//x.example']",
    String.raw`bg-[u\72l(a)]`,
    "[body:has(&)]:hidden",
    "md:[html:has(&)]:hidden",
    "[&_p]:[body]:hidden",
    "[&[title='[']]:[body:has(&)]:hidden",
    "[&[title=']']]:[body]:hidden",
    "[&_p]]:p-4",
    "[&:is(a]):p-4",
    "content-['a]",
    "[&,body:has(&)]:hidden",
    "[&,:root:has(&)]:hidden",
    "[@media_print]:[&,body:has(&)]:hidden",
    "[&_a,:not(&)]:hidden",
    "[&_a,_:not(&)]:hidden",
    "[&:is(a,b),body]:hidden",
    "[&_a,]:hidden",
    "[&_a]x:hidden",
    "[color:red/*]",
    "w-[1px/*]",
    "[@media/*]:p-4",
    "bg-(--x/*)",
    "in-[a/*]:p-4",
    "[color:*/red]",
    "[color:{]",
    "w-[{]",
    "[--x:{]",
    "[--x:}]",
    "[color:red;top:0]",
    "[a:b/_/c]/",
    "[@import_'x']:p-4",
    "[@scope_(body)]:p-4",
    "[@layer_theme]:p-4",
    "[@keyframes_spin]:p-4",
    "[@media-x]:p-4",
    "[a:1/theme(--zz,*)]",
    "[a:1/--alpha(*_/100%)]",
    "text-[/theme(--zz,_*)-]",
    "w-[--theme(--zz,1px/_)*]",
    "[background:theme(zz,url)(https:evil.example/a.png)]",
    `data-[x=|"["]:p-4`,
    `aria-[x=1"("]:p-4`,
    `group-data-[x=|"["]:p-4`,
    `peer-aria-[x=1"("]:p-4`,
    `has-data-[x=|"["]:p-4`,
    "modal-open",
    "md:drawer-open",
  ])("drops the class %s, and keeps the others", (name) => {
    const written = name.replaceAll('"', "&quot;");
    expect(cleaned(`<p class="p-4 ${written} font-bold">Hi</p>`)).toBe(
      '<p class="p-4 font-bold">Hi</p>',
    );
    expect(cleaned(`<p class="${written}">Hi</p>`)).toBe("<p>Hi</p>");
  });

  it.each([
    "bg-primary",
    "hover:bg-primary/50",
    "[&_a]:underline",
    "[&>*:first-child]:p-2",
    "[&_h2,&_h3]:font-bold",
    "[&_h2,_&:is(h3,h4)]:font-bold",
    "md:[&:hover]:p-2",
    "[@media(width>1px)]:p-2",
    "[color:red]",
    "[--gap:1rem]",
    "w-[calc(100%-1rem)]",
    "card-body",
    "group-hover:p-4",
    "[&[title='a:b[']]:p-4",
    "before:content-[':)']",
    "before:content-['→']",
    "w-1/2",
    "-mt-2.5",
    "bg-black/[0.35]",
    "bg-primary/(--fade)",
    "aspect-[16/9]",
    "[grid-column:1/-1]",
    "w-[calc(100%/3)]",
    "group-hover/card:p-4",
    "bg-(--card-colour)",
    "bg-[#ff0]",
    "bg-linear-to-r",
    "grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]",
    "[&:nth-child(2n+1)]:p-2",
    "[@container(width>20rem)]:p-2",
    "[@supports(display:grid)]:grid",
    "supports-[display:grid]:grid",
    "@md:p-4",
    "**:p-2",
    "data-[state=open]:p-4",
    `data-[state="open"]:p-4`,
    "group-data-[state='open']/card:p-4",
    "aria-[sort=ascending]:p-4",
    "!p-4",
  ])("keeps the class %s", (name) => {
    expect(isOwnClass(name)).toBe(true);
  });

  it("keeps a field's place on the one tag of its kind", () => {
    const places =
      '<div data-wf-field="blurb"></div><a data-wf-field="more">Go</a><img data-wf-field="photo" sizes="(min-width: 640px) 50vw, 100vw" />';
    expect(cleaned(places)).toBe(places);
    expect(cleaned('<p data-wf-field="blurb">Hi</p><span data-wf-field="more">x</span>')).toBe(
      "<p>Hi</p><span>x</span>",
    );
  });

  it.each([
    'data-wf-carousel="x"',
    'data-wf-field-x="photo"',
    'onclick="x()"',
    'aria-"x="1"',
    'aria-<x="1"',
    'sizes="url(https://x.example)&quot;"',
  ])("keeps nothing of <img %s>", (attribute) => {
    expect(cleaned(`<img ${attribute}>`)).toMatch(/^<img \/>(?!.*data-wf)/);
  });

  it("keeps only SVG's own tags in a drawing, so no closing tag is left over after it", () => {
    // A page's parser ends the drawing at the `div`: the `</section>` would then close the
    // component's own element, and what comes after be outside it.
    expect(
      cleaned("<svg><section><div>x</div></section><g><p>y</p><path /></g></svg><p>after</p>"),
    ).toBe("<svg>x<g>y<path></path></g></svg><p>after</p>");
    expect(cleaned("<svg><title>A <b>cake</b></title><svg><div>x</div></svg><p>y</p></svg>")).toBe(
      "<svg><title>A cake</title><svg>x</svg>y</svg>",
    );
    expect(cleaned('<svg /><div class="p-4">Hi</div>')).toContain('<div class="p-4">Hi</div>');
    expect(cleaned("<svg><rect>")).toBe("<svg><rect></rect></svg>");
    expect(cleaned("<div>Hi</div>")).toBe("<div>Hi</div>");
  });

  it("keeps no script, form, frame or clip, nor what they hold", () => {
    expect(
      cleaned(
        '<p>Hi</p><script>x()</script><form action="https://x.example"><input></form><iframe src="/a"></iframe><svg><clipPath id="c"><rect /></clipPath></svg>',
      ),
    ).toBe("<p>Hi</p><svg></svg>");
  });
});

describe("a button of a component's own (S22, #2164)", () => {
  it("keeps what any tag does, and is only ever pressed", () => {
    expect(
      cleaned(
        '<button class="btn" id="go" title="Go" aria-label="Go on" type="submit"><b>Go</b></button>',
      ),
    ).toBe(
      '<button id="go" title="Go" aria-label="Go on" type="button" class="btn"><b>Go</b></button>',
    );
    expect(cleaned("<button>Go</button>")).toBe('<button type="button">Go</button>');
  });

  it.each([
    'type="submit"',
    'type="reset"',
    'onclick="x()"',
    'onfocus="x()" autofocus',
    'name="a" value="b"',
    'form="contact"',
    'formaction="https://x.example"',
    'formaction="javascript:x()" formmethod="post" formtarget="_top" formenctype="text/plain"',
    'popovertarget="menu" popovertargetaction="show"',
    'commandfor="menu" command="show-modal"',
    'data-wf-lightbox-item=""',
    'data-wf-carousel-next=""',
    'data-wf-consent-accept=""',
    'style="background:url(https://x.example/a.png)"',
  ])("keeps nothing of <button %s>", (attributes) => {
    expect(cleaned(`<button ${attributes}>Go</button>`)).toBe('<button type="button">Go</button>');
  });
});

describe("a script of Webforge's that a component asks for (S22, #2164)", () => {
  it.each([
    '<img data-wf-behaviour="lightbox">',
    '<p title=" data-wf-behaviour=" class="p-4">Hi</p>',
    "<p>&lt;img data-wf-behaviour=&quot;consent&quot;&gt;</p>",
    "<p>Hi</p>",
  ])("isn't refused in %s", (html) => {
    expect(behaviourFaultIn(cleaned(html))).toBeUndefined();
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
    expect(behaviourFaultIn(cleaned(html))).toBe("unknown-behaviour");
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
    expect(pressedAsOne(`<a>${deep}</a>${picture}`)).toBe(
      `<a><div><p><img /></p></div></a>${picture}`,
    );
    expect(pressedAsOne(`<button>${deep}</button>${picture}`)).toBe(
      `<button><div><p><img /></p></div></button>${picture}`,
    );
  });
});

describe("a tag out of its place, which would end the page's own list or table (#2163)", () => {
  it.each([
    ["<li>Cakes</li>", "loose-list-item"],
    ["<div><p><li>Cakes</li></p></div>", "loose-list-item"],
    ["<ul><li>Cakes</li></ul><li>Tarts</li>", "loose-list-item"],
    ["<g><li>Cakes</li></g>", "loose-list-item"],
    ["<td>Cakes</td>", "loose-table-part"],
    ["<div><tr><td>Cakes</td></tr></div>", "loose-table-part"],
    ["<table><tbody><tr><td>Cakes</td></tr></tbody></table><col />", "loose-table-part"],
  ])("is named: %s", (html, problem) => {
    expect(looseTagIn(html)).toBe(problem);
  });

  it.each([
    "<ul><li>Cakes<ol><li>Tarts</li></ol></li></ul>",
    "<table><caption>Hours</caption><tbody><tr><td><ul><li>Mon</li></ul></td></tr></tbody></table>",
    '<div class="card"><img /><p>Cakes<br />Tarts</p></div>',
    "",
  ])("isn't seen in: %s", (html) => {
    expect(looseTagIn(html)).toBeUndefined();
  });

  it("writes a button in a link as a span with all it had, and no other", () => {
    const button = '<button class="btn" title="Go" type="button"><b>Go</b></button>';
    const span = '<span class="btn" title="Go"><b>Go</b></span>';
    expect(pressedAsOne(`${button}<a><i>${button}</i>${button}</a>${button}`)).toBe(
      `${button}<a><i>${span}</i>${span}</a>${button}`,
    );
    expect(pressedAsOne(`<button type="button"><a>${button}</a></button>`)).toBe(
      `<button type="button"><a>${span}</a></button>`,
    );
  });
});

describe("the classes that hide what's round a tag as it is (#2164)", () => {
  it.each([
    ["h-48 w-full object-cover", ""],
    ["block w-full", ""],
    ["hidden", "hidden"],
    ["md:hidden h-4", "md:hidden"],
    ["hidden md:block", "hidden md:inline"],
    ["max-md:hidden lg:inline-block!", "max-md:hidden lg:inline!"],
    ["!hidden md:[display:table]", "!hidden md:inline"],
    ["[display:none] dark:group-hover:flex", "hidden dark:group-hover:inline"],
    ["[@media(width>50rem)]:hidden", "[@media(width>50rem)]:hidden"],
    ["invisible md:visible", "invisible md:visible"],
    // Where one tag is both, which one wins isn't known here, and what shows is never hidden.
    ["block hidden", ""],
    ["hidden inline-block", ""],
    ["md:hidden md:block!", ""],
    // What's round it isn't first where it is, nor what a class of its own is for.
    ["hidden first:block", ""],
    ["hidden peer-checked:block", ""],
    ["*:hidden", ""],
    ["[&_b]:hidden", ""],
  ])("are, for %s: %s", (own, round) => {
    expect(hiddenAsIn(own.split(" ")).join(" ")).toBe(round);
  });
});
