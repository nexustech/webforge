import { eachNode, type NodeDoc, type SharedSectionId } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { createCommandApi } from "./api.js";
import { app, home, setup } from "./api.test-helper.js";

// A Carousel's slides are customers' words in its Testimonials layout, so an AI that writes them
// there, or shows words already on them that way, has them marked as examples (#3142).

const SHARED = "shared-words" as SharedSectionId;
const STARTER = CATALOGUE.CarouselSlide?.defaults.text;
const slide = (id: string, props: object = {}) =>
  testNode("CarouselSlide", id, { text: "Fresh every day", name: "", rating: "none", ...props });
const carousel = (id: string, variant: string, slides: NodeDoc[]) =>
  testNode("Carousel", id, { variant, slides });

/** A page with a Carousel of pictures and one of testimonials, and a shared one of pictures. */
function carousels() {
  const { history, host } = setup(true, (site) => {
    site.pages[site.homePageId]?.doc.content.push(
      carousel("pictures", "images", [
        slide("one"),
        slide("two", { name: "Ann" }),
        slide("new", { text: STARTER }),
      ]),
      carousel("words", "testimonials", [slide("said", { text: "Lovely", name: "Bob" })]),
    );
    site.sharedSections[SHARED] = {
      id: SHARED,
      name: "Words",
      section: carousel("shared", "images", [slide("apart")]),
    };
  });
  const api = createCommandApi(host);
  const location = home(history);
  const inShared = { kind: "shared" as const, sharedSectionId: SHARED };
  const marks = () => {
    const site = history.document.getState();
    const nodes = [
      ...(site.pages[site.homePageId]?.doc.content ?? []),
      ...Object.values(site.sharedSections).flatMap((each) =>
        each === undefined ? [] : [each.section],
      ),
    ];
    return Object.fromEntries(
      [...eachNode(nodes)].flatMap(({ node: { props } }) =>
        props.examples === undefined ? [] : [[props.id, Object.keys(props.examples)]],
      ),
    );
  };
  const layout = (nodeId: string, variant: string, where: object = location) => ({
    location: where,
    nodeId,
    values: { variant },
  });
  return { history, api, location, inShared, marks, layout };
}

describe("a Carousel an AI gives its Testimonials layout (#3142)", () => {
  it("has its slides' words and names marked, in the same step, and the app told once", async () => {
    const { api, marks, layout, history } = carousels();
    const done = await api.run("updateFields", layout("pictures", "testimonials"), app);
    // Not an empty name, nor the starter text, which only asks for words.
    expect(marks()).toEqual({ one: ["text"], two: ["text", "name"] });
    expect(JSON.stringify(done).match(/shown as customers' words/g)).toHaveLength(1);
    expect(JSON.stringify(done)).toContain("tell the person to check them");
    history.undo();
    expect(marks()).toEqual({});
  });

  it("marks nothing for the layout it has, sent back, or for another", async () => {
    const { api, marks, layout } = carousels();
    const same = await api.run("updateFields", layout("words", "testimonials"), app);
    const other = await api.run("updateFields", layout("pictures", "logos"), app);
    expect(marks()).toEqual({});
    expect(JSON.stringify([same, other])).not.toContain("customers' words");
  });

  it("marks those of a shared section's alike", async () => {
    const { api, marks, layout, inShared } = carousels();
    await api.run("updateFields", layout("shared", "testimonials", inShared), app);
    expect(marks()).toEqual({ apart: ["text"] });
    const values = { text: "So kind" };
    const added = { location: inShared, type: "CarouselSlide", parentId: "shared", slot: "slides" };
    await api.run("addNode", { ...added, values }, app);
    expect(Object.values(marks())).toEqual([["text"], ["text"]]);
  });

  it("is one note for each Carousel of a plan, and none for a layout it puts back", async () => {
    const { api, marks, layout } = carousels();
    const plan = (...inputs: object[]) =>
      api.run(
        "plan",
        { title: "Words", commands: inputs.map((input) => ({ name: "updateFields", input })) },
        app,
      );
    const back = await plan(layout("words", "images"), layout("words", "testimonials"));
    expect(marks()).toEqual({});
    expect(JSON.stringify(back)).not.toContain("customers' words");

    const done = await plan(
      layout("pictures", "testimonials"),
      layout("pictures", "logos"),
      layout("pictures", "testimonials"),
    );
    expect(marks()).toEqual({ one: ["text"], two: ["text", "name"] });
    const note = JSON.stringify(done);
    expect(note.match(/shown as customers' words/g)).toHaveLength(1);
    expect(note.match(/element \\"pictures\\"/g)).toHaveLength(1);

    // Named once too when a slide written between has its words marked the second time.
    const again = carousels();
    const between = {
      name: "editText",
      input: { location: again.location, nodeId: "one", field: "text", text: "Our van" },
    };
    const turn = (variant: string) => ({
      name: "updateFields",
      input: again.layout("pictures", variant),
    });
    const commands = [turn("testimonials"), turn("logos"), between, turn("testimonials")];
    const twice = JSON.stringify(await again.api.run("plan", { title: "Words", commands }, app));
    expect(again.marks()).toEqual({ one: ["text"], two: ["text", "name"] });
    expect(twice.match(/element \\"pictures\\"/g)).toHaveLength(1);
  });
});

describe("a slide an AI writes in a Carousel of testimonials (#3142)", () => {
  it("is marked when a plan gives its Carousel that layout, changes it and puts it back", async () => {
    const { api, marks, layout, location } = carousels();
    const text = (nodeId: string, words: string) => ({
      name: "editText",
      input: { location, nodeId, field: "text", text: words },
    });
    const turn = { name: "updateFields", input: layout("pictures", "testimonials") };
    const commands = [
      turn,
      text("one", "So kind"),
      text("one", "Fresh every day"),
      // A customer's already, and nobody's words until somebody writes them: as they were.
      text("said", "Superb"),
      text("said", "Lovely"),
      text("new", "So good"),
      text("new", String(STARTER)),
    ];
    expect(await api.run("plan", { title: "Words", commands }, app)).toMatchObject({
      status: "done",
    });
    expect(marks()).toEqual({ one: ["text"], two: ["text", "name"] });
  });

  it("is marked as it's added, by itself or with its Carousel, and as it's rewritten", async () => {
    const { api, marks, location } = carousels();
    const values = { text: "So kind", name: "Cat" };
    const inWords = { location, type: "CarouselSlide", parentId: "words", slot: "slides", values };
    await api.run("addNode", inWords, app);
    expect(Object.values(marks())).toEqual([["text", "name"]]);

    const slides = [{ type: "CarouselSlide", values }];
    const inSection = { location, parentId: "section", slot: "content" };
    const whole = { ...inSection, type: "Carousel", values: { variant: "testimonials", slides } };
    expect(await api.run("addNode", whole, app)).toMatchObject({ status: "done" });
    expect(Object.values(marks())).toHaveLength(2);

    await api.run("editText", { location, nodeId: "said", field: "text", text: "Superb" }, app);
    expect(marks()).toMatchObject({ said: ["text"] });
    await api.run("updateFields", { location, nodeId: "said", values: { name: "Dee" } }, app);
    expect(marks()).toMatchObject({ said: ["text", "name"] });
  });

  it("isn't marked in any other layout", async () => {
    const { api, marks, location } = carousels();
    const values = { text: "Our shop", name: "Cat" };
    const inPictures = { location, type: "CarouselSlide", parentId: "pictures", slot: "slides" };
    await api.run("addNode", { ...inPictures, values }, app);
    await api.run("editText", { location, nodeId: "one", field: "text", text: "Our van" }, app);
    expect(marks()).toEqual({});
  });

  it("is marked once it's moved into one, not as it moves about in it", async () => {
    const { api, marks, location } = carousels();
    const to = { location, parentId: "words", slot: "slides", index: 0 };
    await api.run("moveNode", { ...to, nodeId: "two" }, app);
    expect(marks()).toEqual({ two: ["text", "name"] });
    await api.run("moveNode", { ...to, nodeId: "said" }, app);
    expect(marks()).toEqual({ two: ["text", "name"] });
  });
});
