import { describe, expect, it } from "vitest";
import type { ComponentDef } from "./component-def.js";
import { OWN_FILLED_MAX } from "./own-cleaned.js";
import { filledDrawing } from "./own-drawing.js";
import { fillClasses } from "./own-fill.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import type { RenderContext, ResolvedImage } from "./schema.js";

const DEF: Pick<ComponentDef, "fields" | "defaults" | "place"> = {
  place: "section",
  fields: {
    title: { kind: "text", label: "Title" },
    blurb: { kind: "richtext", label: "Blurb" },
    photo: { kind: "media", label: "Photo" },
    more: { kind: "link", label: "More" },
  },
  defaults: { title: "Hi", blurb: "<p>Default</p>" },
};

const CAKE: ResolvedImage = {
  sources: [{ type: "image/webp", srcset: "cake-640.webp 640w, cake-1920.webp 1920w" }],
  src: "../images/cake.jpg",
  fallback: { type: "image/jpeg", srcset: "cake-640.jpg 640w" },
  windowWide: { sources: [], fallback: { type: "image/jpeg", srcset: "cake-3840.jpg 3840w" } },
  width: 1200,
  height: 800,
  alt: "A cake",
};

/** What a page in a folder is built with. */
const PAGE: RenderContext = {
  ...EDITOR_RENDER_CONTEXT,
  image: (id) => (id === "cake" ? CAKE : null),
  href: (link) =>
    link.kind === "page" ? "../about.html" : link.kind === "url" ? link.href : "../files/menu.pdf",
};

const filled = (
  html: string,
  values: Readonly<Record<string, unknown>> = {},
  context: Partial<RenderContext> = {},
  id = "one",
  def = DEF,
) => {
  const shown = filledDrawing(def, {
    id,
    values,
    context: { ...PAGE, drawing: () => ({ html }), ...context },
  });
  return shown !== undefined && "html" in shown ? shown.html : shown?.problem;
};

const PHOTO = '<img data-wf-field="photo" class="h-48 w-full" sizes="50vw">';
const photo = { mediaId: "cake" };

describe("a picture in a component's drawing (#2163)", () => {
  it("is written as Webforge's own are: WebP, sizes and shape, never the window-wide file", () => {
    expect(filled(PHOTO, { photo })).toBe(
      '<picture><source type="image/webp" srcSet="cake-640.webp 640w, cake-1920.webp 1920w" sizes="50vw"/>' +
        '<img src="../images/cake.jpg" srcSet="cake-640.jpg 640w" sizes="50vw" width="1200" height="800" alt="A cake" loading="lazy" decoding="async" class="h-48 w-full"/></picture>',
    );
    expect(filled('<img data-wf-field="photo">', { photo })).toContain('sizes="100vw"');
  });

  it("has the person's alt text, whatever the component wrote", () => {
    const own = '<img data-wf-field="photo" alt="Buy now" title="x" style="color:red">';
    expect(filled(own, { photo })).toContain('alt="A cake"');
    expect(filled(own, { photo: { ...photo, alt: "Rosa's & Sons" } })).toContain(
      'alt="Rosa&#x27;s &amp; Sons"',
    );
    expect(filled(own, { photo: { ...photo, alt: "" } })).toContain('alt=""');
    expect(filled(own, { photo })).not.toMatch(/Buy now|title=|color/);
  });

  it("loads first when it's the first in the page's first section", () => {
    const html = filled(PHOTO + PHOTO, { photo }, { firstSection: "one" }) ?? "";
    expect(html.match(/fetchPriority="high"/g)).toHaveLength(1);
    expect(html.indexOf('loading="eager"')).toBeLessThan(html.indexOf('loading="lazy"'));
    expect(filled(PHOTO, { photo }, { firstSection: "other" })).not.toContain("eager");
    const element = { ...DEF, place: "element" } as const;
    expect(filled(PHOTO, { photo }, { firstSection: "one" }, "one", element)).not.toContain(
      "eager",
    );
  });

  it("is a hint on the canvas while it's empty or gone from Media, and nothing on the website", () => {
    const hint = { emptyImage: () => "No image yet" };
    for (const values of [{}, { photo: { mediaId: "gone" } }, { photo: "cake" }]) {
      expect(filled(`<p>Hi</p>${PHOTO}`, values)).toBe("<p>Hi</p>");
      expect(filled(PHOTO, values)).toBe("empty");
      expect(filled(PHOTO, values, hint)).toMatch(/^<span class="[^"]+">No image yet<\/span>$/);
    }
    expect(filled('<img data-wf-field="-">', { photo }, hint)).toContain("No image yet");
  });

  it("has a hint that's an icon, its words for a screen reader, in a small picture (#2163)", () => {
    const hintOf = (className: string) =>
      filled(`<img data-wf-field="photo" class="${className}">`, {}, { emptyImage: () => "Pick" });
    for (const small of [
      "h-12 w-12",
      "size-16",
      "w-20",
      "h-10 w-full",
      "size-[3rem]",
      "w-[48px]",
      "!size-12",
      "max-w-12",
      "h-3.5",
    ]) {
      expect(hintOf(small), small).toMatch(/<svg.*<span class="sr-only">Pick<\/span>/);
      expect(hintOf(small), small).not.toContain("p-4");
    }
    for (const large of ["h-40 w-full", "w-1/2", "size-48", "md:w-12", ""]) {
      expect(hintOf(large), large).toMatch(/^<span class="[^"]*p-4[^"]*">Pick<\/span>$/);
    }
    expect(fillClasses(DEF, {})).toEqual(expect.arrayContaining(["size-6", "sr-only"]));
  });

  it("has a hint of the size and shape the component gave the picture (#2163)", () => {
    const hintOf = (className: string) =>
      /class="([^"]*)"/
        .exec(
          filled(
            `<img data-wf-field="photo" class="${className}">`,
            {},
            { emptyImage: () => "?" },
          ) ?? "",
        )?.[1]
        ?.split(" ") ?? [];
    expect(hintOf("h-40 w-full")).toEqual(expect.arrayContaining(["h-40", "w-full"]));
    expect(hintOf("w-full")).toContain("aspect-video");
    expect(hintOf("md:aspect-square w-full")).not.toContain("aspect-video");
    // The canvas's styles are compiled for the rest, which no drawing has.
    expect(fillClasses(DEF, {})).toEqual(expect.arrayContaining(hintOf("")));
  });
});

describe("a link in a component's drawing (#2163)", () => {
  const LINK = '<a data-wf-field="more" class="btn">Go</a>';
  const page = { kind: "page", pageId: "about" };

  it("goes where the field does, from the page it's on, keeping its classes", () => {
    expect(filled(LINK, { more: page })).toBe('<a href="../about.html" class="btn">Go</a>');
    expect(filled(LINK, { more: { ...page, newTab: true } })).toBe(
      '<a href="../about.html" target="_blank" rel="noopener" class="btn">Go</a>',
    );
    expect(filled(LINK, { more: { kind: "file", mediaId: "menu", download: true } })).toBe(
      '<a href="../files/menu.pdf" download="" class="btn">Go</a>',
    );
  });

  it("wins over what the component wrote beside it", () => {
    expect(
      filled('<a href="mailto:x@example.com" target="_blank" data-wf-field="more">Go</a>', {
        more: page,
      }),
    ).toBe('<a href="../about.html">Go</a>');
  });

  it("can't write anything else into the page", () => {
    const more = { kind: "url", href: 'https://x.example/?a=1&b="><script>x()</script>' };
    expect(filled(LINK, { more })).not.toContain("<script");
  });

  it("shows what's in it while it's empty, without the look of a link", () => {
    const card = (own: string) => `<a data-wf-field="more" class="${own}">Go</a>`;
    expect(filled(card("card link link-primary hover:underline group-hover:p-2 p-4"))).toBe(
      '<a class="card p-4">Go</a>',
    );
    // As the component was drawn, with no place in it: it was told there's no link.
    expect(filled('<a class="underline font-bold">Go</a>')).toBe('<a class="font-bold">Go</a>');
    expect(filled('<a href="#more" class="underline">Go</a>')).toContain('class="underline"');
  });

  it("isn't on the website as a button while it's empty, and is greyed on the canvas (#1256)", () => {
    const button = '<a data-wf-field="-" class="btn btn-primary">Go <b>now</b></a>';
    const elementHint = (missing: string) => `[${missing}]`;
    expect(filled(`<p>Hi</p>${button}<p>Bye</p>`)).toBe("<p>Hi</p><p>Bye</p>");
    expect(filled(button)).toBe("empty");
    expect(filled(button, {}, { elementHint })).toMatch(
      /^<a class="btn[^"]* btn-disabled" aria-disabled="true">.*<\/a><span class="[^"]+">\[buttonLink\]<\/span>$/,
    );
    // One the component wrote itself has no field to choose a link in, whatever it had written.
    for (const own of ['<a class="btn">Go</a>', '<a href="https://x.example" class="btn">Go</a>']) {
      expect(filled(own, {}, { elementHint })).toBe(
        '<a class="btn btn-disabled" aria-disabled="true">Go</a>',
      );
      expect(filled(own)).toBe("empty");
    }
    // Its link just cleared, before the component is drawn again.
    expect(filled(LINK, { more: "" })).toContain('aria-disabled="true"');
    // One that goes somewhere stays, and so does a link inside a button, which the cleaning parts.
    const mail = '<a href="mailto:x@example.com" class="btn">Mail</a>';
    expect(filled(`${button}${mail}`)).toBe(mail);
    expect(filled('<a class="btn">Go <a>in</a> now</a><p>Bye</p>')).toBe("<a>in</a> now<p>Bye</p>");
    // Deeper, the cleaning leaves it there: the button goes with all that's in it, and no more.
    const deep = `<a class="btn"><div><div>Go ${mail}</div></div></a>`;
    expect(filled(`<p>Hi</p>${deep}<p>Bye</p>`)).toBe("<p>Hi</p><p>Bye</p>");
    expect(filled(`<a class="card"><div>${button}Hi</div></a>`)).toBe(
      '<a class="card"><div>Hi</div></a>',
    );
  });
});

describe("rich text in a component's drawing (#2163)", () => {
  const TEXT = '<div data-wf-field="blurb" class="contents"></div>';

  it("is the field's, cleaned as a page's, with its links to pages and the web", () => {
    const blurb =
      '<p onclick="x()">See <a href="webforge:page/about">us</a> or <a href="https://x.example">them</a><script>x()</script></p>';
    expect(filled(TEXT, { blurb })).toBe(
      '<div class="contents"><p>See <a href="../about.html">us</a> or <a href="https://x.example">them</a></p></div>',
    );
  });

  it("is the default where the element has none, and nothing while it's empty", () => {
    expect(filled(TEXT)).toBe('<div class="contents"><p>Default</p></div>');
    expect(filled(`<p>Hi</p>${TEXT}`, { blurb: "<p></p>" })).toBe(
      '<p>Hi</p><div class="contents"></div>',
    );
  });

  it("is cleaned once, however many places it has", () => {
    let asked = 0;
    const href: RenderContext["href"] = () => {
      asked += 1;
      return "about.html";
    };
    const blurb = '<p><a href="webforge:page/about">us</a></p>';
    expect(filled(TEXT.repeat(50), { blurb }, { href })?.match(/about\.html/g)).toHaveLength(50);
    expect(asked).toBe(1);
  });

  it("isn't shown past the limit, counted with all that's put in", () => {
    const blurb = `<p>${"a".repeat(10_000)}</p>`;
    const places = Math.ceil(OWN_FILLED_MAX / 10_000);
    expect(filled(TEXT.repeat(places - 2), { blurb })?.length).toBeLessThan(OWN_FILLED_MAX);
    expect(filled(TEXT.repeat(places), { blurb })).toBe("values");
  });

  it("isn't read for places itself", () => {
    const blurb = '<p>x</p><img data-wf-field="photo"><p>&lt;img data-wf-field="photo"&gt;</p>';
    expect(filled(TEXT, { blurb, photo })).not.toContain("<picture");
  });
});

describe("a place a component wrote by hand (S22, #2163)", () => {
  it.each([
    ["a field it doesn't have", "nothing"],
    ["one of another kind", "title"],
    ["one that isn't its tag's", "more"],
    ["what every object has", "constructor"],
    ["a script", "javascript:x()"],
    ["an item of a list, which is for later", "photos/1/photo"],
  ])("gets nothing for %s", (_what, name) => {
    const values = { photo, title: "Secret", more: { kind: "url", href: "https://x.example" } };
    expect(filled(`<p>Hi</p><img data-wf-field="${name}">`, values)).toBe("<p>Hi</p>");
    expect(filled(`<p>Hi</p><div data-wf-field="${name}"></div>`, values)).toBe(
      "<p>Hi</p><div></div>",
    );
  });

  it("never leaves the attribute in the page", () => {
    expect(filled('<a data-wf-field="nothing">Go</a>')).toBe("<a>Go</a>");
  });
});

describe("the ids in a component's drawing (#2163)", () => {
  const SHADED =
    '<h2 id=":r0:">Hi</h2><p aria-labelledby=":r0: menu">x</p><a href="#:r0:">Up</a><a href="#contact">Us</a>' +
    '<svg><linearGradient id="Dégradé"></linearGradient><linearGradient id="b" xlink:href="#Dégradé"></linearGradient>' +
    '<rect fill="url(#Dégradé)" style="stroke:url(&quot;#b&quot;)"></rect><rect fill="url(#page)"></rect></svg>';

  it("start with the element's, and so does what refers to them, in each copy", () => {
    const html = filled(SHADED, {}, {}, "two");
    expect(html).toBe(
      '<h2 id="two-:r0:">Hi</h2><p aria-labelledby="two-:r0: menu">x</p><a href="#two-:r0:">Up</a><a href="#contact">Us</a>' +
        '<svg><linearGradient id="two-Dégradé"></linearGradient><linearGradient id="two-b" xlink:href="#two-Dégradé"></linearGradient>' +
        '<rect fill="url(#two-Dégradé)" style="stroke:url(&quot;#two-b&quot;)"></rect><rect fill="url(#page)"></rect></svg>',
    );
    expect(filled(SHADED, {}, {}, "one")).toBe(html?.replaceAll("two-", "one-"));
  });

  it.each(['"><script>x()</script>', ");background:url(https://x.example/a.png", "a b&quot;'"])(
    "take nothing but plain characters from an element's id in a hostile file: %s",
    (id) => {
      const html = filled(SHADED, {}, {}, id) ?? "";
      const plain = id.replace(/[^\w-]/g, "_");
      expect(html).toBe(filled(SHADED, {}, {}, "one")?.replaceAll("one-", `${plain}-`));
    },
  );

  it("are the element's own on a picture too", () => {
    expect(
      filled('<img id="p" data-wf-field="photo"><p aria-describedby="p">x</p>', { photo }),
    ).toMatch(/<img id="one-p".*aria-describedby="one-p"/);
  });
});
