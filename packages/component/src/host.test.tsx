import { defineCustomComponent, RichText } from "@webforge/component";
import { BODY_TEXT_CLASSES } from "@webforge/site-components/testing";
import { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RichTextValue } from "./contract.js";
import { readComponent } from "./host.js";

const definition = {
  label: "Own",
  place: "element",
  fields: { title: { kind: "text", label: "Title" } },
  defaults: { title: "Hello" },
} as const;

/** What a component's code can do without its types, as nothing checks them when it runs. */
const defineAnything = defineCustomComponent as (definition: unknown) => unknown;

describe("readComponent (#2803)", () => {
  it("gives a component's descriptor, without its render, and nothing on the component itself", () => {
    const own = defineCustomComponent({ ...definition, render: ({ title }) => title });

    expect(readComponent(own)?.descriptor).toEqual(definition);
    expect(Reflect.ownKeys(own)).toEqual([]);
    expect(Object.isFrozen(own)).toBe(true);
  });

  it("keeps what the definition says beyond the contract, for main's check to refuse", () => {
    const own = defineAnything({ ...definition, extra: 1, render: () => null });

    expect(readComponent(own)?.descriptor).toEqual({ ...definition, extra: 1 });
  });

  it("reads only what defineCustomComponent gave, with something to draw it", () => {
    const render = () => null;

    for (const exported of [
      undefined,
      null,
      "text",
      render,
      { ...definition, render },
      defineAnything(definition),
      defineAnything({ ...definition, render: "text" }),
      defineAnything(undefined),
    ]) {
      expect(readComponent(exported)).toBeUndefined();
    }
  });

  it("draws with the values it's given, as a React component, so a hook works", () => {
    const own = defineCustomComponent({
      ...definition,
      render: function Own({ title }) {
        const [shown] = useState(() => title.toUpperCase());
        return <p>{shown}</p>;
      },
    });

    const draw = readComponent(own)?.draw;
    expect(renderToStaticMarkup(draw?.({ title: "One" }))).toBe("<p>ONE</p>");
    expect(renderToStaticMarkup(draw?.({ title: "Two" }))).toBe("<p>TWO</p>");
  });
});

describe("RichText (#2803)", () => {
  it("looks as Webforge's own running text does, at the size of what it's in", () => {
    const own = defineCustomComponent({
      ...definition,
      fields: { title: { kind: "richtext", label: "Title" } },
      render: ({ title }) => <RichText value={title} />,
    });
    const html = renderToStaticMarkup(readComponent(own)?.draw({ title: "<p>Hi</p>" }));

    const [size, ...rest] = BODY_TEXT_CLASSES.split(" ");
    expect(size).toBe("text-body");
    const classes = ["contents", ...rest].join(" ").replaceAll("&", "&amp;");
    expect(html).toBe(`<div class="${classes}"><p>Hi</p></div>`);
  });

  it("refuses what isn't a rich text field's value", () => {
    expect(() => renderToStaticMarkup(<RichText value={{} as unknown as RichTextValue} />)).toThrow(
      "RichText shows the value of a richtext field only",
    );
  });
});
