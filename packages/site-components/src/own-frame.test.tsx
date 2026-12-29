import type { HTMLElement } from "happy-dom";
import { describe, expect, it } from "vitest";
import type { ComponentDef } from "./component-def.js";
import { openWindow, renderComponent, runBehaviour } from "./component-test-kit.test-helper.js";
import { nothingIn, OWN_FILLED_MAX } from "./own-cleaned.js";
import { filledDrawing } from "./own-drawing.js";
import { frameClasses } from "./own-frame.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import type { RenderContext } from "./schema.js";

// The carousels and tabs a component of the site's own marks (#2164), as Webforge draws them.

const DEF = {
  place: "section",
  fields: {
    blurb: { kind: "richtext", label: "Blurb" },
    more: { kind: "link", label: "More" },
  },
  defaults: {},
} satisfies Pick<ComponentDef, "fields" | "defaults" | "place">;

const filled = (
  html: string,
  values: Readonly<Record<string, unknown>> = {},
  context: Partial<RenderContext> = {},
) => {
  const shown = filledDrawing(DEF, {
    id: "one",
    values,
    context: { ...EDITOR_RENDER_CONTEXT, drawing: () => ({ html }), ...context },
  });
  if (shown === undefined || "problem" in shown) throw new Error(shown?.problem ?? "none");
  return shown.html;
};
const SURROUNDING = "[--btn-rest-fg:currentColor]";
/** As the canvas draws it. */
const CANVAS: Partial<RenderContext> = { elementHint: () => "Add a link" };

const mark = (asked: string, inside = "", more = "", tag = "div") =>
  `<${tag} data-wf-behaviour="${asked}"${more}>${inside}</${tag}>`;
const slides = (...each: readonly string[]) => each.map((inside) => mark("slide", inside)).join("");
const arrow = (goes: "next" | "previous", inside = "", more = "") =>
  mark(goes, inside, more, "button");
const carousel = (inside: string, options = "", more = ' aria-label="Our work"') =>
  mark(`carousel${options}`, inside, more);

/** A page of `html`, with the script `name` run on it. */
function page(html: string, name?: "carousel" | "tabs") {
  const happy = openWindow({ url: "https://example.com/" });
  happy.document.body.innerHTML = html;
  if (name !== undefined) runBehaviour(name, happy, { ResizeObserver: undefined });
  const all = (selector: string) => [...happy.document.querySelectorAll<HTMLElement>(selector)];
  const one = (selector: string) => {
    const [found, ...others] = all(selector);
    if (found === undefined || others.length > 0) throw new Error(`Not one ${selector}`);
    return found;
  };
  return { all, one };
}

describe("a component's carousel (#2164)", () => {
  it("is drawn as Webforge's own Carousel is, round the component's slides", () => {
    const made = filled(carousel(slides("<p>One</p>", "Two"), " dots-under fade autoplay-7"));
    const builtIn = renderComponent("Carousel", {
      label: "Our work",
      dots: "under",
      change: "fade",
      autoplay: true,
      interval: "7",
      slides: [],
    });
    /** Its frame alone, without what Webforge's own has a name and a margin for. */
    const frameOf = (html: string) => {
      const { all, one } = page(html);
      for (const strip of all("[data-wf-carousel-track]")) strip.innerHTML = "";
      const root = one("[data-wf-carousel]");
      root.removeAttribute("data-layout");
      root.className = "";
      // And its buttons take the colour of the text round them, whatever its component draws on.
      return root.outerHTML.replaceAll(` ${SURROUNDING}`, "");
    };
    expect(frameOf(made)).toBe(frameOf(builtIn));

    const { all } = page(made);
    expect(all("[data-wf-carousel-track] > div").map((slide) => slide.innerHTML)).toEqual([
      "<p>One</p>",
      "Two",
    ]);
  });

  it("is only what it asks for: no dots, no fade and no button to stop it, unless it does", () => {
    const { all, one } = page(filled(carousel(slides("One", "Two"))));
    expect(all("[data-wf-carousel-dots], [data-wf-carousel-play]")).toEqual([]);
    expect(one("[data-wf-carousel]").outerHTML).not.toMatch(/data-interval|carousel-fade/);
    const above = page(filled(carousel(slides("One", "Two"), " dots-above")));
    expect(above.one("[data-wf-carousel-controls] [data-wf-carousel-dots]").tagName).toBe("DIV");
  });

  it("has its own classes and name, and one of Webforge's with none", () => {
    const { one } = page(
      filled(carousel(slides("One"), "", ' aria-label="A &quot;b&quot; <c>" class="p-4 a&amp;b"')),
    );
    expect(one("section").getAttribute("aria-label")).toBe('A "b" <c>');
    expect(one("section").className).toMatch(/^site-carousel .* p-4 a&b$/);
    const nameless = page(filled(carousel(slides("One"), "", ' aria-label=" "')));
    expect(nameless.one("section").getAttribute("aria-label")).toBe("Slides");
  });

  it("gives a slide the strip's width, unless it has one of its own on every device", () => {
    const classes = (own: string) =>
      page(filled(carousel(mark("slide", "One", ` class="${own}"`)))).one(
        "[data-wf-carousel-track] > div",
      ).className;
    expect(classes("p-4")).toBe("min-w-0 shrink-0 basis-full snap-start p-4");
    expect(classes("md:basis-1/3")).toBe("min-w-0 shrink-0 basis-full snap-start md:basis-1/3");
    for (const width of ["basis-1/3", "w-64", "size-40"]) {
      expect(classes(width)).toBe(`min-w-0 shrink-0 snap-start ${width}`);
    }
  });

  it("shows every slide on the canvas, one under another, none of it out of reach", () => {
    const html = carousel(slides("One", "Two"), " fade");
    const strip = page(filled(html, {}, CANVAS)).one("[data-wf-carousel-track]").className;
    expect(strip).toContain("grid-cols-");
    // Where a slide's `basis-80` would be its height.
    expect(strip).not.toContain("flex");
    expect(strip).not.toMatch(/overflow|snap|data-fading/);
    const onSite = page(filled(html)).one("[data-wf-carousel-track]").className;
    expect(onSite.split(" ")).toContain("flex");
  });

  it("is nothing to show with nothing in its slides, on the canvas too", () => {
    const shown = (html: string) =>
      filledDrawing(DEF, {
        id: "one",
        values: {},
        context: { ...EDITOR_RENDER_CONTEXT, ...CANVAS, drawing: () => ({ html }) },
      });
    expect(shown(carousel(slides("", "")))).toEqual({ problem: "empty" });
    // Nor with arrows of its own, whatever is in them, and a picture not chosen.
    const own = (inside: string) =>
      mark("carousel-controls", arrow("next", inside, ' class="btn"') + arrow("previous", inside));
    const picture = '<img data-wf-field="photo" class="h-40">';
    for (const inside of ["→", "Next", '<svg class="size-6"><path d="M0 0"></path></svg>']) {
      expect(shown(carousel(own(inside) + slides(picture)))).toEqual({ problem: "empty" });
      expect(shown(carousel(own(inside) + slides("One")))).toHaveProperty("html");
    }
    // But a link to choose in one is shown, to be chosen.
    const link = '<a data-wf-field="-" class="btn">More</a>';
    expect(shown(carousel(slides(link)))).toMatchObject({ leftOut: true });
  });

  it("works by its script: the arrows move it, and each slide is named", () => {
    const { all, one } = page(filled(carousel(slides("One", "Two", "Three"), " fade")), "carousel");
    expect(one("[data-wf-carousel-controls]").hidden).toBe(false);
    one("[data-wf-carousel-next]").click();
    expect(one("[data-wf-carousel-status]").textContent).toBe("2 of 3");
    expect(all('[aria-roledescription="slide"]')).toHaveLength(3);
  });
});

describe("a component's own arrows (#2164)", () => {
  const controls = (inside: string) => mark("carousel-controls", inside);
  const both = `<div class="absolute top-1/2">${arrow("previous", "<svg></svg>")}${arrow("next", "Go on")}</div>`;

  it("are the only ones, after the button that stops it, and move it", () => {
    const { all, one } = page(
      filled(carousel(controls(both) + slides("One", "Two"), " fade autoplay-5")),
      "carousel",
    );
    expect(
      all("[data-wf-carousel-controls] button").map((each) => each.getAttribute("aria-label")),
    ).toEqual(["Stop the slides", "Previous slide", null]);
    one("[data-wf-carousel-next]").click();
    expect(one("[data-wf-carousel-status]").textContent).toBe("2 of 2");
  });

  it("can be over the slides, whose links are still clicked between them", () => {
    const { one } = page(filled(carousel(controls(both) + slides("One"), " dots-under")));
    expect(one("[data-wf-carousel-track]").classList.contains("-z-1")).toBe(true);
    // In a box with the slides alone, so half way down it is half way down them.
    const box = one("[data-wf-carousel-track]").parentElement;
    expect(box?.className).toBe("relative isolate");
    expect(box?.contains(one("[data-wf-carousel-next]"))).toBe(true);
    expect(box?.contains(one("[data-wf-carousel-dots]"))).toBe(false);
    const round = one("[data-wf-carousel-controls]");
    expect(round.classList.contains("pointer-events-none")).toBe(true);
    expect(one("[data-wf-carousel-next]").classList.contains("pointer-events-auto")).toBe(true);
  });

  it("are apart from the row that stops the slides, which is over them", () => {
    const { all, one } = page(
      filled(carousel(controls(both) + slides("One", "Two"), " dots-above autoplay-5")),
      "carousel",
    );
    const box = one("[data-wf-carousel-track]").parentElement;
    const row = one("[data-wf-carousel-play]").parentElement;
    expect(row?.contains(one("[data-wf-carousel-track]"))).toBe(false);
    expect(row?.contains(one("[data-wf-carousel-dots]"))).toBe(true);
    expect(row?.nextElementSibling).toBe(box);
    expect(row?.className).toMatch(/ relative z-1$/);
    expect(all("[data-wf-carousel-controls]").map(({ hidden }) => hidden)).toEqual([false, false]);
  });

  it("leave Webforge to draw the one that isn't there, and no empty row", () => {
    const next = page(filled(carousel(controls(arrow("next", "Go")) + slides("One"))));
    expect(next.one("[data-wf-carousel-previous]").className).toContain("btn");
    const own = page(filled(carousel(controls(both) + slides("One"))));
    expect(own.all("[data-wf-carousel-controls]")).toHaveLength(1);
    const none = page(filled(carousel(controls("<p>Look</p>") + slides("One"))));
    expect(none.all("[data-wf-carousel-controls] button")).toHaveLength(2);
    expect(none.all("[data-wf-carousel-controls]").at(-1)?.textContent).toBe("Look");
  });

  it("are named by what they do, unless they have words or a name", () => {
    const named = (inside: string, more = "") =>
      page(filled(carousel(controls(arrow("next", inside, more)) + slides("One"))))
        .one("[data-wf-carousel-next]")
        .getAttribute("aria-label");
    expect(named("→")).toBe("Next slide");
    expect(named("<svg></svg>")).toBe("Next slide");
    expect(named("")).toBe("Next slide");
    expect(named("<b>Weiter</b>")).toBeNull();
    // Words a screen reader doesn't hear are no name, on a phone alone either.
    for (const unheard of [
      '<span aria-hidden="true">Next</span>',
      '<span aria-hidden="true"><b>N</b><br>ext</span>',
      '<svg aria-hidden="true"><title>arrow</title><path d="M0 0"></path></svg>',
      '<span class="hidden md:inline">Next</span>',
      '<span class="max-md:invisible">Next</span>',
      '<span style="display: none">Next</span>',
      '<i aria-hidden="true"></i><i aria-hidden="true">Next</i>→',
    ]) {
      expect(named(unheard), unheard).toBe("Next slide");
    }
    expect(named('<i aria-hidden="true">x</i>Go')).toBeNull();
    expect(named('<span class="sr-only">Go on</span>→')).toBeNull();
    expect(named("→", ' aria-label="On to &quot;b&quot;"')).toBe('On to "b"');
  });

  it("are large enough and show the focus, whatever the component gave them", () => {
    const against =
      "size-2 outline-none focus:outline-hidden focus-visible:outline-0! [outline:none] md:[outline-width:0] min-h-0 md:min-w-0 [min-height:0] outline-(color:--x) focus-visible:outline-(length:--w) focus-visible:shadow-none! !ring-0 md:[box-shadow:none]!";
    const { one } = page(
      filled(
        carousel(
          controls(
            arrow("next", "Go", ` class="${against} hover:p-4 shadow-lg" style="outline:0" id="a"`),
          ) + slides("One"),
        ),
      ),
    );
    const next = one("[data-wf-carousel-next]");
    expect(next.className).toBe(
      "size-2 hover:p-4 shadow-lg pointer-events-auto min-h-8 min-w-8 cursor-pointer focus-visible:opacity-100! focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-white focus-visible:shadow-[0_0_0_4px_black]!",
    );
    expect(next.outerHTML).not.toMatch(/style=|id=|btn-disabled/);
  });

  it("are seen while the keyboard is on them, shown under the pointer or in a box that is", () => {
    const hover = "opacity-0 group-hover:opacity-100";
    const { one } = page(
      filled(
        carousel(
          controls(
            `<div class="${hover} scale-50">${arrow("next", "Go", ` class="${hover} scale-50"`)}</div>`,
          ) + slides("One"),
        ),
      ),
    );
    const next = one("[data-wf-carousel-next]");
    // Both keep it, less what would make them small, and Webforge's own wins while it's focused.
    expect(next.className).toMatch(
      /^opacity-0 group-hover:opacity-100 pointer.* focus-visible:opacity-100! /,
    );
    expect(next.parentElement?.className).toBe(hover);
    expect(next.parentElement?.parentElement?.className).toContain(
      " [&_:has(:focus-visible)]:opacity-100!",
    );
  });
});

describe("a component's tabs (#2164)", () => {
  const tab = (label: string, inside: string, more = "") =>
    mark("tab", mark("tab-label", label, "", "p") + inside, more);
  const html = mark(
    "tabs",
    tab("Opening &amp; times", "<p>Nine to five</p>", ' class="p-4"') + tab("Prices", "<p>£4</p>"),
    ' class="mt-8"',
  );

  it("show every panel under its label without the script, the label no heading", () => {
    const { all, one } = page(filled(html));
    expect(one("[data-wf-tabs]").className).toBe("site-tabs mt-8");
    expect(all("[data-wf-tab]").map(({ id }) => id)).toEqual(["tab-one-1", "tab-one-2"]);
    // Its classes are on a box in the panel: a panel not chosen would still show them.
    expect(all("[data-wf-tab] > div").map(({ className }) => className)).toEqual([
      "space-y-4 p-4",
      "space-y-4",
    ]);
    // Nor does one keep the space below it.
    for (const { className } of all("[data-wf-tab]")) {
      expect(className).toBe("site-tab space-y-4 [&[role=tabpanel]]:mb-0");
    }
    expect(all("p[data-wf-tab-label]").map((label) => label.textContent)).toEqual([
      "Opening & times",
      "Prices",
    ]);
    expect(all("h1, h2, h3")).toEqual([]);
  });

  it("work by their script, with a carousel in one", () => {
    const { all, one } = page(
      filled(mark("tabs", tab("A", "One") + tab("B", carousel(slides("Two"))))),
      "tabs",
    );
    const buttons = all("[role=tab]");
    expect(buttons.map((button) => button.textContent)).toEqual(["A", "B"]);
    buttons[1]?.click();
    expect(one("[data-wf-tab]:not([hidden])").querySelector("[data-wf-carousel]")).not.toBeNull();
  });
});

describe("what's put in a component's carousels and tabs (#2164)", () => {
  it("is never read as one, typed or pasted", () => {
    const typed = "data-wf-behaviour=&quot;carousel&quot; &lt;div data-wf-behaviour&gt;";
    const html = carousel(slides(`<p>${typed}</p><div data-wf-field="blurb"></div>`));
    const blurb = `<p>Hi</p>${carousel(slides("Mine"))}<button data-wf-behaviour="next">Go</button>`;
    const { all, one } = page(filled(html, { blurb }));
    expect(all("[data-wf-carousel]")).toHaveLength(1);
    expect(all("[data-wf-carousel-track] > *")).toHaveLength(1);
    expect(one("[data-wf-carousel-track]").textContent).toContain(
      'data-wf-behaviour="carousel" <div data-wf-behaviour>',
    );
    expect(all("[data-wf-behaviour]")).toEqual([]);
  });

  it("is put in, before a dead button and after it, on the canvas too", () => {
    const html = `<button>Dead</button>${carousel(
      slides('<a data-wf-field="-" class="btn">None</a>', '<a data-wf-field="more">More</a>'),
    )}<a data-wf-field="-" class="btn">None</a>`;
    const values = { more: { kind: "url", href: "https://a.example/" } };
    for (const context of [{}, CANVAS]) {
      const { all, one } = page(filled(html, values, context));
      expect(all("[data-wf-carousel-track] > div")).toHaveLength(2);
      expect(one("[data-wf-carousel-track] [href]").textContent).toBe("More");
      expect(one("[data-wf-carousel-track]").nextElementSibling?.tagName).toBe("P");
    }
  });
});

describe("the text of what Webforge draws round a component's own (#2164)", () => {
  it("is in the colour of the text round it, which only the component knows", () => {
    const tab = mark("tab", mark("tab-label", "A", "", "p"));
    const html = filled(carousel(slides("One"), " dots-under autoplay-5") + mark("tabs", tab));
    const { all } = page(html);
    const buttons = all("[data-wf-carousel] button");
    expect(buttons).toHaveLength(4);
    for (const button of buttons) expect(button.className).toContain(SURROUNDING);
    expect(html).toMatch(/role="tab" class="[^"]*\btext-inherit\b/);
  });
});

describe("a frame's classes and length (#2164)", () => {
  const all =
    carousel(
      mark("carousel-controls", arrow("next", "Go")) + slides("One"),
      " dots-under fade autoplay-5",
    ) + mark("tabs", mark("tab", mark("tab-label", "A", "", "p")));

  it("compiles every class the canvas draws", () => {
    const drawn = page(filled(all, {}, CANVAS)).all("[class]");
    const classes = new Set(frameClasses(all));
    for (const { className } of drawn) {
      for (const name of className.split(/\s+/)) expect(classes).toContain(name);
    }
    expect(frameClasses("<p class='p-4'>Hi</p>")).toEqual([]);
  });

  it("counts all Webforge writes towards the limit", () => {
    const extra = (html: string) => filled(html).length - html.length;
    const limit = (html: string) => {
      // How much text it still fits with, by halves.
      let [low, high] = [0, OWN_FILLED_MAX];
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (nothingIn(html + "x".repeat(middle), DEF, {}) === "values") high = middle - 1;
        else low = middle;
      }
      return low;
    };
    const plain = limit("<p>Hi</p>") + "<p>Hi</p>".length;
    for (const html of [
      carousel(slides("One"), " dots-under fade autoplay-10"),
      carousel(
        mark("carousel-controls", arrow("next") + arrow("previous")) + slides("One"),
        " dots-above fade autoplay-10",
      ),
      mark("tabs", mark("tab", mark("tab-label", "A", "", "p")).repeat(20)),
      carousel(slides(..."x".repeat(100)), " dots-under fade autoplay-10"),
    ]) {
      expect(plain - limit(html) - html.length).toBeGreaterThanOrEqual(extra(html));
    }
  });
});
