import { describe, expect, it } from "vitest";
import { cleanOwnHtml, isOwnClass } from "./own-html.js";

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
  ])("loads no picture but one written into the code: %s", (html, kept) => {
    expect(cleaned(html)).toBe(kept);
  });

  it("keeps a picture written into the code", () => {
    const picture = '<img src="data:image/png;base64,AAAA" alt="Logo" />';
    expect(cleaned(picture)).toBe(picture);
  });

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
    "modal-open",
    "md:drawer-open",
  ])("drops the class %s, and keeps the others", (name) => {
    expect(cleaned(`<p class="p-4 ${name} font-bold">Hi</p>`)).toBe(
      '<p class="p-4 font-bold">Hi</p>',
    );
    expect(cleaned(`<p class="${name}">Hi</p>`)).toBe("<p>Hi</p>");
  });

  it.each([
    "bg-primary",
    "hover:bg-primary/50",
    "[&_a]:underline",
    "[&>*:first-child]:p-2",
    "md:[&:hover]:p-2",
    "[@media(width>1px)]:p-2",
    "[color:red]",
    "[--gap:1rem]",
    "w-[calc(100%-1rem)]",
    "card-body",
    "group-hover:p-4",
    "[&[title='a:b[']]:p-4",
    "before:content-[':)']",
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

  it("keeps no script, form, frame or clip, nor what they hold", () => {
    expect(
      cleaned(
        '<p>Hi</p><script>x()</script><form action="https://x.example"><input></form><iframe src="/a"></iframe><svg><clipPath id="c"><rect /></clipPath></svg>',
      ),
    ).toBe("<p>Hi</p><svg></svg>");
  });
});
