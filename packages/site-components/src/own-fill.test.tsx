import { describe, expect, it } from "vitest";
import type { ComponentDef } from "./component-def.js";
import {
  cleanedDrawing,
  hasUnlinkedButton,
  nothingIn,
  OWN_FILLED_MAX,
  replaceDeadButtons,
} from "./own-cleaned.js";
import { filledDrawing } from "./own-drawing.js";
import { enlargeClasses, fillClasses } from "./own-fill.js";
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

describe("a picture that opens larger in a component's drawing (#2164)", () => {
  const LARGER = '<img data-wf-field="photo" data-wf-behaviour="lightbox" class="h-48">';

  it("is in a link to its file, named by its alt text, and laid out as without it", () => {
    const plain = filled('<img data-wf-field="photo" class="h-48">', { photo });
    expect(filled(LARGER, { photo })).toBe(
      `<a href="../images/cake.jpg" class="wf-ring-inside" style="--wf-ratio:1200/800" aria-label="Open a larger image: A cake" data-wf-lightbox-item="" data-wf-enlarge="">${plain}</a>`,
    );
    expect(filled(LARGER, { photo: { ...photo, alt: '"><b>' } })).toContain(
      'aria-label="Open a larger image: &quot;&gt;&lt;b&gt;"',
    );
    expect(filled(LARGER, { photo: { ...photo, alt: " " } })).toContain(
      'aria-label="Open a larger image"',
    );
    expect(fillClasses(DEF, {})).toEqual(expect.arrayContaining(["wf-ring-inside"]));
  });

  it("has its link hidden wherever it is, on the canvas too", () => {
    const html = LARGER.replace("h-48", "hidden h-48 md:block");
    expect(filled(html, { photo })).toMatch(/<a [^>]*class="[^"]* hidden md:inline"/);
    expect(filled(html, { photo })).toContain('class="hidden h-48 md:block"');
    expect(enlargeClasses(html)).toEqual(["hidden", "md:inline"]);
    expect(enlargeClasses(html.replace(' data-wf-behaviour="lightbox"', ""))).toEqual([]);
  });

  it("has the ring inside only a picture whose size is set, as a line in one as wide as its file makes it wider (#3087)", () => {
    const linkRound = (names: string) =>
      (filled(LARGER.replace("h-48", names), { photo }) ?? "").split("<picture")[0];
    for (const names of ["h-48", "h-auto w-full", "size-40", "max-w-auto"]) {
      expect(linkRound(names), names).toMatch(/class="wf-ring-inside" style="--wf-ratio/);
    }
    for (const names of ["w-auto", "h-40 w-fit", "w-full md:w-auto", "w-max!", "size-auto"]) {
      expect(linkRound(names), names).not.toMatch(/wf-ring|class|style/);
    }
  });

  it("is only the picture in a link, whether or not the link is chosen", () => {
    const more = { kind: "page", pageId: "about" };
    const card = `<a data-wf-field="more" class="card"><div>${LARGER}</div></a>`;
    for (const values of [{ photo, more }, { photo }]) {
      expect(filled(card, values)).toContain("<picture");
      expect(filled(card, values)).not.toMatch(/data-wf-|Open a larger/);
    }
  });

  it("is the hint while it's empty, and nothing on the website", () => {
    expect(filled(LARGER)).toBe("empty");
    expect(filled(LARGER, {}, { emptyImage: () => "No image yet" })).toMatch(
      /^<span class="[^"]+">No image yet<\/span>$/,
    );
    const own = "data:image/png;base64,AAAA";
    expect(filled(`<img src="${own}" data-wf-behaviour="lightbox" />`)).toBe(
      `<img src="${own}" />`,
    );
  });

  it("counts what's put round it towards the limit", () => {
    const alt = "a".repeat(10_000);
    const places = Math.ceil(OWN_FILLED_MAX / 15_000);
    const plain = '<img data-wf-field="photo">';
    expect(filled(plain.repeat(places), { photo: { ...photo, alt } })).toContain("<picture");
    expect(filled(LARGER.repeat(places), { photo: { ...photo, alt } })).toBe("values");
  });
});

describe("a component's own <button> (#2164)", () => {
  const elementHint = (missing: string) => `[${missing}]`;

  it("does nothing, so it's greyed on the canvas and not on the website", () => {
    const button = '<button class="btn btn-primary" aria-disabled="false">Go</button>';
    expect(filled(`<p>Hi</p>${button}<p>Bye</p>`)).toBe("<p>Hi</p><p>Bye</p>");
    expect(filled(button)).toBe("empty");
    // Without a hint: no field in the Edit panel can put it right.
    expect(filled(button, {}, { elementHint })).toBe(
      '<button class="btn btn-primary btn-disabled" type="button" aria-disabled="true">Go</button>',
    );
    expect(filled('<button class="p-4">Go</button>', {}, { elementHint })).toBe(
      '<button class="p-4 opacity-50" type="button" aria-disabled="true">Go</button>',
    );
    expect(filled("<button>Go</button>", {}, { elementHint })).toBe(
      '<button class="opacity-50" type="button" aria-disabled="true">Go</button>',
    );
    expect(fillClasses(DEF, {})).toEqual(expect.arrayContaining(["opacity-50", "btn-disabled"]));
  });

  it("goes with all that's in it and no more, and a link round it stays", () => {
    const mail = '<a href="mailto:x@example.com">Mail</a>';
    expect(filled(`<button><span>Go ${mail}</span></button>${mail}`)).toBe(mail);
    expect(filled('<p>Hi</p><a class="btn"><button>Go</button></a><p>Bye</p>')).toBe(
      "<p>Hi</p><p>Bye</p>",
    );
  });

  it("in a link does what the link's own words do, whether or not that's chosen", () => {
    const chosen = { more: { kind: "page", pageId: "about" } };
    const span = '<span class="btn">Go</span>';
    const button = '<button class="btn">Go</button>';
    // The component's own link.
    expect(filled(`<a href="#more">See ${button}</a>`)).toBe(`<a href="#more">See ${span}</a>`);
    // A field's, chosen, on the canvas and the website.
    const field = `<p>Hi</p><a data-wf-field="more">${button}</a>`;
    for (const context of [{}, { elementHint }]) {
      expect(filled(field, chosen, context)).toBe(`<p>Hi</p><a href="../about.html">${span}</a>`);
    }
    // One in a card, not chosen: its words stay, as the card's do.
    const card = `<a data-wf-field="-" class="card"><p>Hi</p>${button}</a>`;
    expect(filled(card)).toBe(`<a class="card"><p>Hi</p>${span}</a>`);
  });

  it("is one whatever its title says, and its title makes nothing else of it", () => {
    const typed = (name: string) => `title=" ${name}="`;
    for (const button of [
      `<button ${typed("data-wf-behaviour")}>Go</button>`,
      `<a ${typed("data-wf-field")} class="btn">Go</a>`,
      `<a ${typed("href")} class="btn">Go</a>`,
      `<a ${typed("class")} class="btn">Go</a>`,
    ]) {
      expect(filled(`<p>Hi</p>${button}`), button).toBe("<p>Hi</p>");
      // Alone, the canvas greys it, and a website has none of it.
      const shown = { drawing: () => ({ html: button }), elementHint: () => "Add a link" };
      expect(
        filledDrawing(DEF, { id: "one", values: {}, context: { ...PAGE, ...shown } }),
        button,
      ).toMatchObject({ leftOut: true });
    }
    // Nor does one hide a button with no words from the canvas, as a place for a script would be.
    const html = `<p ${typed("data-wf-behaviour")}></p><button class="btn"></button>`;
    const shown = { drawing: () => ({ html }), elementHint: () => "Add a link" };
    expect(
      filledDrawing(DEF, { id: "one", values: {}, context: { ...PAGE, ...shown } }),
    ).toMatchObject({ leftOut: true });
  });

  it("is looked for once in each stretch, however deep links are in links", () => {
    // Words after each button, so none is all that's in its link.
    const nested = (deep: number) =>
      `${'<a><span class="btn">'.repeat(deep)}Go${"</span>x</a>".repeat(deep)}`;
    const took = (html: string) => {
      const start = performance.now();
      expect(replaceDeadButtons(html, () => "")).toBe(html);
      return performance.now() - start;
    };
    const best = (html: string) => Math.min(...[1, 2, 3, 4, 5].map(() => took(html)));
    // Four times as many take about four times as long. It was sixteen when each read all the rest.
    const [few, many] = [nested(725), nested(2_900)];
    expect(best(many) / best(few)).toBeLessThan(11);
  });

  it("alone in a link not chosen is that button without its link: greyed, with the hint", () => {
    const alone =
      '<a data-wf-field="-" class="p-1"> <button class="btn"><span>Go</span></button> </a>';
    expect(filled(`<p>Hi</p>${alone}<p>Bye</p>`)).toBe("<p>Hi</p><p>Bye</p>");
    expect(filled(alone, {}, { elementHint })).toBe(
      '<a class="p-1"> <span class="btn btn-disabled" aria-disabled="true"><span>Go</span></span> </a><span class="mt-2 block text-sm">[buttonLink]</span>',
    );
    const lists = (html: string) => {
      const shown = cleanedDrawing({ html });
      return "html" in shown && hasUnlinkedButton(shown.html, { fields: {}, defaults: {} }, {});
    };
    expect(lists(alone)).toBe(true);
    // With more in the link, it isn't the link that's a button.
    for (const more of [
      alone.replace("</a>", "More</a>"),
      alone.replace("</a>", '<svg viewBox="0 0 1 1"></svg></a>'),
      alone.replace("<button", '<svg viewBox="0 0 1 1"></svg><button'),
      alone.replace(' class="btn"', ""),
      alone.replace("btn", "font-bold"),
      // Another link in it: it isn't one button.
      alone.replace("<span>Go</span>", "<a>Go</a>"),
      alone.replace(" </a>", '<font><a href="mailto:rosa@example.com">Write</a></font></a>'),
    ]) {
      expect(lists(more)).toBe(false);
      expect(filled(more)).toContain("Go");
    }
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

  it("never asks for a script itself, typed or pasted (#2164)", () => {
    const blurb =
      '<p>data-wf-behaviour="consent"</p><img data-wf-field="photo" data-wf-behaviour="lightbox"><div data-wf-enlarge="">x</div>';
    expect(filled(TEXT, { blurb, photo })).toContain("data-wf-behaviour=");
    expect(filled(TEXT, { blurb, photo })).not.toMatch(/<[^>]*data-wf-/);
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
    ["a page's own dialog", "wf-lightbox"],
    ["an item of a list it doesn't have", "photos/1/photo"],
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

describe("the places in a list's items (#2942)", () => {
  const TEAM: typeof DEF = {
    place: "section",
    fields: {
      ...DEF.fields,
      members: {
        kind: "list",
        label: "Members",
        itemLabel: "Member",
        fields: {
          name: { kind: "text", label: "Name" },
          photo: { kind: "media", label: "Photo" },
          more: { kind: "link", label: "More" },
          bio: { kind: "richtext", label: "Bio" },
          // Called what a link's or a picture's own parts are.
          kind: { kind: "text", label: "Kind" },
          mediaId: { kind: "media", label: "Badge" },
        },
        defaults: { bio: "<p>Baker</p>" },
      },
    },
    defaults: DEF.defaults,
  };
  const team = (html: string, members: readonly unknown[], values: Record<string, unknown> = {}) =>
    filled(html, { ...values, members }, {}, "one", TEAM);
  /** The places of the item `id`, as the component writes them. */
  const card = (id: string) => {
    const place = `members/${encodeURIComponent(id)}`;
    return `<img data-wf-field="${place}/photo"><a data-wf-field="${place}/more">Go</a><div data-wf-field="${place}/bio"></div>`;
  };
  const rosa = {
    photo: { mediaId: "cake", alt: "Rosa" },
    more: { kind: "page", pageId: "about" },
    bio: "<p>Up at four<script>x()</script></p>",
  };

  it("get each item's own picture, link and text, the text its default where it has none", () => {
    const html = team(card("a") + card("b"), [
      { id: "a", ...rosa },
      { id: "b", more: { kind: "url", href: "https://tom.example" } },
    ]);
    expect(html).toContain('alt="Rosa"');
    expect(html?.match(/<picture/g)).toHaveLength(1);
    expect(html).toContain('<a href="../about.html">Go</a><div><p>Up at four</p></div>');
    expect(html).toContain('<a href="https://tom.example">Go</a><div><p>Baker</p></div>');
  });

  it("open an item's picture larger, each its own (#2164)", () => {
    const larger = card("a").replace("<img ", '<img data-wf-behaviour="lightbox" ');
    expect(team(larger, [{ id: "a", ...rosa }])).toContain(
      'aria-label="Open a larger image: Rosa" data-wf-lightbox-item=""',
    );
  });

  it.each(["Tom's", "a/b", 'say "hi"', "salt & pepper", "\u{1F370}", "50%", "a b", "#1"])(
    "find the item whose id is %s",
    (id) => {
      const html = team(card(id), [
        { id: "other", bio: "<p>Not me</p>" },
        { id, ...rosa },
      ]);
      expect(html).toContain('alt="Rosa"');
      expect(html).toContain("<p>Up at four</p>");
    },
  );

  it("find an item by the id it's drawn with, not one it hasn't", () => {
    const items = [
      { id: "a", ...rosa },
      { id: "a", bio: "<p>Second</p>" },
    ];
    expect(team(card("a") + card("item-1"), items)).toMatch(/Up at four.*Second/s);
  });

  it.each([
    ["an item there isn't", "members/b/photo"],
    ["a field the items don't have", "members/a/title"],
    ["a field of another kind", "members/a/name"],
    ["a text called what a picture's part is", "members/a/kind"],
    ["what every object has", "members/a/constructor"],
    ["a list there isn't", "constructor/a/photo"],
    ["the element's own field as a list", "photo/a/photo"],
    ["the item itself", "members/a"],
    ["the list itself", "members"],
    ["a longer name", "members/a/photo/mediaId"],
    ["one that isn't an address", "members/%E0%A4%A/photo"],
  ])("get nothing for %s", (_what, name) => {
    const items = [{ id: "a", ...rosa, name: "Rosa", kind: "url" }];
    for (const tag of ['<img data-wf-field="?">', '<div data-wf-field="?"></div>']) {
      const html = team(`<p>Hi</p>${tag.replace("?", name)}`, items, { photo });
      expect(html, tag).toBe(tag.startsWith("<img") ? "<p>Hi</p>" : "<p>Hi</p><div></div>");
    }
  });

  it("are empty with a value of another tag's in them, so an element of them alone is", () => {
    for (const [tag, field] of [
      ["div", "more"],
      ["div", "photo"],
      ["img", "bio"],
    ]) {
      const html = `<${tag} data-wf-field="members/a/${field}">${tag === "div" ? "</div>" : ""}`;
      const members = [{ id: "a", ...rosa }];
      expect(team(html, members), `${tag} ${field}`).toBe("empty");
      // What a build and Site Check go by, without putting anything in.
      expect(nothingIn(html, TEAM as never, { members }), `${tag} ${field}`).toBe("empty");
    }
  });

  it("get nothing from an item past the most a page draws", () => {
    const items = Array.from({ length: 101 }, (_, id) => ({ id: `n${id}`, ...rosa }));
    expect(team(card("n99"), items)).toContain("<picture");
    expect(team(`<p>Hi</p>${card("n100")}`, items)).toBe("<p>Hi</p><a>Go</a><div></div>");
  });

  it("give the canvas the classes of what may go in them", () => {
    const colour = '<p><span class="text-primary">Hi</span></p>';
    const past = Array.from({ length: 100 }, (_, id) => ({ id: `n${id}` }));
    const classes = (members: readonly unknown[]) => fillClasses(TEAM, { members });
    expect(classes([{ id: "a", bio: colour }])).toContain("text-primary");
    expect(classes([...past, { id: "last", bio: colour }])).not.toContain("text-primary");
    // An item's empty picture is drawn as the element's own is.
    const { members } = TEAM.fields;
    if (members === undefined) throw new Error("No members");
    const own = fillClasses(
      { fields: { photo: { kind: "media", label: "Photo" } }, defaults: {} },
      {},
    );
    expect(fillClasses({ fields: { members }, defaults: {} }, {})).toEqual(own);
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
