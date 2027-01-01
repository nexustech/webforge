import {
  clearEditedExamples,
  clearExample,
  eachNode,
  findNode,
  type NodeDoc,
} from "@webforge/model";
import { teamComponent, testNode } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { createCommandApi } from "./api.js";
import { app, content, home, setup } from "./api.test-helper.js";
import { COMMANDS } from "./commands.js";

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

describe("a Quote an AI writes (#1533)", () => {
  const WORDS = "<p>Best bread in Leeds.</p>";

  /** What's marked on the Quote added with `values`, and what a change to it leaves marked. */
  async function withQuote(values: Readonly<Record<string, unknown>>) {
    const { api, location, history } = writing();
    const add = { location, type: "Quote", parentId: "section", slot: "content", values };
    expect(await api.run("addNode", add, app)).toMatchObject({ status: "done" });
    const props = () => findNode(content(history), ({ type }) => type === "Quote")?.props;
    const marks = () => Object.keys(props()?.examples ?? {}).toSorted();
    return {
      marks,
      write: async (next: Readonly<Record<string, unknown>>) => {
        const nodeId = props()?.id;
        await api.run("updateFields", { location, nodeId, values: next }, app);
        return marks();
      },
    };
  }

  it("is marked on each part it wrote, unflagged and with no detail in it", async () => {
    const all = await withQuote({ quote: WORDS, name: "A regular", source: "The market" });
    expect(all.marks()).toEqual(["name", "quote", "source"]);
    // The name's starter text asks for one, which Site Check lists as that.
    const words = await withQuote({ quote: WORDS });
    expect(words.marks()).toEqual(["quote"]);
    expect(await words.write({ name: "A regular" })).toEqual(["name", "quote"]);
    expect(await words.write({ name: "" })).toEqual(["quote"]);
  });

  it("isn't marked while it has its starter text, sent back or not", async () => {
    expect((await withQuote({})).marks()).toEqual([]);
    const { quote, name } = CATALOGUE.Quote?.defaults ?? {};
    const sent = await withQuote({ quote, name });
    expect(sent.marks()).toEqual([]);
    expect(await sent.write({ quote: WORDS, name })).toEqual(["quote"]);
  });

  it("is marked where it's written inside a section added with it, as testimonials there are", async () => {
    const { api, location, history } = writing();
    const add = (type: string, values: object) =>
      api.run("addNode", { location, type, parentId: null, slot: null, values }, app);
    const inColumns = { type: "Quote", values: { quote: WORDS } };
    const column = { type: "Column", values: { content: [inColumns, { type: "Quote" }] } };
    expect(
      await add("Section", { content: [{ type: "Columns", values: { columns: [column] } }] }),
    ).toMatchObject({ status: "done" });
    expect(await add("Testimonials", {})).toMatchObject({ status: "done" });

    const marked = [...eachNode(content(history))]
      .filter(({ node }) => node.type === "Quote" || node.type === "Testimonial")
      .map(({ node }) => [node.type, ...Object.keys(node.props.examples ?? {})]);
    const sample = ["Testimonial", "quote", "name", "role"];
    expect(marked).toEqual([["Quote", "quote"], ["Quote"], sample, sample, sample]);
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

  it("marks a Scrolling text's phrase with a detail nobody gave, or that the app names (#1573)", async () => {
    const added = async (examples?: string[]) => {
      const { history, host } = setup();
      const phrases = [
        { id: "a", text: "Fresh every morning" },
        { id: "b", text: "Cakes from £45" },
      ];
      const done = await createCommandApi(host).run(
        "addNode",
        {
          location: home(history),
          type: "ScrollingText",
          values: { phrases },
          ...(examples === undefined ? {} : { examples }),
        },
        app,
      );
      expect(done).toMatchObject({ status: "done" });
      return findNode(content(history), ({ type }) => type === "ScrollingText")?.props.examples;
    };
    expect(await added()).toEqual({ "phrases.b.text": true });
    expect(await added(["phrases"])).toEqual({ "phrases.a.text": true, "phrases.b.text": true });
  });
});

/** The commands on a Section holding a plan, a dish and a Buy button, and a Hero, saying nothing. */
function withPrices(edit: (content: NodeDoc[]) => void = () => undefined) {
  const { history, host } = setup(true, (doc) => {
    const top = doc.pages[doc.homePageId]?.doc.content ?? [];
    top.push(
      testNode("Pricing", "pricing", { items: [testNode("PricingPlan", "plan", { price: "" })] }),
      testNode("Menu", "menu", { items: [testNode("MenuItem", "dish", { price: "" })] }),
      testNode("Section", "shop", { content: [testNode("BuyButton", "buy", { price: "" })] }),
    );
    edit(top);
  });
  const api = createCommandApi(host);
  const location = home(history);
  const props = (id: string) => findNode(content(history), (each) => each.props.id === id)?.props;
  const marks = (id: string) => Object.keys(props(id)?.examples ?? {});
  const write = async (nodeId: string, values: object, examples?: string[]) => {
    const input = { location, nodeId, values, ...(examples === undefined ? {} : { examples }) };
    const done = await api.run("updateFields", input, app);
    expect(done.status).toBe("done");
    return done.status === "done" ? done.note : undefined;
  };
  const plan = async (...steps: readonly [string, object, string[]?][]) => {
    const commands = steps.map(([nodeId, values, examples]) => ({
      name: "updateFields",
      input: { location, nodeId, values, ...(examples === undefined ? {} : { examples }) },
    }));
    const done = await api.run("plan", { title: "Prices", commands }, app);
    expect(done.status).toBe("done");
    return done.status === "done" ? done.note : undefined;
  };
  /** As *This Is Correct* does. */
  const confirm = (id: string, ...fields: string[]) =>
    history.run("Marked as correct", (draft) => {
      const top = draft.pages[draft.homePageId]?.doc.content ?? [];
      const node = findNode(top, (each) => each.props.id === id);
      for (const field of fields) if (node !== undefined) clearExample(node.props, field);
    });
  return { history, api, location, props, marks, write, plan, confirm };
}

describe("a made-up price, whatever its currency (#3069)", () => {
  it.each(["850", "£850", "40 kr", "CHF 40", "from 4.50"])(
    "marks %s in a price field nobody gave it for, however it's written there",
    async (price) => {
      const { api, location, marks, write, history } = withPrices();
      await write("plan", { price });
      await write("dish", { price });
      await api.run("editText", { location, nodeId: "buy", field: "price", text: price }, app);
      expect([marks("plan"), marks("dish"), marks("buy")]).toEqual([
        ["price"],
        ["price"],
        ["price"],
      ]);
      const added = await api.run(
        "addNode",
        { location, type: "PricingPlan", parentId: "pricing", slot: "items", values: { price } },
        app,
      );
      const id = added.status === "done" ? added.id : undefined;
      const plan = findNode(content(history), (each) => each.props.id === id);
      expect(Object.keys(plan?.props.examples ?? {})).toEqual(["price"]);
    },
  );

  it("doesn't mark a price the site gives in another form, in a text, a table or a price field", async () => {
    const { marks, write } = withPrices((top) => {
      top.push(
        testNode("Text", "words", { text: "<p>The full service is £850. Flat white 4.50</p>" }),
        testNode("Table", "table", {
          columns: 2,
          rows: [testNode("TableRow", "row", { cell1: "Dry cut", cell2: "from £45" })],
        }),
        testNode("BuyButton", "own", { price: "£1,200" }),
      );
    });
    await write("plan", { price: "from £850.00" });
    await write("dish", { price: "£4.50" });
    await write("buy", { price: "1200 kr" });
    expect([marks("plan"), marks("dish"), marks("buy")]).toEqual([[], [], []]);
    await write("dish", { price: "£45" });
    expect(marks("dish")).toEqual([]);
  });

  it("marks a price the site has only as a bare whole number, in a text or a title", async () => {
    const { marks, write, history } = withPrices((top) => {
      top.push(
        testNode("Text", "words", { text: "<p>Boiler swaps from 850, and 60 edited photos</p>" }),
        testNode("Table", "table", {
          columns: 2,
          rows: [testNode("TableRow", "row", { cell1: "Dry cut", cell2: "45" })],
        }),
      );
    });
    history.run("Describe", (draft) => {
      const page = draft.pages[draft.homePageId];
      if (page !== undefined) page.settings.description = "Full service from 900";
    });
    await write("plan", { price: "£850" });
    await write("dish", { price: "£60" });
    await write("buy", { price: "45" });
    expect([marks("plan"), marks("dish"), marks("buy")]).toEqual([["price"], ["price"], ["price"]]);
    await write("plan", { price: "£900" });
    expect(marks("plan")).toEqual(["price"]);
  });

  it("marks a bare whole number in no other field, as before", async () => {
    const { marks, write } = withPrices();
    await write("hero", { title: "Boiler swaps from 850" });
    expect(marks("hero")).toEqual([]);
    await write("hero", { title: "Boiler swaps from £850" });
    expect(marks("hero")).toEqual(["title"]);
  });

  it("never lets what a command wrote vouch for itself: together, apart or in a plan", async () => {
    const said = { title: "A flat white is £4.50" };
    const apart = withPrices();
    await apart.write("dish", { price: "£4.50" });
    await apart.write("hero", said);
    expect([apart.marks("dish"), apart.marks("hero")]).toEqual([["price"], ["title"]]);

    const planned = withPrices();
    await planned.plan(["hero", said], ["dish", { price: "£4.50" }]);
    expect([planned.marks("dish"), planned.marks("hero")]).toEqual([["price"], ["title"]]);

    // A currency `main` didn't know, and a price with no sign, are marked in a sentence too.
    for (const price of ["40 kr", "45.50"]) {
      const next = withPrices();
      await next.write("hero", { title: `Haircuts are ${price}` });
      await next.write("plan", { price });
      expect([next.marks("hero"), next.marks("plan")], price).toEqual([["title"], ["price"]]);
    }

    // A bare whole number isn't marked in a sentence, and gives nothing there: the next command or
    // the next step of a plan.
    const separate = withPrices();
    await separate.write("hero", { title: "Boiler swaps from 850" });
    await separate.write("plan", { price: "£850" });
    expect([separate.marks("hero"), separate.marks("plan")]).toEqual([[], ["price"]]);
    const bare = withPrices();
    await bare.plan(["hero", { title: "Boiler swaps from 850" }], ["plan", { price: "850" }]);
    expect(bare.marks("plan")).toEqual(["price"]);
  });

  it("compares every other detail of a plan with the site as its steps leave it, as before", async () => {
    const { plan, marks, history } = withPrices();
    history.run("Set hours", (draft) => {
      draft.settings.contact.openingHoursNote = "Open from 9am";
    });
    await plan(["hero", { title: "Ring us" }], ["dish", { description: "<p>From 9am</p>" }]);
    expect(marks("dish")).toEqual([]);
  });

  it("takes a price as given once the person says it's correct", async () => {
    const { confirm, marks, write } = withPrices();
    await write("plan", { price: "£850" });
    confirm("plan", "price");
    await write("buy", { price: "850" });
    await write("dish", { price: "£850.00" });
    expect([marks("buy"), marks("dish")]).toEqual([[], []]);
  });
});

describe("what an app sends back as it was (#3081)", () => {
  /** A Testimonials section with a rating and one review, and a heading, all confirmed or marked. */
  function reviewed(marked: boolean) {
    const mark = (...fields: string[]) =>
      marked ? { examples: Object.fromEntries(fields.map((field) => [field, true])) } : {};
    return withPrices((top) => {
      const review = {
        quote: "Lovely bread",
        name: "Rosa",
        role: "Regular",
        rating: "5",
        ...mark("quote", "name", "role", "rating"),
      };
      const said = { overallRating: "4.9", ratingLine: "from 312 reviews" };
      top.push(
        testNode("Testimonials", "reviews", {
          ...said,
          items: [testNode("Testimonial", "review", review)],
          ...mark("overallRating", "ratingLine"),
        }),
        testNode("Text", "claim", { text: "<p>Loved by our regulars</p>", ...mark("text") }),
      );
    });
  }
  const REVIEW = { quote: "Lovely bread", name: "Rosa", role: "Regular", rating: "5" };

  it.each([false, true])("keeps the state it had: marked %s", async (marked) => {
    const { api, location, marks, write } = reviewed(marked);
    const before = ["reviews", "review", "claim"].map(marks);
    await write("reviews", { overallRating: "4.9", ratingLine: "from 312 reviews" });
    await write("review", REVIEW);
    // Flagged or not.
    await write("claim", { text: "<p>Loved by our regulars</p>" });
    await write("claim", { text: "<p>Loved by our regulars</p>" }, ["text"]);
    for (const [nodeId, field, text] of [
      ["reviews", "ratingLine", "from 312 reviews"],
      ["review", "quote", REVIEW.quote],
      ["claim", "text", "<p>Loved by our regulars</p>"],
    ]) {
      const done = await api.run("editText", { location, nodeId, field, text }, app);
      expect(done.status).toBe("done");
    }
    expect(["reviews", "review", "claim"].map(marks)).toEqual(before);
    expect(before.flat().length > 0).toBe(marked);
  });

  it("marks what changed and nothing beside it", async () => {
    const { marks, write } = reviewed(false);
    await write("review", { ...REVIEW, name: "Rosa B" });
    expect(marks("review")).toEqual(["name"]);
    await write("review", { rating: "4" });
    expect(marks("review").toSorted()).toEqual(["name", "rating"]);
    await write("reviews", { overallRating: "4.8", ratingLine: "from 312 reviews" });
    expect(marks("reviews")).toEqual(["overallRating"]);
    // Taken off, or emptied: nothing left to check.
    await write("review", { rating: "none", name: "" });
    expect(marks("review")).toEqual([]);
  });

  it("marks no review inside an element whose own text changed", async () => {
    const { marks, write } = reviewed(false);
    await write("reviews", { title: "Kind words" });
    expect([marks("review"), marks("reviews")]).toEqual([[], []]);
  });

  it("tells the app of a flag that comes too late to mark anything", async () => {
    const { marks, write, plan } = reviewed(false);
    const same = { text: "<p>Loved by our regulars</p>" };
    expect(await write("claim", same)).toBeUndefined();
    expect(await write("claim", same, ["text"])).toContain('element "claim" ("text")');
    expect(await plan(["claim", same, ["text"]], ["claim", same, ["text"]])).toMatch(
      /in element "claim" \("text"\)\. /,
    );
    expect(marks("claim")).toEqual([]);
    // One that's marked already needs no word, nor does one that changed.
    expect(await reviewed(true).write("claim", same, ["text"])).toBeUndefined();
    expect(await write("claim", { text: "<p>Loved by all</p>" }, ["text"])).toBeUndefined();
    expect(marks("claim")).toEqual(["text"]);
  });

  it("gives a value a plan changes and puts back the state it had", async () => {
    const same = { text: "<p>Loved by our regulars</p>" };
    const other = { text: "<p>Fresh bread</p>" };
    const own = reviewed(false);
    await own.plan(
      ["claim", other],
      ["claim", same, ["text"]],
      ["review", { rating: "4" }],
      ["review", { rating: "5" }],
    );
    expect([own.marks("claim"), own.marks("review")]).toEqual([[], []]);
    const made = reviewed(true);
    await made.plan(["claim", other], ["claim", same]);
    expect(made.marks("claim")).toEqual(["text"]);
    // What the plan itself wrote and flagged keeps its mark when it's sent again without.
    await own.plan(
      ["claim", { text: "<p>Best in town</p>" }, ["text"]],
      ["claim", { text: "<p>Best in town</p>" }],
    );
    expect(own.marks("claim")).toEqual(["text"]);
  });

  it("judges an element a plan deletes and adds again as new", async () => {
    const { api, location, history } = reviewed(false);
    const done = await api.run(
      "plan",
      {
        title: "Again",
        commands: [
          { name: "removeNode", input: { location, nodeId: "review" } },
          {
            name: "addNode",
            input: {
              location,
              type: "Testimonial",
              parentId: "reviews",
              slot: "items",
              values: REVIEW,
            },
          },
        ],
      },
      app,
    );
    expect(done.status).toBe("done");
    const again = findNode(content(history), (each) => each.type === "Testimonial");
    expect(Object.keys(again?.props.examples ?? {}).toSorted()).toEqual([
      "name",
      "quote",
      "rating",
      "role",
    ]);
  });

  it("counts a text the element has by default as there already, as the app reads it", async () => {
    const { marks, props, write } = withPrices((top) => {
      top.push(testNode("Testimonials", "reviews", { items: [testNode("Testimonial", "bare")] }));
    });
    const quote = CATALOGUE.Testimonial?.defaults.quote;
    expect(props("bare")?.quote).toBeUndefined();
    await write("bare", { quote });
    expect(marks("bare")).toEqual([]);
    await write("bare", { quote: "Lovely bread" });
    expect(marks("bare")).toEqual(["quote"]);
  });

  it("is undone with its marks in one step", async () => {
    const { history, marks, props, write } = reviewed(false);
    await write("review", { quote: "Lovely cakes" });
    expect(marks("review")).toEqual(["quote"]);
    history.undo();
    expect([marks("review"), props("review")?.quote]).toEqual([[], "Lovely bread"]);
  });
});

describe("every way an app adds a testimonial marks it (#3081)", () => {
  it("is one of those below: only its section holds one, and only adding makes an element", () => {
    const holders = Object.entries(CATALOGUE).flatMap(([type, { fields }]) =>
      Object.values(fields).some(
        (field) => field.kind === "slot" && field.allow?.includes("Testimonial"),
      )
        ? [type]
        : [],
    );
    expect(holders).toEqual(["Testimonials"]);
    // A page is added empty, and a slot is never set: `updateFields` refuses one.
    expect(Object.keys(COMMANDS).filter((name) => /^add/.test(name))).toEqual([
      "addNode",
      "addPage",
    ]);
  });

  const review = { type: "Testimonial", values: { quote: "Lovely bread", name: "Rosa" } };
  const reviews = { type: "Testimonials", values: {} };
  it.each<[string, object]>([
    ["a section with its samples", { ...reviews, parentId: null, slot: null }],
    [
      "a section with reviews of the app's",
      { type: "Testimonials", values: { items: [review] }, parentId: null, slot: null },
    ],
    ["a review in a section that's there", { ...review, parentId: "reviews", slot: "items" }],
  ])("%s", async (_, input) => {
    for (const inPlan of [false, true]) {
      const { api, location, history } = withPrices((top) => {
        top.push(testNode("Testimonials", "reviews", { items: [] }));
      });
      const add = { location, ...input };
      const done = await (inPlan
        ? api.run("plan", { title: "Add", commands: [{ name: "addNode", input: add }] }, app)
        : api.run("addNode", add, app));
      expect(done).toMatchObject({ status: "done" });
      const added: NodeDoc[] = [];
      findNode(content(history), (each) => {
        if (each.type === "Testimonial") added.push(each);
        return false;
      });
      for (const { props } of added) {
        const texts = (["quote", "name", "role"] as const).filter(
          (field) => typeof props[field] === "string" && props[field] !== "",
        );
        expect(Object.keys(props.examples ?? {}).toSorted()).toEqual(texts.toSorted());
      }
      expect(added.length).toBeGreaterThan(0);
    }
  });
});

describe("what the person told the app that asks (#3075)", () => {
  const told = ["amount:850.00", "time:09:00", "phone:01134960001"];
  const telling = { ...app, told };
  const input = (location: object, nodeId: string, values: object) => ({
    location,
    nodeId,
    values,
  });

  it("isn't marked, and what's made up beside it is", async () => {
    const { api, location, marks } = withPrices();
    const write = (nodeId: string, values: object) =>
      api.run("updateFields", input(location, nodeId, values), telling);
    await write("hero", { title: "£850, from 9am. Ring 0113 496 0001" });
    await write("plan", { price: "from 850" });
    expect([marks("hero"), marks("plan")]).toEqual([[], []]);
    await write("hero", { title: "£850, from 9am until 6pm" });
    await write("plan", { price: "from 900" });
    expect([marks("hero"), marks("plan")]).toEqual([["title"], ["price"]]);
  });

  it("counts in every step of a plan, and never makes a testimonial or a rating real", async () => {
    const { api, location, history } = withPrices();
    const values = { quote: "Worth £850", name: "Rosa", rating: "5" };
    const items = [{ type: "Testimonial", values }];
    const commands = [
      { name: "updateFields", input: input(location, "dish", { price: "£850" }) },
      { name: "updateFields", input: input(location, "hero", { title: "From £850" }) },
      {
        name: "addNode",
        input: { location, type: "Testimonials", parentId: null, slot: null, values: { items } },
      },
    ];
    const done = await api.run("plan", { title: "Prices", commands }, telling);
    expect(done.status).toBe("done");
    const marked: string[] = [];
    findNode(content(history), ({ type, props }) => {
      if (props.examples !== undefined) {
        marked.push(`${type}: ${Object.keys(props.examples).toSorted().join(" ")}`);
      }
      return false;
    });
    expect(marked).toEqual(["Testimonial: name quote rating role"]);
  });

  it("is never remembered as the site's: the next command, told nothing, is judged without it", async () => {
    const { api, location, history, marks } = withPrices();
    const same = input(location, "hero", { title: "From £850" });
    await api.run("updateFields", same, telling);
    expect(marks("hero")).toEqual([]);
    // The very site the first was judged by, whose details are remembered.
    history.undo();
    await api.run("updateFields", same, app);
    expect(marks("hero")).toEqual(["title"]);
  });

  it("is refused in a tool's own input, where an AI app could put it", async () => {
    const { api, location } = withPrices();
    const sent = { ...input(location, "hero", { title: "From £850" }), told };
    expect((await api.run("updateFields", sent, app)).status).toBe("invalid");
  });
});
