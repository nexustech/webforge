import { type NodeDoc, textOnNamesIn } from "@webforge/model";
import { expect, it } from "vitest";
import { siteLibrary } from "../catalogue/index.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import { renderNodesToHtml } from "../render-static.js";
import {
  SEE_THROUGH_BACKGROUNDS,
  SEE_THROUGH_NAMES,
  seeThroughBands,
  seeThroughSections,
} from "./see-through.js";

it("lists the Backgrounds and text colours its stories draw in, which their stylesheets are written with (#3017)", () => {
  const place = (type: string, id: string, props: Readonly<Record<string, unknown>>): NodeDoc => ({
    type,
    props: { ...siteLibrary.components[type]?.defaults, ...props, id },
  });
  const nodes = [
    ...seeThroughSections(place, "page"),
    ...seeThroughSections(place, "inverse"),
    ...seeThroughBands(place),
  ];
  const html = renderNodesToHtml(nodes, siteLibrary, EDITOR_RENDER_CONTEXT);
  const drawn = textOnNamesIn([html]);
  // The shades' are in every story's stylesheet already.
  expect([...SEE_THROUGH_NAMES].sort()).toEqual(
    drawn.filter((name) => /^(?:label-)?on-.*--over--/.test(name)).sort(),
  );
  const backgrounds = new Set(html.match(/(?<=[ "])bg-[^ "]+\/\d+!/g));
  expect([...backgrounds].sort()).toEqual([...SEE_THROUGH_BACKGROUNDS].sort());
});
