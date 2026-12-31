import {
  Carousel,
  CarouselButton,
  defineCustomComponent,
  Link,
  Picture,
  RichText,
  Slide,
  Tab,
  Tabs,
} from "@webforge/component";
import {
  cleanedDrawing,
  EDITOR_RENDER_CONTEXT,
  renderNodesToHtml,
  siteLibrary,
} from "@webforge/site-components";
import {
  BEHAVIOUR_ATTRIBUTE,
  BODY_TEXT_CLASSES,
  HOLE_ATTRIBUTE,
  NO_FIELD,
} from "@webforge/site-components/testing";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readComponent } from "./host.js";

const own = defineCustomComponent({
  label: "Own",
  place: "element",
  fields: {
    blurb: { kind: "richtext", label: "Blurb" },
    photo: { kind: "media", label: "Photo" },
    more: { kind: "link", label: "More" },
  },
  defaults: { blurb: "" },
  render: ({ blurb, photo, more }) => (
    <>
      {blurb && <RichText value={blurb} />}
      <Picture value={photo} className="w-full" sizes="50vw" />
      <Link value={more} className="btn">
        Read more
      </Link>
    </>
  ),
});
const drawn = (values: Readonly<Record<string, unknown>>) =>
  renderToStaticMarkup(readComponent(own)?.draw(values));

describe("what a component has only a place for (#2163)", () => {
  it("is drawn as a place that names its field, and nothing of the value", () => {
    const html = drawn({ blurb: true, photo: true, more: true });

    expect(html.replace(/ class="contents [^"]*"/, "")).toBe(
      [
        `<div ${HOLE_ATTRIBUTE}="blurb"></div>`,
        `<img ${HOLE_ATTRIBUTE}="photo" class="w-full" sizes="50vw"/>`,
        `<a ${HOLE_ATTRIBUTE}="more" class="btn">Read more</a>`,
      ].join(""),
    );
  });

  it("is undefined while it's empty: a picture and a link keep a place no field has", () => {
    expect(drawn({ blurb: false, photo: false, more: false })).toBe(
      `<img ${HOLE_ATTRIBUTE}="${NO_FIELD}" class="w-full" sizes="50vw"/><a ${HOLE_ATTRIBUTE}="${NO_FIELD}" class="btn">Read more</a>`,
    );
  });

  it("is drawn in a list's item too, its place naming the item by its id, encoded (#2942)", () => {
    const team = defineCustomComponent({
      label: "Team",
      place: "element",
      fields: {
        people: {
          kind: "list",
          label: "People",
          itemLabel: "Person",
          fields: {
            name: { kind: "text", label: "Name" },
            bio: { kind: "richtext", label: "Bio" },
            photo: { kind: "media", label: "Photo" },
            page: { kind: "link", label: "Page" },
          },
          defaults: { name: "", bio: "" },
        },
      },
      defaults: { people: [] },
      render: ({ people }) =>
        people.map(({ id, name, bio, photo, page }) => (
          <Link key={id} value={page}>
            {name}
            <Picture value={photo} />
            {bio && <RichText value={bio} />}
          </Link>
        )),
    });
    const full = { bio: true, photo: true, page: true };
    const people = [
      { id: "a/b.1", name: "Ana", ...full },
      { id: "b", name: "Ben", bio: false, photo: false, page: false },
    ];

    const html = renderToStaticMarkup(readComponent(team)?.draw({ people }));

    expect(html.replace(/ class="contents [^"]*"/, "")).toBe(
      [
        `<a ${HOLE_ATTRIBUTE}="people/a%2Fb.1/page">Ana`,
        `<img ${HOLE_ATTRIBUTE}="people/a%2Fb.1/photo"/>`,
        `<div ${HOLE_ATTRIBUTE}="people/a%2Fb.1/bio"></div></a>`,
        `<a ${HOLE_ATTRIBUTE}="${NO_FIELD}">Ben<img ${HOLE_ATTRIBUTE}="${NO_FIELD}"/></a>`,
      ].join(""),
    );
  });

  it("asks for a picture that opens larger only when it's told to (#2164)", () => {
    const pictures = defineCustomComponent({
      label: "Own",
      place: "element",
      fields: { photo: { kind: "media", label: "Photo" } },
      defaults: {},
      render: ({ photo }) => (
        <>
          <Picture value={photo} enlarge className="w-full" />
          <Picture value={photo} enlarge={false} />
        </>
      ),
    });

    expect(renderToStaticMarkup(readComponent(pictures)?.draw({ photo: true }))).toBe(
      `<img ${HOLE_ATTRIBUTE}="photo" ${BEHAVIOUR_ATTRIBUTE}="lightbox" class="w-full"/><img ${HOLE_ATTRIBUTE}="photo"/>`,
    );
  });

  it("marks a carousel and tabs so that Webforge takes every way of writing them (#2164)", () => {
    const own = (inside: React.ReactNode) => {
      const html = renderToStaticMarkup(inside);
      const shown = cleanedDrawing({ html });
      return "problem" in shown ? shown.problem : html;
    };
    const arrows = (
      <p>
        <CarouselButton goes="previous" className="btn">
          Back
        </CarouselButton>
        <CarouselButton goes="next" />
      </p>
    );
    expect(
      own(
        <Carousel label="Work" dots="under" change="fade" autoplay={7} controls={arrows}>
          <Slide className="p-4">One</Slide>
        </Carousel>,
      ),
    ).toBe(
      [
        `<div ${BEHAVIOUR_ATTRIBUTE}="carousel dots-under fade autoplay-7" aria-label="Work">`,
        `<div ${BEHAVIOUR_ATTRIBUTE}="carousel-controls"><p>`,
        `<button type="button" ${BEHAVIOUR_ATTRIBUTE}="previous" class="btn">Back</button>`,
        `<button type="button" ${BEHAVIOUR_ATTRIBUTE}="next"></button></p></div>`,
        `<div ${BEHAVIOUR_ATTRIBUTE}="slide" class="p-4">One</div></div>`,
      ].join(""),
    );
    const none = false;
    expect(
      own(
        <Carousel label="Work" className="p-4" change="slide" controls={none && arrows}>
          {["One", "Two"].map((each) => (
            <Slide key={each}>{each}</Slide>
          ))}
          {none && <Slide>Three</Slide>}
        </Carousel>,
      ),
    ).toBe(
      `<div ${BEHAVIOUR_ATTRIBUTE}="carousel" aria-label="Work" class="p-4"><div ${BEHAVIOUR_ATTRIBUTE}="slide">One</div><div ${BEHAVIOUR_ATTRIBUTE}="slide">Two</div></div>`,
    );
    for (const autoplay of [5, 7, 10] as const) {
      for (const dots of ["above", "under"] as const) {
        const carousel = (
          <Carousel label="Work" dots={dots} autoplay={autoplay}>
            <Slide>One</Slide>
          </Carousel>
        );
        expect(own(carousel)).toContain(`carousel dots-${dots} autoplay-${autoplay}`);
      }
    }
    expect(
      own(
        <Tabs className="mt-4">
          <Tab label="Prices" className="p-4">
            £4
          </Tab>
        </Tabs>,
      ),
    ).toBe(
      `<div ${BEHAVIOUR_ATTRIBUTE}="tabs" class="mt-4"><div ${BEHAVIOUR_ATTRIBUTE}="tab" class="p-4"><p ${BEHAVIOUR_ATTRIBUTE}="tab-label">Prices</p>£4</div></div>`,
    );
  });

  it("shows rich text with running text's gaps and markers, its links in the colour round them", () => {
    const [, classes = ""] = /class="contents ([^"]*)"/.exec(drawn({ blurb: true })) ?? [];
    const lists = (all: string) => all.split(" ").filter((name) => !/_a[\]:]|text-body/.test(name));
    const drawnOnes = lists(classes.replaceAll("&amp;", "&"));
    const isQuotation = (name: string) => name.startsWith("[&_blockquote]:");

    expect(drawnOnes.filter((name) => !isQuotation(name))).toEqual(lists(BODY_TEXT_CLASSES));
    // A quotation's line and indent are the Quote's (#3143), which the theme's rule for ours has too.
    const quote = renderNodesToHtml(
      [{ type: "Quote", props: { id: "quote" } }],
      siteLibrary,
      EDITOR_RENDER_CONTEXT,
    );
    const ofQuote = /<figure class="([^"]*)"/.exec(quote)?.[1]?.split(" ") ?? [];
    expect(drawnOnes.filter(isQuotation)).toEqual([
      "[&_blockquote]:my-4",
      ...ofQuote
        .filter((name) => /^(?:border-s|ps)-\d/.test(name))
        .map((name) => `[&_blockquote]:${name}`),
    ]);
    expect(lists(BODY_TEXT_CLASSES).length).toBeGreaterThan(5);
    expect(classes).toContain("[&amp;_a]:underline [&amp;_a]:[color:currentColor]");
  });

  it("goes only in the helper of its own kind", () => {
    /** Draws each helper with a value of the wrong field, as code nothing type checks can. */
    const mixed = (Helper: unknown, field: "blurb" | "photo") => {
      const Any = Helper as (props: { readonly value: unknown }) => React.ReactNode;
      const wrong = defineCustomComponent({
        label: "Wrong",
        place: "element",
        fields: {
          blurb: { kind: "richtext", label: "Blurb" },
          photo: { kind: "media", label: "Photo" },
        },
        defaults: { blurb: "" },
        render: (values) => <Any value={values[field]} />,
      });
      return () => renderToStaticMarkup(readComponent(wrong)?.draw({ blurb: true, photo: true }));
    };

    expect(mixed(RichText, "photo")).toThrow("RichText shows the value of a richtext field only");
    expect(mixed(Picture, "blurb")).toThrow("Picture shows the value of a media field only");
    expect(mixed(Link, "photo")).toThrow("Link shows the value of a link field only");
    expect(() => renderToStaticMarkup(<Picture value={{} as never} />)).toThrow(TypeError);
  });
});
