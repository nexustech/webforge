import { clearEditedExamples, findNode, type NodeDoc } from "@webforge/model";
import { teamComponent, testNode } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { createCommandApi } from "./api.js";
import { app, content, home, setup } from "./api.test-helper.js";

/**
 * The in-app assistant and AI apps write text through these commands (#1228, WN-3): each call here
 * stands in for a model's, flagging its examples or not.
 */
function writing() {
  const { history, host } = setup();
  const api = createCommandApi(host);
  const location = home(history);
  const node = (id: string) => findNode(content(history), (each) => each.props.id === id);
  const marks = (id: string) => node(id)?.props.examples;
  return { history, api, location, node, marks };
}

describe("text an AI writes holds an example (#1228, WN-3)", () => {
  it("is marked when it holds a detail the site doesn't give, whether flagged or not", async () => {
    const { api, location, marks, history } = writing();
    const steps = history.entries().length;

    await api.run(
      "editText",
      { location, nodeId: "heading", field: "text", text: "Call 020 7946 0123 today" },
      app,
    );
    expect(marks("heading")).toEqual({ text: true });
    // In the same step as the text: undone together.
    expect(history.entries()).toHaveLength(steps + 1);
    history.undo();
    expect(marks("heading")).toBeUndefined();

    // Flagged, with no detail Webforge would know: marked as the app says.
    await api.run(
      "editText",
      { location, nodeId: "heading", field: "text", text: "Loved by our regulars", example: true },
      app,
    );
    expect(marks("heading")).toEqual({ text: true });
  });

  it("isn't marked for a detail the site gives, and a rewrite without one clears the mark", async () => {
    const { api, location, marks, history } = writing();
    history.run("Set phone", (draft) => {
      draft.settings.contact.phone = "0113 496 0000";
    });

    await api.run(
      "editText",
      { location, nodeId: "heading", field: "text", text: "Call +44 113 496 0000" },
      app,
    );
    expect(marks("heading")).toBeUndefined();

    await api.run(
      "editText",
      { location, nodeId: "heading", field: "text", text: "Open from 7am" },
      app,
    );
    expect(marks("heading")).toEqual({ text: true });
    await api.run(
      "editText",
      { location, nodeId: "heading", field: "text", text: "Fresh bread every morning" },
      app,
    );
    expect(marks("heading")).toBeUndefined();
  });

  it("never takes an example for a given fact: reworded, or repeated elsewhere (PR 1289's review)", async () => {
    const { api, location, marks } = writing();

    // Made-up hours, flagged; then reworded unflagged: still made up, still marked.
    await api.run(
      "editText",
      { location, nodeId: "heading", field: "text", text: "Open 9am–5pm", example: true },
      app,
    );
    await api.run(
      "editText",
      {
        location,
        nodeId: "heading",
        field: "text",
        text: "We're open from 9am to 5pm",
      },
      app,
    );
    expect(marks("heading")).toEqual({ text: true });

    // The same hours written into another element, unflagged: marked there too.
    await api.run(
      "updateFields",
      { location, nodeId: "hero", values: { title: "Come by from 9am" } },
      app,
    );
    expect(marks("hero")).toEqual({ title: true });
  });

  it("marks the fields updateFields is told hold examples, and those that made a detail up", async () => {
    const { api, location, marks } = writing();

    const result = await api.run(
      "updateFields",
      {
        location,
        nodeId: "hero",
        values: { title: "Rolls from £2", text: "Baked by Margaret" },
        examples: ["text"],
      },
      app,
    );
    expect(result).toMatchObject({ status: "done" });
    expect(marks("hero")).toEqual({ title: true, text: true });
  });

  it("always marks a rating, a section's or a testimonial's, until it's taken off (#1532)", async () => {
    const { api, location, history } = writing();
    await api.run(
      "addNode",
      {
        location,
        type: "Testimonials",
        parentId: null,
        slot: null,
        values: { overallRating: "4.9" },
      },
      app,
    );
    const added = (type: string) => {
      const found = findNode(content(history), (each) => each.type === type);
      if (found === undefined) throw new Error(`No ${type}`);
      return found.props;
    };
    expect(added("Testimonials").examples).toMatchObject({ overallRating: true });

    const nodeId = added("Testimonial").id;
    // As it's added, a testimonial has no rating, so nothing says it has one to check.
    expect(Object.keys(added("Testimonial").examples ?? {})).not.toContain("rating");
    await api.run("updateFields", { location, nodeId, values: { rating: "5" } }, app);
    expect(added("Testimonial").examples).toMatchObject({ rating: true });
    await api.run("updateFields", { location, nodeId, values: { rating: "none" } }, app);
    expect(Object.keys(added("Testimonial").examples ?? {})).not.toContain("rating");
  });

  it("always marks the text beside a rating, which picking another rating leaves marked (#1599)", async () => {
    const { api, location, history } = writing();
    const line = "from 312 reviews";
    await api.run(
      "addNode",
      {
        location,
        type: "Testimonials",
        parentId: null,
        slot: null,
        // Not flagged, and no detail in it is shaped like a fact.
        values: { overallRating: "4.9", ratingLine: line },
      },
      app,
    );
    const said = () => {
      const found = findNode(content(history), (each) => each.type === "Testimonials");
      if (found === undefined) throw new Error("No Testimonials");
      return found.props;
    };
    expect(said().examples).toEqual({ overallRating: true, ratingLine: true });

    // As an edit of the person's own does, field by field.
    const edited = { ...said() };
    clearEditedExamples(edited, "overallRating", "4.9", "4.6");
    expect(edited.examples).toEqual({ ratingLine: true });

    const nodeId = said().id;
    await api.run("updateFields", { location, nodeId, values: { ratingLine: " " } }, app);
    expect(said().examples).toEqual({ overallRating: true });
  });

  it("always marks a testimonial, and those in a section added with them", async () => {
    const { api, location, history } = writing();

    const added = await api.run(
      "addNode",
      { location, type: "Testimonials", parentId: null, slot: null },
      app,
    );
    expect(added.status).toBe("done");
    const testimonials: NodeDoc[] = [];
    findNode(content(history), (each) => {
      if (each.type === "Testimonial") testimonials.push(each);
      return false;
    });
    expect(testimonials.length).toBeGreaterThan(0);
    for (const testimonial of testimonials) {
      expect(Object.keys(testimonial.props.examples ?? {})).toContain("quote");
    }
  });
});

describe("the texts in a list's items (#2942)", () => {
  /** The commands on a page with a Team cards of `members`, whose texts marked are `examples`. */
  function withTeam(members: readonly object[], examples?: Record<string, true>) {
    const team = teamComponent();
    const { history, host } = setup(true, (doc) => {
      doc.pages[doc.homePageId]?.doc.content.push(
        testNode(team.type, "team", { members, ...(examples === undefined ? {} : { examples }) }),
      );
    });
    host.catalogue.mockReturnValue({
      ...CATALOGUE,
      [team.type]: { ...team.descriptor, icon: "star" },
    });
    const api = createCommandApi(host);
    const props = () => content(history).find((node) => node.props.id === "team")?.props;
    const write = async (next: readonly object[], flagged?: string[]) => {
      const done = await api.run(
        "updateFields",
        {
          location: home(history),
          nodeId: "team",
          values: { members: next },
          ...(flagged === undefined ? {} : { examples: flagged }),
        },
        app,
      );
      expect(done.status).toBe("done");
      return props()?.examples;
    };
    return { write, history, props };
  }

  const rosa = { id: "rosa.1", name: "Rosa", bio: "<p>Baker</p>" };
  const tom = { id: "7", name: "Tom", bio: "<p>Cakes from £45</p>" };

  it("marks each that holds a detail nobody gave, by its item's id, in the same step", async () => {
    const { write, history } = withTeam([rosa]);
    const steps = history.entries().length;
    const priced = { ...rosa, bio: "<p>Baker, from £60</p>" };
    expect(await write([priced, { ...tom, id: "7" }])).toEqual({
      "members.rosa.1.bio": true,
      "members.7.bio": true,
    });
    expect(history.entries()).toHaveLength(steps + 1);
  });

  it("leaves what came back unchanged as it was: the person's unmarked, an example marked", async () => {
    const own = withTeam([tom]);
    expect(await own.write([tom, rosa])).toBeUndefined();
    const made = withTeam([tom, rosa], { "members.7.bio": true });
    expect(await made.write([rosa, { ...tom, name: "Thomas" }])).toEqual({ "members.7.bio": true });
  });

  it("clears the mark of a text rewritten without a detail, and of an item gone", async () => {
    const marks = { "members.7.bio": true, "members.rosa.1.bio": true } as const;
    const { write } = withTeam([tom, rosa], marks);
    expect(await write([{ ...tom, bio: "<p>Cakes</p>" }, rosa])).toEqual({
      "members.rosa.1.bio": true,
    });
    expect(await write([{ ...tom, bio: "<p>Cakes</p>" }])).toBeUndefined();
  });

  it("marks one sent back with a new id again if it's made up, and not if the person wrote it", async () => {
    const made = withTeam([tom], { "members.7.bio": true });
    expect(await made.write([{ ...tom, id: "8" }])).toEqual({ "members.8.bio": true });
    const own = withTeam([tom]);
    expect(await own.write([{ ...tom, id: "8" }])).toBeUndefined();
  });

  it("marks every text changed in a list the app names, and none it left alone", async () => {
    const { write } = withTeam([rosa]);
    expect(await write([rosa, { id: "b", name: "Ana", bio: "<p>Loved</p>" }], ["members"])).toEqual(
      {
        "members.b.name": true,
        "members.b.bio": true,
      },
    );
  });

  it("marks no empty text, as nothing could clear its mark", async () => {
    const { write } = withTeam([rosa]);
    const ana = { id: "b", name: "Ana", bio: "" };
    const ben = { id: "c", name: " ", bio: "<p></p>" };
    expect(await write([rosa, ana, ben], ["members"])).toEqual({ "members.b.name": true });
  });

  it("marks a form field's choices alike, one added with them too", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const options = [
      { id: "s", label: "Small, £45" },
      { id: "m", label: "Medium" },
    ];
    const done = await api.run(
      "addNode",
      {
        location: home(history),
        type: "Form",
        parentId: "section",
        slot: "content",
        values: { fields: [{ type: "FormField", values: { kind: "select", options } }] },
      },
      app,
    );
    expect(done).toMatchObject({ status: "done" });
    const field = findNode(content(history), ({ props }) => Array.isArray(props.options));
    expect(field?.props.examples).toEqual({ "options.s.label": true });
  });
});
