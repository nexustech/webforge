import { defineCustomComponent, Link, Picture, RichText } from "@webforge/component";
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

  it("shows rich text with running text's gaps and markers, its links in the colour round them", () => {
    const [, classes = ""] = /class="contents ([^"]*)"/.exec(drawn({ blurb: true })) ?? [];
    const lists = (all: string) => all.split(" ").filter((name) => !/_a[\]:]|text-body/.test(name));

    expect(lists(classes.replaceAll("&amp;", "&"))).toEqual(lists(BODY_TEXT_CLASSES));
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
