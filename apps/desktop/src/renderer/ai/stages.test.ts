import { madeUpRecord } from "@webforge/commands";
import { createHistoryManager } from "@webforge/history";
import { createSite, type SiteDoc } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { describe, expect, it, vi } from "vitest";
import type { AiResponse } from "../../shared/ipc/ai.js";
import { linksLeftBy } from "../editor/lost-links-notice.js";
import { ownDrawingsForTest, sessionWith } from "../testing/fixtures.js";
import { linkedSite } from "../testing/linked-site.js";
import { createStages } from "./stages.js";

const STAGE = "5d1c2b3a-4f5e-4d6c-8b7a-9e8f7d6c5b4a";
const NEXT = "6e2d3c4b-5a6f-4e7d-9c8b-0f9e8d7c6b5a";

/** A site with a home page holding a Section, as the window's history has it. */
function site() {
  const history = createHistoryManager<SiteDoc>({
    initial: createSite({
      name: "Rosa's Bakery",
      language: "en",
      homeTitle: "Home",
      notFoundTitle: "Not found",
      homeDoc: {
        root: { props: {} },
        content: [{ type: "Section", props: { id: "section", content: [] } }],
      },
      layout: { header: [], footer: [] },
    }),
  });
  const home = { kind: "page" as const, pageId: history.document.getState().homePageId };
  return { history, home };
}

const done = (response: AiResponse) => {
  if (response.status !== "done") throw new Error(`not done: ${response.status}`);
  return response;
};

describe("the assistant's held changes in the window (6.9e)", () => {
  it("tells the assistant of the links a held removal would leave behind (#2873)", async () => {
    const history = createHistoryManager<SiteDoc>({ initial: linkedSite() });
    const stages = createStages({
      history,
      mode: () => "design",
      published: () => false,
      checkComponent: async () => ({ status: "failed" }),
      madeUp: madeUpRecord(),
      linksLeft: linksLeftBy(ownDrawingsForTest(sessionWith(linkedSite()))),
    });
    const location = { kind: "page", pageId: history.document.getState().homePageId };
    expect(
      await stages.answer({
        kind: "command",
        name: "removeNode",
        input: { location, nodeId: "prices" },
        app: "Assistant",
        stage: STAGE,
      }),
    ).toMatchObject({ status: "done", note: expect.stringContaining("This left 6 links") });
  });

  it("runs a reply's commands on a draft that its later steps read, leaving the site alone", async () => {
    const { history, home } = site();
    const before = history.document.getState();
    const stages = createStages({
      history,
      mode: () => "design",
      published: () => false,
      checkComponent: async () => ({ status: "failed" }),
      madeUp: madeUpRecord(),
      linksLeft: () => undefined,
    });

    // A step builds on an earlier one: a Heading in the Hero the reply added.
    const hero = done(
      await stages.answer({
        kind: "command",
        name: "addNode",
        input: { location: home, type: "Hero", values: {} },
        app: "Assistant",
        stage: STAGE,
      }),
    );
    expect(hero).toMatchObject({
      label: "AI (Assistant): Added Hero",
      target: { pageId: home.pageId },
    });
    // The draft's step isn't the site's, so no entry to undo is named.
    expect(hero).not.toHaveProperty("entryId");
    const tree = done(
      await stages.answer({
        kind: "query",
        name: "pageTree",
        input: { location: home },
        stage: STAGE,
      }),
    );
    if (!("id" in hero) || hero.id === undefined) throw new Error("no id");
    expect(JSON.stringify(tree)).toContain(hero.id);

    // A change to every page asks nobody while staged: it's asked when applied.
    expect(
      await stages.answer({
        kind: "command",
        name: "setThemeTokens",
        input: { tokens: { spacing: "roomy" } },
        app: "Assistant",
        stage: STAGE,
      }),
    ).toMatchObject({ status: "done", label: "AI (Assistant): Changed the theme" });
    // A check of the theme reads the draft's (AS-6): the spacing is already roomy there.
    expect(
      await stages.answer({
        kind: "query",
        name: "checkThemeTokens",
        input: { tokens: { spacing: "roomy" } },
        stage: STAGE,
      }),
    ).toMatchObject({ status: "done", data: { changes: [] } });

    // So does the list of themes, after a switch staged like any other change (#2109).
    expect(
      await stages.answer({
        kind: "command",
        name: "switchTheme",
        input: { theme: "bistro", pairing: "elegant" },
        app: "Assistant",
        stage: STAGE,
      }),
    ).toMatchObject({ status: "done", label: "AI (Assistant): Changed theme to “Bistro”" });
    expect(
      await stages.answer({ kind: "query", name: "themeChoices", input: {}, stage: STAGE }),
    ).toMatchObject({ status: "done", data: { theme: "bistro", pairing: "elegant" } });

    // The site and its history are as they were.
    expect(history.document.getState()).toBe(before);
    expect(history.state.getState().entries).toEqual([]);
  });

  it("starts another reply's stage from the site as it is", async () => {
    const { history, home } = site();
    const stages = createStages({
      history,
      mode: () => "design",
      published: () => false,
      checkComponent: async () => ({ status: "failed" }),
      madeUp: madeUpRecord(),
      linksLeft: () => undefined,
    });
    await stages.answer({
      kind: "command",
      name: "addNode",
      input: { location: home, type: "Hero", values: {} },
      app: "Assistant",
      stage: STAGE,
    });
    const tree = done(
      await stages.answer({
        kind: "query",
        name: "pageTree",
        input: { location: home },
        stage: NEXT,
      }),
    );
    expect(JSON.stringify(tree)).not.toContain("Hero");
  });

  it("gives Site Check the current stage's draft, and none for another stage (5.18)", async () => {
    const { history, home } = site();
    const stages = createStages({
      history,
      mode: () => "design",
      published: () => false,
      checkComponent: async () => ({ status: "failed" }),
      madeUp: madeUpRecord(),
      linksLeft: () => undefined,
    });
    expect(stages.site(STAGE)).toBeUndefined();
    await stages.answer({
      kind: "command",
      name: "addNode",
      input: { location: home, type: "Hero", values: {} },
      app: "Assistant",
      stage: STAGE,
    });

    expect(JSON.stringify(stages.site(STAGE)?.pages[home.pageId])).toContain("Hero");
    expect(JSON.stringify(history.document.getState().pages[home.pageId])).not.toContain("Hero");
    expect(stages.site(NEXT)).toBeUndefined();
  });

  it("refuses in the draft what the site would refuse: Content mode, a missing element", async () => {
    const { history, home } = site();
    const stages = createStages({
      history,
      mode: () => "content",
      published: () => false,
      checkComponent: async () => ({ status: "failed" }),
      madeUp: madeUpRecord(),
      linksLeft: () => undefined,
    });
    const added = await stages.answer({
      kind: "command",
      name: "addNode",
      input: { location: home, type: "Hero", values: {} },
      app: "Assistant",
      stage: STAGE,
    });
    expect(added.status).toBe("refused");
    const edited = await stages.answer({
      kind: "command",
      name: "editText",
      input: { location: home, nodeId: "gone", field: "text", text: "Hi" },
      app: "Assistant",
      stage: STAGE,
    });
    expect(edited.status).toBe("not-found");
  });

  it("ends the check of a held reply's code when its asker gives up (#2169)", async () => {
    const { history } = site();
    const { source } = testComponent("card000000000000", { label: "Price card" });
    let given: AbortSignal | undefined;
    const stages = createStages({
      history,
      mode: () => "design",
      published: () => false,
      checkComponent: (_source, signal) => {
        given = signal;
        return new Promise(() => undefined);
      },
      madeUp: madeUpRecord(),
      linksLeft: () => undefined,
    });
    const stop = new AbortController();
    const asked = stages.answer(
      {
        kind: "command",
        name: "createComponent",
        input: { source },
        app: "Assistant",
        stage: STAGE,
      },
      stop.signal,
    );
    await vi.waitFor(() => expect(given).toBeDefined());
    stop.abort();
    expect(given?.aborted).toBe(true);
    expect(await asked).toMatchObject({ status: "refused" });
  });

  it("makes a component and places it in the draft alone, by its own type (#2169)", async () => {
    const { history, home } = site();
    const before = history.document.getState();
    const { source, contract, descriptor } = testComponent("card000000000000", {
      label: "Price card",
      place: "section",
      defaults: { text: "£30 a cut" },
    });
    const madeUp = madeUpRecord();
    const stages = createStages({
      history,
      mode: () => "design",
      published: () => false,
      checkComponent: async () => ({
        status: "passed",
        draft: { source, contract, descriptor },
        warnings: [],
      }),
      madeUp,
      linksLeft: () => undefined,
    });
    const ask = async (name: string, input: object) =>
      done(await stages.answer({ kind: "command", name, input, app: "Assistant", stage: STAGE }));
    const made = await ask("createComponent", { source });
    const { id: type } = made as { id?: string };
    expect(type).toMatch(/^custom:/);
    expect(made).not.toHaveProperty("entryId");
    const { id } = (await ask("addNode", { location: home, type, values: {} })) as { id?: string };
    const [, node] = stages.site(STAGE)?.pages[home.pageId]?.doc.content ?? [];
    expect(node).toMatchObject({
      type,
      props: { id, text: "£30 a cut", examples: { text: true } },
    });

    // Another reply's draft hasn't got it, nor the site, nor what the session knows is made up.
    expect(history.document.getState()).toBe(before);
    const [draftOwn] = Object.values(stages.site(STAGE)?.components ?? {});
    if (draftOwn === undefined) throw new Error("not in the draft");
    expect(madeUp.of(draftOwn)).toBeUndefined();
    expect(
      await stages.answer({
        kind: "command",
        name: "addNode",
        input: { location: home, type, values: {} },
        app: "Assistant",
        stage: NEXT,
      }),
    ).not.toMatchObject({ status: "done" });
  });

  it("reads and compares its own draft's code, whatever the open site has since (#3203)", async () => {
    const card = testComponent("card000000000000", { label: "Price card", place: "section" });
    const { history } = site();
    history.run("Added", (doc) => {
      doc.components[card.id] = card;
    });
    const stages = createStages({
      history,
      mode: () => "design",
      published: () => false,
      checkComponent: async (source) => ({
        status: "passed",
        draft: { source, contract: card.contract, descriptor: card.descriptor },
        warnings: [],
      }),
      madeUp: madeUpRecord(),
      linksLeft: () => undefined,
    });
    const { type } = card;
    const read = async () => {
      const held = { kind: "query", name: "componentCode", input: { type }, stage: STAGE } as const;
      const answer = done(await stages.answer(held));
      return (answer as { data: { source: string; codeVersion: string } }).data;
    };
    const change = async (source: string) => {
      const { codeVersion } = await read();
      const input = { type, codeVersion, source };
      const held = { kind: "command", name: "changeComponent", input, stage: STAGE } as const;
      return done(await stages.answer({ ...held, app: "Assistant" }));
    };
    const first = await change(`${card.source} // 1`);
    history.run("Replaced", (doc) => {
      doc.components[card.id] = { ...card, source: `${card.source} // the person's` };
    });

    expect(first).toMatchObject({ codeVersion: (await read()).codeVersion });
    expect((await read()).source).toBe(`${card.source} // 1`);
    await change(`${card.source} // 2`);
    expect(stages.site(STAGE)?.components[card.id]?.source).toBe(`${card.source} // 2`);
  });

  it("judges a held change by what the person told the assistant (#3075)", async () => {
    const { history, home } = site();
    const stages = createStages({
      history,
      mode: () => "design",
      published: () => false,
      checkComponent: async () => ({ status: "failed" }),
      madeUp: madeUpRecord(),
      linksLeft: () => undefined,
    });
    const marks = async (told?: string[]) => {
      const { id } = done(
        await stages.answer({
          kind: "command",
          name: "addNode",
          input: { location: home, type: "Hero", values: { title: "From £850" } },
          app: "Assistant",
          stage: STAGE,
          ...(told === undefined ? {} : { told }),
        }),
      ) as { id?: string };
      const draft = stages.site(STAGE);
      const nodes = draft?.pages[home.pageId]?.doc.content ?? [];
      return nodes.find((node) => node.props.id === id)?.props.examples;
    };
    // The one told nothing of it first: once written unmarked, the draft itself gives it.
    expect(await marks(["amount:900.00"])).toEqual({ title: true });
    expect(await marks(["amount:850.00"])).toBeUndefined();
  });
});
