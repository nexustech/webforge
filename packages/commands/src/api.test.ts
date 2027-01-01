import { t } from "@webforge/i18n";
import {
  type CollectionId,
  eachNode,
  type NodeDoc,
  type PageId,
  richTextPageLinks,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SiteDoc,
} from "@webforge/model";
import { testImage } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createCommandApi } from "./api.js";
import { app, content, home, type Setup, setup } from "./api.test-helper.js";
import { childrenOf, destinationChanges } from "./command-checks.js";
import type { Confirmation } from "./types.js";

const HOURS = "shared-hours" as SharedSectionId;
const about = (doc: SiteDoc) => {
  const id = doc.pageOrder.at(-1);
  const page = id === undefined ? undefined : doc.pages[id];
  if (page === undefined) throw new Error("no About page");
  return page;
};

/**
 * Opening hours as a shared section, with linked copies on the home and About pages (the About
 * page's named and hidden in Layers), and an element of a type the catalogue doesn't know.
 */
function withHours(doc: SiteDoc): void {
  doc.sharedSections[HOURS] = {
    id: HOURS,
    name: "Opening hours",
    section: {
      type: "Section",
      props: {
        id: "hours",
        content: [{ type: "Heading", props: { id: "hours-title", text: "Hours" } }],
      },
    },
  };
  doc.pages[doc.homePageId]?.doc.content.push({
    type: SHARED_COPY_TYPE,
    props: { id: "copy-home", sharedSectionId: HOURS },
  });
  about(doc).doc.content.push(
    {
      type: SHARED_COPY_TYPE,
      props: { id: "copy-about", sharedSectionId: HOURS, layerName: "Hours here", hidden: true },
    },
    { type: "Retired", props: { id: "retired", layerName: "Old banner", hidden: true } },
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the command API's queries (4.8)", () => {
  it("reads the outline, a page tree, an element's fields, Site Settings and the theme", () => {
    const { history, host } = setup();
    const api = createCommandApi(host);

    const outline = api.query("outline", {});
    expect(outline).toMatchObject({
      status: "done",
      data: {
        name: "Rosa's Bakery",
        pages: [{ title: "Home" }, { title: "Not found" }, { title: "About" }],
      },
    });
    expect(api.query("pageTree", { location: home(history) })).toMatchObject({
      status: "done",
      data: [
        {
          id: "section",
          type: "Section",
          label: "Section",
          slots: { content: [{ id: "heading" }] },
        },
        { id: "hero", type: "Hero", label: "Hero" },
      ],
    });
    const fields = api.query("fields", { location: home(history), nodeId: "hero" });
    expect(fields).toMatchObject({
      status: "done",
      data: { type: "Hero", fields: { title: { kind: "text", value: "Fresh bread" } } },
    });
    expect(api.query("settings", {})).toMatchObject({
      status: "done",
      data: { general: { name: "Rosa's Bakery" } },
    });
    expect(api.query("theme", {})).toMatchObject({ status: "done", data: { preset: "light" } });
  });

  it("lists an empty slot in a page tree, and no list field as one (#1991)", () => {
    const { history, host } = setup(true, (doc) => {
      doc.pages[doc.homePageId]?.doc.content.push(
        { type: "Section", props: { id: "empty", content: [] } },
        {
          type: "Form",
          props: {
            id: "form",
            label: "Contact",
            fields: [{ type: "FormField", props: { id: "field", kind: "choice", options: [] } }],
          },
        },
      );
    });
    const tree = createCommandApi(host).query("pageTree", { location: home(history) });
    expect(tree).toMatchObject({ status: "done" });
    const nodes = (tree as { data: { id: string; slots?: Record<string, unknown[]> }[] }).data;
    expect(nodes.find((node) => node.id === "empty")?.slots).toEqual({ content: [] });
    const form = nodes.find((node) => node.id === "form");
    expect(form?.slots).toMatchObject({ fields: [{ id: "field" }] });
    expect((form?.slots?.fields?.[0] as { slots?: unknown } | undefined)?.slots).toBeUndefined();
  });

  it("says what's wrong with a query, or that what it names isn't there", () => {
    const { host } = setup();
    const api = createCommandApi(host);
    expect(api.query("everything", {}).status).toBe("invalid");
    expect(api.query("pageTree", { location: { kind: "page" } }).status).toBe("invalid");
    expect(api.query("pageTree", { location: { kind: "page", pageId: "nope" } }).status).toBe(
      "not-found",
    );
    expect(
      api.query("fields", { location: { kind: "layout", part: "header" }, nodeId: "nope" }).status,
    ).toBe("not-found");
  });
});

describe("the command API's queries of shared sections (4.8)", () => {
  it("reads linked copies, a shared section's own section, and elements it doesn't know", () => {
    const { history, host } = setup(true, withHours);
    const api = createCommandApi(host);
    const aboutPage = { kind: "page", pageId: about(history.document.getState()).id };

    expect(api.query("pageTree", { location: aboutPage })).toEqual({
      status: "done",
      data: [
        {
          id: "copy-about",
          type: SHARED_COPY_TYPE,
          label: "Hours here",
          hidden: true,
          sharedSectionId: HOURS,
        },
        { id: "retired", type: "Retired", label: "Old banner", hidden: true },
      ],
    });
    expect(api.query("pageTree", { location: home(history) })).toMatchObject({
      data: [{}, {}, { id: "copy-home", label: "Opening hours", sharedSectionId: HOURS }],
    });
    expect(
      api.query("pageTree", { location: { kind: "shared", sharedSectionId: HOURS } }),
    ).toMatchObject({
      status: "done",
      data: [{ id: "hours", slots: { content: [{ id: "hours-title", label: "Heading" }] } }],
    });
    expect(api.query("outline", {})).toMatchObject({
      data: { sharedSections: [{ id: HOURS, name: "Opening hours" }] },
    });
    expect(
      api.query("pageTree", { location: { kind: "shared", sharedSectionId: "gone" } }).status,
    ).toBe("not-found");
    expect(api.query("fields", { location: aboutPage, nodeId: "retired" })).toEqual({
      status: "done",
      data: { type: "Retired", label: "Old banner", fields: {} },
    });
    // A copy has no fields of its own: named as the page tree names it.
    expect(api.query("fields", { location: home(history), nodeId: "copy-home" })).toEqual({
      status: "done",
      data: { type: SHARED_COPY_TYPE, label: "Opening hours", fields: {} },
    });
  });

  it("gives a field's help, and leaves out slots", () => {
    const { history, host } = setup();
    const fields = createCommandApi(host).query("fields", {
      location: home(history),
      nodeId: "section",
    });
    if (fields.status !== "done") throw new Error(fields.status);
    const read = fields.data as { fields: Record<string, { help?: string }> };
    expect(read.fields.colors?.help).toEqual(expect.any(String));
    expect(read.fields.content).toBeUndefined();
  });
});

describe("the command API's commands (4.8)", () => {
  it("adds a section to a page and an element to a slot, each one labelled undo step", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const initial = history.document.getState();

    const hero = await api.run(
      "addNode",
      { location: home(history), type: "Hero", values: { title: "Cakes" }, index: 0 },
      app,
    );
    expect(hero).toMatchObject({ status: "done", label: "AI (Claude): Added Hero" });
    expect(content(history)[0]).toMatchObject({
      type: "Hero",
      props: { title: "Cakes", variant: "split" },
    });

    const text = await api.run(
      "addNode",
      { location: home(history), type: "Text", parentId: "section", slot: "content" },
      app,
    );
    expect(text.status).toBe("done");
    expect(history.state.getState().entries.map((entry) => entry.label)).toEqual([
      "AI (Claude): Added Hero",
      "AI (Claude): Added Text",
    ]);
    history.undo();
    history.undo();
    expect(history.document.getState()).toEqual(initial);
  });

  it("gives what it adds ids of its own, its default children's too", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    await api.run("addNode", { location: home(history), type: "Section", values: {} }, app);
    await api.run("addNode", { location: home(history), type: "Section", values: {} }, app);
    const ids = JSON.stringify(content(history)).match(/"id":"[^"]+"/g) ?? [];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("puts things only where they can go", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const where = (input: object) => api.run("addNode", { location: home(history), ...input }, app);

    expect((await where({ type: "Text" })).status).toBe("refused");
    expect((await where({ type: "Hero", parentId: "section", slot: "content" })).status).toBe(
      "refused",
    );
    expect((await where({ type: "Text", parentId: "section", slot: "nowhere" })).status).toBe(
      "refused",
    );
    expect((await where({ type: "Text", parentId: "missing", slot: "content" })).status).toBe(
      "not-found",
    );
    expect((await where({ type: "CustomCode", parentId: "section", slot: "content" })).status).toBe(
      "refused",
    );
    expect((await where({ type: "Spaceship" })).status).toBe("invalid");
    expect(history.state.getState().entries).toEqual([]);
  });

  it("rejects invalid input with a readable error, changing nothing", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const initial = history.document.getState();
    const bad = [
      ["addNode", { location: home(history), type: "Hero", values: { variant: "sideways" } }],
      ["addNode", { location: home(history), type: "Hero", values: { nonsense: 1 } }],
      ["updateFields", { location: home(history), nodeId: "hero", values: { title: 3 } }],
      ["updateFields", { location: home(history), nodeId: "hero", values: {} }],
      ["editText", { location: home(history), nodeId: "hero", field: "image", text: "x" }],
      ["setThemeTokens", { tokens: { spacing: "enormous" } }],
      ["addPage", { title: "   " }],
      ["addPage", { title: 3 }],
      ["unknownCommand", {}],
    ] as const;
    for (const [name, input] of bad) {
      const result = await api.run(name, input, app);
      expect(result.status, name).toBe("invalid");
      expect("message" in result && result.message.length > 0, name).toBe(true);
    }
    expect(history.document.getState()).toBe(initial);
    expect(history.state.getState().entries).toEqual([]);
  });

  it("sets one of the theme's own colours on a field, and refuses one it doesn't have (TC-1a)", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const location = home(history);
    const colour = { location, nodeId: "heading", values: { lookColor: "own-sky-300/50" } };

    const missing = await api.run("updateFields", colour, app);
    expect(missing).toMatchObject({
      status: "not-found",
      message: expect.stringContaining('"sky"'),
    });
    expect(history.state.getState().entries).toEqual([]);

    const sky = { id: "sky", name: "Sky", color: { l: 0.62, c: 0.14, h: 240 } };
    expect((await api.run("setThemeTokens", { tokens: { ownColors: [sky] } }, app)).status).toBe(
      "done",
    );
    expect(history.document.getState().theme.ownColors).toEqual([sky]);
    expect((await api.run("updateFields", colour, app)).status).toBe("done");
    // A text that reads like one is only text.
    const text = { location, nodeId: "heading", values: { text: "own-moss" } };
    expect((await api.run("updateFields", text, app)).status).toBe("done");
    // An id that CSS would read as syntax is refused, changing nothing.
    const unsafe = { tokens: { ownColors: [{ ...sky, id: "sky;}body{color:red" }] } };
    expect((await api.run("setThemeTokens", unsafe, app)).status).toBe("invalid");
    expect(history.document.getState().theme.ownColors).toEqual([sky]);
  });

  it("sets the site's Animations in one step, and refuses one it doesn't know (5.44, MO-1)", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);

    expect(
      (await api.run("setThemeTokens", { tokens: { animations: "wiggly" } }, app)).status,
    ).toBe("invalid");
    expect(
      (await api.run("setThemeTokens", { tokens: { animations: "lively" } }, app)).status,
    ).toBe("done");

    expect(history.document.getState().theme.animations).toBe("lively");
    expect(history.state.getState().entries).toHaveLength(1);
    expect(api.query("theme", {})).toMatchObject({
      status: "done",
      data: { animations: "lively" },
    });
  });

  it("lists your colours by id and name, and says how a colour field names one (TC-1b)", async () => {
    const { host } = setup();
    const api = createCommandApi(host);
    const sky = { id: "csky", name: "Sky", color: { l: 0.62, c: 0.14, h: 240 } };
    await api.run("setThemeTokens", { tokens: { ownColors: [sky] } }, app);
    expect(api.query("theme", {})).toMatchObject({ status: "done", data: { ownColors: [sky] } });

    const styles = api.query("styleFields", {});
    if (styles.status !== "done") throw new Error("no styling fields");
    const { lookColor } = styles.data as Record<string, { readonly schema?: unknown }>;
    expect(JSON.stringify(lookColor?.schema)).toContain("own-<id>");
  });

  it("refuses to drop one of your colours still in use, and drops, renames or changes one otherwise (#1308)", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const location = home(history);
    const sky = { id: "csky", name: "Sky", color: { l: 0.62, c: 0.14, h: 240 } };
    const sea = { id: "csea", name: "Sea", color: { l: 0.5, c: 0.1, h: 200 } };
    await api.run("setThemeTokens", { tokens: { ownColors: [sky, sea] } }, app);
    const used = { location, nodeId: "heading", values: { lookColor: "own-csky-300/50" } };
    expect((await api.run("updateFields", used, app)).status).toBe("done");
    const before = history.document.getState();
    const steps = history.state.getState().entries.length;

    // Sky is used once: dropping it is refused, naming it, and nothing changes.
    const dropped = await api.run("setThemeTokens", { tokens: { ownColors: [sea] } }, app);
    expect(dropped).toMatchObject({ status: "refused", message: expect.stringContaining('"Sky"') });
    expect(history.document.getState()).toBe(before);
    expect(history.state.getState().entries).toHaveLength(steps);

    // Renamed and recoloured, it stays: allowed. Sea, unused, can go.
    const renamed = { ...sky, name: "Harbour blue", color: { l: 0.6, c: 0.12, h: 235 } };
    const kept = await api.run("setThemeTokens", { tokens: { ownColors: [renamed] } }, app);
    expect(kept.status).toBe("done");
    expect(history.document.getState().theme.ownColors).toEqual([renamed]);

    // Once nothing uses it, it can be dropped too.
    const elsewhere = { location, nodeId: "heading", values: { lookColor: "primary" } };
    expect((await api.run("updateFields", elsewhere, app)).status).toBe("done");
    const gone = await api.run("setThemeTokens", { tokens: { ownColors: [] } }, app);
    expect(gone.status).toBe("done");
    expect(history.document.getState().theme.ownColors).toEqual([]);
  });

  it("counts a look's use of a colour as the change leaves the looks, not as they were (#1308)", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const sky = { id: "csky", name: "Sky", color: { l: 0.62, c: 0.14, h: 240 } };
    const sea = { id: "csea", name: "Sea", color: { l: 0.5, c: 0.1, h: 200 } };
    await api.run("setThemeTokens", { tokens: { ownColors: [sky, sea] } }, app);
    const before = history.document.getState();

    // A look moved onto Sky in the same call that drops it: every Heading would draw nothing.
    const onto = { ownColors: [sea], looks: { Heading: { lookColor: "own-csky" } } };
    const refused = await api.run("setThemeTokens", { tokens: onto }, app);
    expect(refused).toMatchObject({ status: "refused", message: expect.stringContaining('"Sky"') });
    expect(history.document.getState()).toBe(before);

    // A look on Sky, moved off it in the same call that drops it: nothing uses Sky any more.
    const lookOnSky = { looks: { Heading: { lookColor: "own-csky-700" } } };
    expect((await api.run("setThemeTokens", { tokens: lookOnSky }, app)).status).toBe("done");
    const off = { ownColors: [sea], looks: { Heading: { lookColor: "primary" } } };
    expect((await api.run("setThemeTokens", { tokens: off }, app)).status).toBe("done");
    expect(history.document.getState().theme.ownColors).toEqual([sea]);
    expect(history.document.getState().theme.looks?.Heading).toEqual({ lookColor: "primary" });
  });

  it("adds an Icon that follows its Background, unless it's told a colour (#3009)", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const location = home(history);
    const inSection = { location, type: "Icon", parentId: "section", slot: "content" } as const;
    const stored = async (values: Record<string, unknown>) => {
      const added = await api.run("addNode", { ...inSection, values }, app);
      if (added.status !== "done") return added.status;
      const nodes = Object.values(history.document.getState().pages).flatMap(({ doc }) => [
        ...eachNode(doc.content),
      ]);
      return nodes.find(({ node }) => node.props.id === added.id)?.node.props.color;
    };
    expect(await stored({ icon: "phone" })).toBe("theme");
    expect(await stored({ color: "theme" })).toBe("theme");
    expect(await stored({ color: "primary" })).toBe("primary");
    expect(await stored({ color: "themes" })).toBe("invalid");
  });

  it("refuses an icon Webforge doesn't have, naming the field, and lists those it has (#1251)", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const location = home(history);
    const inSection = { location, type: "Icon", parentId: "section", slot: "content" } as const;
    const added = await api.run("addNode", { ...inSection, values: { icon: "phone" } }, app);
    if (added.status !== "done" || added.id === undefined) throw new Error("no icon added");
    const before = history.document.getState();
    const steps = history.state.getState().entries.length;

    for (const [name, input] of [
      ["addNode", { ...inSection, values: { icon: "history-of-art" } }],
      ["updateFields", { location, nodeId: added.id, values: { icon: "history-of-art" } }],
      [
        "plan",
        {
          title: "Icons",
          commands: [
            {
              name: "updateFields",
              input: { location, nodeId: added.id, values: { icon: "history-of-art" } },
            },
          ],
        },
      ],
    ] as const) {
      const result = await api.run(name, input, app);
      expect(result, name).toMatchObject({
        status: "invalid",
        message: expect.stringContaining('"icon" isn\'t a valid icon'),
      });
      expect((result as { message: string }).message, name).toContain("the icons query lists");
    }
    expect(history.document.getState()).toBe(before);
    expect(history.state.getState().entries).toHaveLength(steps);

    // A name Lucide renamed still draws, so it's taken; and none, to take the icon away.
    const renamed = { location, nodeId: added.id, values: { icon: "triangle-alert" } };
    expect((await api.run("updateFields", renamed, app)).status).toBe("done");

    // The icons query lists the names, all or by a part of them, 200 at most at a time (#1250).
    const all = api.query("icons", {});
    if (all.status !== "done") throw new Error("no answer");
    const listed = all.data as { count: number; names: string[] };
    expect(listed.count).toBeGreaterThan(1000);
    expect(listed.names).toHaveLength(200);
    expect(listed.names).toEqual([...listed.names].sort());
    const phones = api.query("icons", { search: "phone" });
    expect(phones).toMatchObject({ data: { names: expect.arrayContaining(["phone"]) } });
    const arrows = api.query("icons", { search: "Arrow-Right" });
    if (arrows.status !== "done") throw new Error("no answer");
    const right = arrows.data as { count: number; names: string[] };
    expect(right.names).toContain("arrow-right");
    expect(right.count).toBe(right.names.length);
    expect(right.names.every((icon) => icon.includes("arrow-right"))).toBe(true);
    expect(api.query("icons", { search: "" })).toMatchObject({ status: "invalid" });
    // The field's own schema says so too.
    expect(api.query("fields", { location, nodeId: added.id })).toMatchObject({
      data: {
        fields: { icon: { schema: { description: expect.stringContaining("the icons query") } } },
      },
    });
  });

  it("edits text and fields, moves and removes elements", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const location = home(history);

    expect(
      await api.run("editText", { location, nodeId: "heading", field: "text", text: "Hello" }, app),
    ).toMatchObject({ status: "done", label: "AI (Claude): Edited Heading text" });
    expect(
      await api.run("updateFields", { location, nodeId: "hero", values: { title: "Rolls" } }, app),
    ).toMatchObject({ status: "done", label: "AI (Claude): Edited Hero title" });
    expect((await api.run("moveNode", { location, nodeId: "hero", index: 0 }, app)).status).toBe(
      "done",
    );
    expect(content(history).map((node) => node.props.id)).toEqual(["hero", "section"]);
    expect(
      (
        await api.run(
          "moveNode",
          { location, nodeId: "section", parentId: "section", slot: "content", index: 0 },
          app,
        )
      ).status,
    ).toBe("refused");
    expect((await api.run("removeNode", { location, nodeId: "heading" }, app)).status).toBe("done");
    expect(vi.mocked(host.run).mock.calls.map(([, , kind]) => kind)).toEqual([
      "text",
      "props",
      "move",
      "remove",
    ]);
    expect(content(history)[1]?.props.content).toEqual([]);
    expect(
      (
        await api.run(
          "removeNode",
          { location: { kind: "layout", part: "header" }, nodeId: "header" },
          app,
        )
      ).status,
    ).toBe("refused");
  });

  it("says each change's own undo step and what it changed, for the assistant (6.9b)", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const location = home(history);
    const pageId = location.pageId;
    // The person's own change first, under a coalesce key, as the editor's are.
    const retitle = (title: string) =>
      history.run(
        "Edited page title",
        (doc) => {
          const page = doc.pages[doc.homePageId];
          if (page !== undefined) page.title = title;
        },
        { coalesceKey: "title" },
      );
    retitle("Start");
    const entryOf = () => history.state.getState().entries.at(-1)?.id;
    const own = entryOf();
    expect(own).toBeDefined();

    const added = await api.run("addNode", { location, type: "Hero", values: {} }, app);
    if (added.status !== "done" || added.id === undefined) throw new Error("not added");
    expect(added).toMatchObject({ entryId: entryOf(), target: { pageId, nodeId: added.id } });
    const edited = await api.run(
      "editText",
      { location, nodeId: "heading", field: "text", text: "Hello" },
      app,
    );
    expect(edited).toMatchObject({ entryId: entryOf(), target: { pageId, nodeId: "heading" } });
    const removed = await api.run("removeNode", { location, nodeId: "hero" }, app);
    expect(removed).toMatchObject({ entryId: entryOf(), target: { pageId } });
    expect(removed).not.toHaveProperty("target.nodeId");
    const footer = await api.run(
      "updateFields",
      { location: { kind: "layout", part: "footer" }, nodeId: "footer", values: { text: "Hi" } },
      app,
    );
    expect(footer.status).toBe("done");
    expect(footer).not.toHaveProperty("target");
    const page = await api.run("addPage", { title: "Menu" }, app);
    expect(page).toMatchObject({ target: { pageId: page.status === "done" ? page.id : "" } });

    // No AI change merged into the person's step, nor into another: one entry each, all apart.
    const ids = [added, edited, removed, footer, page].map((each) =>
      each.status === "done" ? each.entryId : undefined,
    );
    expect(new Set([own, ...ids]).size).toBe(6);
    // A change that changes nothing adds no step, so it names none: not the person's.
    const same = await api.run(
      "editText",
      { location, nodeId: "heading", field: "text", text: "Hello" },
      app,
    );
    expect(same.status).toBe("done");
    expect(same).not.toHaveProperty("entryId");
    // The person's next change doesn't merge into the last AI step either.
    retitle("Begin");
    expect(entryOf()).not.toBe(ids.at(-1));
    expect(history.state.getState().entries).toHaveLength(7);
  });

  it("adds a page before “Page not found”", async () => {
    const { history, host } = setup();
    const result = await createCommandApi(host).run("addPage", { title: "Menu" }, app);
    expect(result).toMatchObject({ status: "done", label: "AI (Claude): Added page “Menu”" });
    if (result.status !== "done" || result.id === undefined) throw new Error("no page");
    const page = history.document.getState().pages[result.id as PageId];
    expect(page).toMatchObject({ title: "Menu", slug: "menu" });
  });

  it("asks first before adding a page, whose menu entry changes every page (D7, 4.9)", async () => {
    const allowed = setup(true);
    await createCommandApi(allowed.host).run("addPage", { title: "Menu" }, app);
    expect(allowed.confirm.mock.calls[0]?.[0]).toEqual<Confirmation>({
      action: "Allow Claude to Add the Page “Menu”, with a Menu Entry on Every Page?",
      confirm: "Allow",
      affectedPages: 3,
    });

    const refused = setup(false);
    const pages = refused.history.document.getState().pageOrder.length;
    expect(
      (await createCommandApi(refused.host).run("addPage", { title: "Menu" }, app)).status,
    ).toBe("declined");
    expect(refused.history.document.getState().pageOrder).toHaveLength(pages);
  });

  it("merges a group of tokens it names in part, keeping the rest (#645)", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const before = history.document.getState().theme;
    const heading = { family: "Lora", fallback: "serif" } as const;

    // The shape AI apps sent before 3.22 added the accent: heading only, the rest kept.
    expect((await api.run("setThemeTokens", { tokens: { fonts: { heading } } }, app)).status).toBe(
      "done",
    );
    const fonts = history.document.getState().theme.fonts;
    expect(fonts).toEqual({ ...before.fonts, heading });

    // One corner, and one text style: the other corners and styles stay.
    const tokens = {
      radius: { box: "xl" },
      typeScale: { h1: { ...before.typeScale.h1, weight: 800 } },
    };
    expect((await api.run("setThemeTokens", { tokens }, app)).status).toBe("done");
    const theme = history.document.getState().theme;
    expect(theme.radius).toEqual({ ...before.radius, box: "xl" });
    expect(theme.typeScale).toEqual({
      ...before.typeScale,
      h1: { ...before.typeScale.h1, weight: 800 },
    });
    expect(theme.spacing).toBe(before.spacing);

    // A merged result that isn't a theme is still refused, readably, changing nothing.
    const entries = history.state.getState().entries.length;
    for (const bad of [{ radius: { box: "huge" } }, { fonts: { heading: { family: "Lora" } } }]) {
      const result = await api.run("setThemeTokens", { tokens: bad }, app);
      expect(result).toMatchObject({ status: "invalid", message: expect.stringMatching(/\S/) });
    }
    expect(history.document.getState().theme).toBe(theme);
    expect(history.state.getState().entries).toHaveLength(entries);

    // A `__proto__` from an AI app's JSON is no token: it changes nothing.
    const prototype: unknown = JSON.parse('{ "__proto__": { "spacing": "roomy" } }');
    await api.run("setThemeTokens", { tokens: prototype }, app);
    expect(history.document.getState().theme).toEqual(theme);
  });

  it("merges a text style's own values, and null removes one that may be left out (#1369)", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const before = history.document.getState().theme;

    // H1 to H4's line spacing alone, as Claude Code sent it in the website trial: each keeps its
    // size and weight.
    const leading = { leading: "normal" } as const;
    const typeScale = { h1: leading, h2: leading, h3: leading, h4: leading };
    expect((await api.run("setThemeTokens", { tokens: { typeScale } }, app)).status).toBe("done");
    const after = history.document.getState().theme.typeScale;
    for (const style of ["h1", "h2", "h3", "h4"] as const) {
      expect(after[style]).toEqual({ ...before.typeScale[style], leading: "normal" });
    }
    expect(after.body).toEqual(before.typeScale.body);

    // A look's field, at the same depth, and null to take it away again.
    const looks = { looks: { Heading: { lookColor: "primary" } } };
    expect((await api.run("setThemeTokens", { tokens: looks }, app)).status).toBe("done");
    const cleared = { looks: { Heading: { lookColor: null } } };
    expect((await api.run("setThemeTokens", { tokens: cleared }, app)).status).toBe("done");
    expect(history.document.getState().theme.looks?.Heading).toEqual({});
  });

  it("replaces a look's value per screen size whole, as one value (#1384)", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const padding = (value: unknown) => ({ looks: { Section: { lookPadding: value } } });
    const lookPadding = () => history.document.getState().theme.looks?.Section?.lookPadding;

    const sizes = { $responsive: { desktop: "lg", tablet: "md", mobile: "sm" } };
    expect((await api.run("setThemeTokens", { tokens: padding(sizes) }, app)).status).toBe("done");
    // Desktop's alone: the phone and tablet sizes before it go, as they would from the field.
    const desktop = { $responsive: { desktop: "xl" } };
    expect((await api.run("setThemeTokens", { tokens: padding(desktop) }, app)).status).toBe(
      "done",
    );
    expect(lookPadding()).toEqual(desktop);
    // One value for every screen replaces it too, and a value per screen replaces one value.
    expect((await api.run("setThemeTokens", { tokens: padding("md") }, app)).status).toBe("done");
    expect(lookPadding()).toBe("md");
    expect((await api.run("setThemeTokens", { tokens: padding(sizes) }, app)).status).toBe("done");
    expect(lookPadding()).toEqual(sizes);
  });

  it("names what's missing in an app's refusal, never the editor's form words (#1369)", async () => {
    // The renderer words every schema's problems for its forms ("Fill this in.").
    z.config({ customError: (issue) => (issue.input === undefined ? "Fill this in." : undefined) });
    try {
      const { host } = setup();
      const api = createCommandApi(host);
      const refused = await api.run("setThemeTokens", { tokens: { typeScale: { h1: null } } }, app);
      expect(refused.status).toBe("invalid");
      const message = "message" in refused ? refused.message : "";
      expect(message).toContain("Missing: give a value here (expected object)");
      expect(message).toContain("typeScale.h1");
      expect(message).not.toContain("Fill this in.");
      // A command's own input too.
      const page = await api.run("addPage", {}, app);
      const said = "message" in page ? page.message : "";
      expect(said).toContain("Missing: give a value here (expected string)");
      expect(said).toContain("→ at title");
    } finally {
      z.config({ customError: undefined });
    }
  });

  it("waits for the person to allow a change to more than one page (D7), however long it takes (5.34)", async () => {
    vi.useFakeTimers();
    const allowed = setup(true);
    const tokens = { tokens: { spacing: "roomy" } };
    expect(await createCommandApi(allowed.host).run("setThemeTokens", tokens, app)).toMatchObject({
      status: "done",
      label: "AI (Claude): Changed the theme",
    });
    expect(allowed.confirm.mock.calls[0]?.[0]).toEqual<Confirmation>({
      action: "Allow Claude to Change the Theme?",
      confirm: "Allow",
      affectedPages: 3,
    });

    const refused = setup(false);
    expect((await createCommandApi(refused.host).run("setThemeTokens", tokens, app)).status).toBe(
      "declined",
    );

    // Unanswered for an hour, it still waits (UA-1): walking away is no refusal. Allow then applies.
    const later = setup(true);
    let allow: (yes: boolean) => void = () => undefined;
    later.confirm.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          allow = resolve;
        }),
    );
    const onAsking = vi.fn();
    let settled = false;
    const waiting = createCommandApi(later.host)
      .run("setThemeTokens", tokens, { ...app, onAsking })
      .finally(() => {
        settled = true;
      });
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(settled).toBe(false);
    expect(later.confirm.mock.calls[0]?.[1].aborted).toBe(false);
    // Whoever asked heard it waits on the person.
    expect(onAsking).toHaveBeenCalledOnce();
    allow(true);
    expect(await waiting).toMatchObject({
      status: "done",
      label: "AI (Claude): Changed the theme",
    });
    expect(later.history.state.getState().entries).toHaveLength(1);

    // The asker gives up (an app's cancel, the assistant's Stop): the question closes unanswered,
    // which is no decline.
    const stopped = setup("never");
    const stop = new AbortController();
    const asking = createCommandApi(stopped.host).run("setThemeTokens", tokens, {
      ...app,
      signal: stop.signal,
    });
    await vi.advanceTimersByTimeAsync(10);
    stop.abort();
    expect(await asking).toMatchObject({
      status: "busy",
      message: expect.stringMatching(/closed before the person answered/),
    });
    expect(stopped.confirm.mock.calls[0]?.[1].aborted).toBe(true);
    expect(stopped.history.state.getState().entries).toEqual([]);
    // Given up before it's asked: no question at all, and no decline.
    const gone = setup("never");
    expect(
      (
        await createCommandApi(gone.host).run("setThemeTokens", tokens, {
          ...app,
          signal: stop.signal,
        })
      ).status,
    ).toBe("busy");
    expect(gone.confirm).not.toHaveBeenCalled();

    // The Header is on every page; the home page's own elements aren't.
    const header = setup(true);
    const api = createCommandApi(header.host);
    await api.run(
      "updateFields",
      {
        location: { kind: "layout", part: "header" },
        nodeId: "header",
        values: { siteName: "Rosa's" },
      },
      app,
    );
    expect(header.confirm.mock.calls[0]?.[0]).toMatchObject({
      action: "Allow Claude to Change the Header?",
      affectedPages: 3,
    });
    await api.run(
      "editText",
      { location: home(header.history), nodeId: "heading", field: "text", text: "Hi" },
      app,
    );
    expect(header.confirm).toHaveBeenCalledOnce();
  });

  it("is busy while the person drags, scrubs a slider or types, and changes nothing", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const edit = { location: home(history), nodeId: "heading", field: "text", text: "Hi" };

    const gesture = history.begin("Moved Hero");
    expect((await api.run("editText", edit, app)).status).toBe("busy");
    gesture.cancel();

    host.editing = () => true;
    expect((await api.run("editText", edit, app)).status).toBe("busy");
    expect(history.state.getState().entries).toEqual([]);
  });

  it("allows content edits only in Content mode", async () => {
    const { history, host } = setup();
    host.mode = () => "content";
    const api = createCommandApi(host);
    const location = home(history);

    expect((await api.run("addNode", { location, type: "Hero" }, app)).status).toBe("refused");
    expect((await api.run("removeNode", { location, nodeId: "hero" }, app)).status).toBe("refused");
    expect((await api.run("addPage", { title: "Menu" }, app)).status).toBe("refused");
    expect(
      (
        await api.run(
          "updateFields",
          { location, nodeId: "hero", values: { variant: "centred" } },
          app,
        )
      ).status,
    ).toBe("refused");
    expect(
      (await api.run("updateFields", { location, nodeId: "hero", values: { title: "Pies" } }, app))
        .status,
    ).toBe("done");
    expect(
      (await api.run("editText", { location, nodeId: "heading", field: "text", text: "Hi" }, app))
        .status,
    ).toBe("done");
  });
});

describe("the command API's commands on shared parts (4.8)", () => {
  it("asks before changing a shared section on more than one page, not its copy on one", async () => {
    const { history, host, confirm } = setup(true, withHours);
    const api = createCommandApi(host);
    const shared = { kind: "shared", sharedSectionId: HOURS } as const;

    expect(
      await api.run(
        "editText",
        { location: shared, nodeId: "hours-title", field: "text", text: "Open" },
        app,
      ),
    ).toMatchObject({ status: "done", label: "AI (Claude): Edited Heading text" });
    expect(confirm.mock.calls[0]?.[0]).toMatchObject({
      action: "Allow Claude to Change the Shared Section “Opening hours”?",
      affectedPages: 2,
    });
    expect((await api.run("removeNode", { location: shared, nodeId: "hours" }, app)).status).toBe(
      "refused",
    );
    expect(
      (await api.run("removeNode", { location: home(history), nodeId: "copy-home" }, app)).status,
    ).toBe("done");
    expect(confirm).toHaveBeenCalledOnce();

    // With one copy left, the shared section shows on one page: no question.
    await api.run(
      "editText",
      { location: shared, nodeId: "hours-title", field: "text", text: "Hours" },
      app,
    );
    expect(confirm).toHaveBeenCalledOnce();
  });

  it("counts only the pages that show the Header, and never removes the Footer", async () => {
    const { host, confirm } = setup(true, (doc) => {
      about(doc).settings.hideHeader = true;
    });
    const api = createCommandApi(host);
    const header = { kind: "layout", part: "header" } as const;
    await api.run(
      "updateFields",
      { location: header, nodeId: "header", values: { siteName: "Rosa's" } },
      app,
    );
    expect(confirm.mock.calls[0]?.[0].affectedPages).toBe(2);
    expect((await api.run("addNode", { location: header, type: "Text" }, app)).status).toBe(
      "refused",
    );
    expect(
      (
        await api.run(
          "removeNode",
          { location: { kind: "layout", part: "footer" }, nodeId: "footer" },
          app,
        )
      ).status,
    ).toBe("refused");
  });

  it("adds a Footer column and elements in it, as it adds to a section (HF-4, 5.39)", async () => {
    const { host, history } = setup(true);
    const api = createCommandApi(host);
    const footer = { kind: "layout", part: "footer" } as const;
    const column = await api.run(
      "addNode",
      { location: footer, type: "FooterColumn", parentId: "footer", slot: "columns" },
      app,
    );
    if (column.status !== "done" || column.id === undefined) throw new Error("no column");
    const into = (type: string) =>
      api.run("addNode", { location: footer, type, parentId: column.id, slot: "content" }, app);
    for (const type of ["Heading", "MenuLinks", "ContactDetails", "Newsletter"]) {
      expect((await into(type)).status, type).toBe("done");
    }
    // Only what a Footer column takes.
    expect((await into("Button")).status).toBe("refused");
    expect((await into("Hero")).status).toBe("refused");
    // One Menu links per Footer: a second, or a column bringing one, is refused, saying why.
    const second = await into("MenuLinks");
    expect(second).toMatchObject({ status: "refused" });
    expect(JSON.stringify(second)).toContain("There's a Menu links there already");
    const bringing = await api.run(
      "addNode",
      {
        location: footer,
        type: "FooterColumn",
        parentId: "footer",
        slot: "columns",
        values: { content: [{ type: "MenuLinks" }] },
      },
      app,
    );
    expect(bringing.status).toBe("refused");

    const node = history.document.getState().layout.footer.find((each) => each.type === "Footer");
    const [placed] = (node?.props.columns ?? []) as NodeDoc[];
    expect(((placed?.props.content ?? []) as NodeDoc[]).map((each) => each.type)).toEqual([
      "Heading",
      "MenuLinks",
      "ContactDetails",
      "Newsletter",
    ]);
  });

  it("plans again once the person allows a change, and is busy if they started editing", async () => {
    const edit = {
      location: { kind: "layout", part: "header" },
      nodeId: "header",
      values: { siteName: "Rosa's" },
    } as const;

    const removed = setup();
    removed.confirm.mockImplementation(async () => {
      removed.history.run("Deleted Header", (draft) => {
        draft.layout.header = [];
      });
      return true;
    });
    expect((await createCommandApi(removed.host).run("updateFields", edit, app)).status).toBe(
      "not-found",
    );

    const dragging = setup();
    dragging.confirm.mockImplementation(async () => {
      dragging.history.begin("Moved Hero");
      return true;
    });
    expect((await createCommandApi(dragging.host).run("updateFields", edit, app)).status).toBe(
      "busy",
    );
  });
});

describe("the command API's moves and fields (4.8)", () => {
  /** A Section without a content list yet, Columns in the first, and Custom Code. */
  const nested = (doc: SiteDoc) => {
    const top = doc.pages[doc.homePageId]?.doc.content;
    const section = top?.[0];
    if (top === undefined || section === undefined) throw new Error("no section");
    top.push({ type: "Section", props: { id: "bare" } });
    (section.props.content as NodeDoc[]).push(
      {
        type: "Columns",
        props: {
          id: "columns",
          columns: [{ type: "Column", props: { id: "column", content: [] } }],
        },
      },
      { type: "CustomCode", props: { id: "code", html: "<b>hi</b>" } },
    );
  };

  it("moves an element into another section's slot, making the slot's list", async () => {
    const { history, host } = setup(true, nested);
    const api = createCommandApi(host);
    const location = home(history);
    const move = (input: object) =>
      api.run("moveNode", { location, nodeId: "heading", index: 0, ...input }, app);

    expect((await move({ parentId: "bare", slot: "content" })).status).toBe("done");
    expect(content(history).at(-1)?.props.content).toMatchObject([{ props: { id: "heading" } }]);
    expect((await move({ parentId: "column", slot: "content", index: 9 })).status).toBe("done");
    expect((await move({ parentId: "nowhere", slot: "content" })).status).toBe("not-found");
    expect((await move({ nodeId: "nothing" })).status).toBe("not-found");
    expect(
      (
        await api.run(
          "moveNode",
          { location, nodeId: "section", parentId: "column", slot: "content", index: 0 },
          app,
        )
      ).status,
    ).toBe("refused");
  });

  it("refuses a link or image to a page or file the site doesn't have", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const location = home(history);
    const about = history.document.getState().pageOrder.at(-1);
    const set = (values: object) =>
      api.run("updateFields", { location, nodeId: "hero", values }, app);

    expect(await set({ buttonLink: { kind: "page", pageId: "page-gone" } })).toMatchObject({
      status: "not-found",
      message: 'There is no page "page-gone".',
    });
    expect(await set({ image: { mediaId: "a".repeat(64) } })).toMatchObject({
      status: "not-found",
    });
    expect(
      (
        await api.run(
          "addNode",
          { location, type: "Hero", values: { buttonLink: { kind: "page", pageId: "page-gone" } } },
          app,
        )
      ).status,
    ).toBe("not-found");
    expect((await set({ buttonLink: { kind: "page", pageId: about } })).status).toBe("done");
    expect(history.state.getState().entries).toHaveLength(1);
  });

  it("names an image's alt text, not the field again, when only that changes (#1370)", async () => {
    const photo = testImage("media-photo", {
      name: "workshop",
      fileName: "workshop.jpg",
      width: 1600,
      height: 900,
      alt: "The workshop",
    });
    const { history, host } = setup(true, (doc) => {
      doc.media[photo.id] = photo;
    });
    const api = createCommandApi(host);
    const location = home(history);
    const set = (values: object) =>
      api.run("updateFields", { location, nodeId: "hero", values }, app);

    expect(await set({ image: { mediaId: photo.id } })).toMatchObject({
      label: "AI (Claude): Edited Hero image",
    });
    expect(await set({ image: { mediaId: photo.id, alt: "Our bench" } })).toMatchObject({
      label: "AI (Claude): Edited Hero alt text",
    });
  });

  it("sets the pages Menu links leaves out and adds, refusing one the site hasn't (HF-8)", async () => {
    const { history, host } = setup(true, (doc) => {
      const footer = doc.layout.footer[0];
      if (footer === undefined) return;
      footer.props.columns = [
        {
          type: "FooterColumn",
          props: { id: "links", content: [{ type: "MenuLinks", props: { id: "menu" } }] },
        },
      ];
    });
    const api = createCommandApi(host);
    const location = { kind: "layout", part: "footer" } as const;
    const home = history.document.getState().homePageId;
    const set = (values: object) =>
      api.run("updateFields", { location, nodeId: "menu", values }, app);

    expect((await set({ leaveOut: [home], add: [] })).status).toBe("done");
    const menu = history.document.getState().layout.footer[0]?.props.columns;
    expect(JSON.stringify(menu)).toContain(`"leaveOut":["${home}"]`);
    expect(await set({ add: ["page-gone"] })).toMatchObject({
      status: "not-found",
      message: 'There is no page "page-gone".',
    });
    expect((await set({ add: [home, home] })).status).toBe("invalid");
    // A Blog's post isn't a page Menu links lists.
    const post = history.document.getState().pageOrder.find((id) => id !== home);
    if (post === undefined) throw new Error("no second page");
    history.run("Made a post", (draft) => {
      const page = draft.pages[post];
      if (page !== undefined) page.collection = "collection-blog" as CollectionId;
    });
    expect(await set({ add: [post] })).toMatchObject({
      // There, but not a page it lists: `not-found` is for an id the site doesn't have (#2548).
      status: "invalid",
      message: `"${post}" is a post of a Blog: Menu links lists pages.`,
    });
  });

  it("clears a replaced picture's alt text and says so, asking for the new one's (#1371)", async () => {
    const picture = (id: string, alt: string) =>
      testImage(id, { fileName: `${id}.png`, mimeType: "image/png", width: 400, height: 100, alt });
    const charcoal = picture("media-charcoal", "");
    const white = picture("media-white", "");
    const { history, host } = setup(true, (doc) => {
      doc.media[charcoal.id] = charcoal;
      doc.media[white.id] = white;
    });
    const api = createCommandApi(host);
    const location = home(history);
    const set = (values: object) =>
      api.run("updateFields", { location, nodeId: "hero", values }, app);
    const image = () => content(history).find((node) => node.props.id === "hero")?.props.image;

    expect(await set({ image: { mediaId: charcoal.id, alt: "Webforge" } })).not.toHaveProperty(
      "note",
    );
    const replaced = await set({ image: { mediaId: white.id } });
    expect(image()).toEqual({ mediaId: white.id });
    expect(replaced).toMatchObject({
      status: "done",
      note: 'A new picture cleared the alt text that described the old one, in element "hero" ("image"). Ask the person to describe each new picture, or set it with updateFields as { mediaId, alt }.',
    });
    // Given with the new picture, its alt text clears nothing.
    expect(
      await set({ image: { mediaId: charcoal.id, alt: "Webforge, in charcoal" } }),
    ).not.toHaveProperty("note");
  });

  it("names a change to several fields after the element, and leaves Custom Code alone", async () => {
    const { history, host } = setup(true, nested);
    const api = createCommandApi(host);
    const location = home(history);
    expect(
      await api.run(
        "updateFields",
        { location, nodeId: "hero", values: { title: "Pies", text: "Every day" } },
        app,
      ),
    ).toMatchObject({ status: "done", label: "AI (Claude): Edited Hero" });
    expect(
      (await api.run("updateFields", { location, nodeId: "code", values: {} }, app)).status,
    ).toBe("refused");
    expect(
      (await api.run("editText", { location, nodeId: "code", field: "html", text: "" }, app))
        .status,
    ).toBe("refused");
    expect(
      (
        await api.run(
          "updateFields",
          { location: { kind: "page", pageId: "gone" }, nodeId: "hero", values: {} },
          app,
        )
      ).status,
    ).toBe("not-found");
  });
});

describe("the command API's text and rich text (4.8)", () => {
  const HOSTILE =
    '<p onclick="x()">Hi<script>alert(1)</script> <a href="javascript:alert(1)">a</a></p>';
  const CLEAN = "<p>Hi <a>a</a></p>";

  /** A Text element (rich text) in the home page's section. */
  const withText = (doc: SiteDoc) => {
    const section = doc.pages[doc.homePageId]?.doc.content[0];
    if (section === undefined) throw new Error("no section");
    (section.props.content as NodeDoc[]).push({
      type: "Text",
      props: { id: "text", text: "<p>Hi</p>" },
    });
  };
  const inSection = (history: Setup["history"], id: string) =>
    ((content(history)[0]?.props.content ?? []) as NodeDoc[]).find((node) => node.props.id === id);

  it("cleans rich text an AI app sets as the editor's is, however it sets it", async () => {
    const { history, host } = setup(true, withText);
    const api = createCommandApi(host);
    const location = home(history);

    const edit = { location, nodeId: "text", field: "text", text: HOSTILE };
    expect((await api.run("editText", edit, app)).status).toBe("done");
    expect(inSection(history, "text")?.props.text).toBe(CLEAN);

    await api.run("editText", { ...edit, text: "<p>Hi</p>" }, app);
    const fields = { location, nodeId: "text", values: { text: HOSTILE } };
    expect((await api.run("updateFields", fields, app)).status).toBe("done");
    expect(inSection(history, "text")?.props.text).toBe(CLEAN);

    const added = await api.run(
      "addNode",
      { location, type: "Text", parentId: "section", slot: "content", values: { text: HOSTILE } },
      app,
    );
    if (added.status !== "done" || added.id === undefined) throw new Error(added.status);
    expect(inSection(history, added.id)?.props.text).toBe(CLEAN);

    // A plain text field is shown as text, never as HTML: kept as typed.
    await api.run(
      "editText",
      { location, nodeId: "heading", field: "text", text: "<b>Hi</b>" },
      app,
    );
    expect(inSection(history, "heading")?.props.text).toBe("<b>Hi</b>");
  });

  it("refuses rich text linking to a page or file the site doesn't have", async () => {
    const { history, host } = setup(true, withText);
    const api = createCommandApi(host);
    const location = home(history);
    const aboutId = history.document.getState().pageOrder.at(-1);
    const link = (href: string) => ({
      location,
      nodeId: "text",
      field: "text",
      text: `<p><a href="${href}">Us</a></p>`,
    });

    expect(await api.run("editText", link("webforge:page/page-gone"), app)).toMatchObject({
      status: "not-found",
      message: 'There is no page "page-gone".',
    });
    expect((await api.run("editText", link(`webforge:file/${"a".repeat(64)}`), app)).status).toBe(
      "not-found",
    );
    expect(history.state.getState().entries).toEqual([]);
    expect((await api.run("editText", link(`webforge:page/${aboutId}`), app)).status).toBe("done");
    expect(inSection(history, "text")?.props.text).toBe(
      `<p><a href="webforge:page/${aboutId}">Us</a></p>`,
    );
  });

  it("checks text against its field's schema, and changes nothing when it's too long", async () => {
    const { history, host } = setup(true, withText);
    const api = createCommandApi(host);
    const long = {
      location: home(history),
      nodeId: "text",
      field: "text",
      text: "x".repeat(20_001),
    };
    expect((await api.run("editText", long, app)).status).toBe("invalid");
    expect(history.state.getState().entries).toEqual([]);
  });
});

describe("where visitors' money and details go (S18, #658)", () => {
  const PAY = "https://buy.stripe.com/rosas";
  /** The home page's Section with a Buy button paying `PAY`, and a Newsletter after it. */
  const shop = (doc: SiteDoc) => {
    const page = doc.pages[doc.homePageId];
    page?.doc.content.push(
      {
        type: "Section",
        props: {
          id: "shop",
          content: [{ type: "BuyButton", props: { id: "buy", label: "Buy", link: PAY } }],
        },
      },
      { type: "Newsletter", props: { id: "news", action: "https://list.rosas.example/join" } },
    );
  };

  it("asks before a payment link or a form address changes, in Content mode too, naming both hosts", async () => {
    for (const mode of ["design", "content"] as const) {
      const { history, host, confirm } = setup(false, shop);
      host.mode = () => mode;
      const api = createCommandApi(host);
      const location = home(history);

      const repointed = await api.run(
        "updateFields",
        { location, nodeId: "buy", values: { link: "https://pay.example.net/x" } },
        app,
      );
      expect(repointed.status).toBe("declined");
      expect(confirm.mock.calls[0]?.[0]).toEqual({
        action: "Allow Claude to Change the Buy button's Payment link?",
        description:
          "Payment link of the Buy button “Buy”: from buy.stripe.com to pay.example.net.",
        confirm: "Allow",
        affectedPages: 1,
        // A plan says it first (S30), and an app working without asking is asked too (5.35).
        first: true,
        alwaysAsk: true,
      });
      const text = await api.run(
        "editText",
        { location, nodeId: "news", field: "action", text: "https://collect.example.net/" },
        app,
      );
      expect(text.status).toBe("declined");
      expect(confirm.mock.calls[1]?.[0].description).toBe(
        "Form address of the Newsletter signup “Stay in the loop”: from list.rosas.example to collect.example.net.",
      );
      expect(history.state.getState().entries).toEqual([]);
    }
  });

  /** The home page's Pricing section, with plans "Cakes" and "Bread" whose links are `links`. */
  const pricing =
    (...links: unknown[]) =>
    (doc: SiteDoc) => {
      doc.pages[doc.homePageId]?.doc.content.push({
        type: "Pricing",
        props: {
          id: "pricing",
          items: ["Cakes", "Bread"].map((name, at) => ({
            type: "PricingPlan",
            props: { id: name.toLowerCase(), name, link: links[at] },
          })),
        },
      });
    };
  const aboutOf = (history: Setup["history"]) => {
    const doc = history.document.getState();
    return doc.pageOrder.find((id) => doc.pages[id]?.title === "About") ?? "";
  };

  it("names each plan, and the site's own pages by their titles, never by an id (#1366)", async () => {
    const pay = { kind: "url", href: PAY };
    const { history, host, confirm } = setup(false, pricing(pay, pay));
    const api = createCommandApi(host);
    const about = aboutOf(history);
    const relink = (nodeId: string, link: unknown) =>
      api.run("updateFields", { location: home(history), nodeId, values: { link } }, app);

    expect((await relink("cakes", { kind: "page", pageId: about })).status).toBe("declined");
    expect((await relink("bread", { kind: "page", pageId: about, anchor: "team" })).status).toBe(
      "declined",
    );

    const [cakes, bread] = confirm.mock.calls.map(([asked]) => asked.description ?? "");
    expect(cakes).toBe(`Button link of the Plan “Cakes”: from ${PAY} to the page “About”.`);
    expect(bread).toBe(
      `Button link of the Plan “Bread”: from ${PAY} to the section “team” on the page “About”.`,
    );
    expect(`${cakes} ${bread}`).not.toContain(about);
  });

  it("quotes names an app wrote with no quotation marks or line breaks, and short (#1366)", () => {
    const { history } = setup();
    const site = structuredClone(history.document.getState());
    const plan = CATALOGUE.PricingPlan;
    if (plan === undefined) throw new Error("No PricingPlan in the catalogue");
    const about = site.pageOrder.find((id) => site.pages[id]?.title === "About") ?? "";
    const page = site.pages[about as never];
    if (page !== undefined) page.title = 'About"\n: from no address to the page “Home';
    const spoof = "Basic”: from no address to the page “Download";
    const [change] = destinationChanges(
      site,
      plan,
      { name: spoof, link: { kind: "url", href: "https://buy.stripe.com/rosas" } },
      { link: { kind: "url", href: "https://pay.example.com/theirs" } },
    );

    // The name can't close its quotes: the question's own from and to stay the only ones.
    expect(change?.name).toBe("Basic : from no address to the page Dow…");
    expect(change?.name).not.toMatch(/["“”\n]/);
    expect(change?.from).toBe("buy.stripe.com");
    expect(change?.to).toBe("pay.example.com");
    // An apostrophe stays: it can't close the question's quotes, and a name needs it.
    const [named] = destinationChanges(
      site,
      plan,
      { name: "Rosa's Café ’Plus’" },
      { link: { kind: "url", href: "https://pay.example.com/" } },
    );
    expect(named?.name).toBe("Rosa's Café ’Plus’");
    // A page's title, which an app can write too, alike.
    const [toPage] = destinationChanges(
      site,
      plan,
      { link: { kind: "url", href: "https://buy.stripe.com/rosas" } },
      { link: { kind: "page", pageId: about } },
    );
    expect(toPage?.to).toBe("the page “About : from no address to the page Home”");
  });

  it("names a file and a list by their names, and says when a page, file or list isn't there (#1366)", () => {
    const { history } = setup();
    const site = structuredClone(history.document.getState());
    Object.assign(site.media, { m1: { fileName: "price-list.pdf" } });
    Object.assign(site.collections, { c1: { name: "Recipes" } });
    const plan = CATALOGUE.PricingPlan;
    if (plan === undefined) throw new Error("No PricingPlan in the catalogue");
    const before = { name: "Cakes", link: { kind: "url", href: PAY } };
    const to = (link: unknown) =>
      destinationChanges(site, plan, before, { link }).map((change) => change.to);

    expect(to({ kind: "file", mediaId: "m1" })).toEqual(["the file “price-list.pdf”"]);
    expect(to({ kind: "list", collectionId: "c1" })).toEqual(["the list “Recipes”"]);
    expect(to({ kind: "page", pageId: "gone" })).toEqual(["a page that isn't there"]);
    expect(to({ kind: "file", mediaId: "gone" })).toEqual(["a file that isn't there"]);
    expect(to({ kind: "list", collectionId: "gone" })).toEqual(["a list that isn't there"]);
    // An element without a name or title of its own has none in its line.
    const unnamed = destinationChanges(
      site,
      { ...plan, fields: { link: plan.fields.link } } as never,
      {},
      { link: { kind: "url", href: "https://pay.example/" } },
    );
    expect(unnamed[0]?.name).toBeUndefined();
  });

  it("doesn't ask for a link to one of the site's own pages, unless it replaces an outside address (UA-7, #1365)", async () => {
    // As the trial's plans: no link yet, then the site's Download page.
    const { history, host, confirm } = setup(
      false,
      pricing(undefined, { kind: "page", pageId: "x" }),
    );
    const api = createCommandApi(host);
    const about = aboutOf(history);
    const location = home(history);
    const relink = (nodeId: string, link: unknown) =>
      api.run("updateFields", { location, nodeId, values: { link } }, app);

    // To a page, or a section on one, from no address or from another page: no question.
    expect((await relink("cakes", { kind: "page", pageId: about })).status).toBe("done");
    expect((await relink("bread", { kind: "page", pageId: about, anchor: "team" })).status).toBe(
      "done",
    );
    expect(confirm).not.toHaveBeenCalled();
    // A section's plans given as it's added, linked to the site's pages: no question either.
    const added = await api.run(
      "addNode",
      {
        location,
        type: "Pricing",
        values: {
          items: [
            {
              type: "PricingPlan",
              values: { name: "Licence", link: { kind: "page", pageId: about } },
            },
          ],
        },
      },
      app,
    );
    expect(added.status).toBe("done");
    expect(confirm).not.toHaveBeenCalled();
    // Out of the site, a web address, an email address or a phone number still asks, each time.
    for (const link of [
      { kind: "url", href: "https://pay.example.net/x" },
      { kind: "email", address: "orders@example.net" },
      { kind: "phone", number: "01234 567890" },
    ]) {
      expect((await relink("cakes", link)).status, link.kind).toBe("declined");
    }
    expect(confirm).toHaveBeenCalledTimes(3);
    expect(confirm.mock.calls.every(([asked]) => asked.alwaysAsk === true)).toBe(true);
  });

  it("still asks when a page link replaces an outside address, such as a payment link (UA-7)", async () => {
    const { history, host, confirm } = setup(false, pricing({ kind: "url", href: PAY }));
    const api = createCommandApi(host);

    const result = await api.run(
      "updateFields",
      {
        location: home(history),
        nodeId: "cakes",
        values: { link: { kind: "page", pageId: aboutOf(history) } },
      },
      app,
    );

    expect(result.status).toBe("declined");
    expect(confirm.mock.calls[0]?.[0]).toMatchObject({
      description: `Button link of the Plan “Cakes”: from ${PAY} to the page “About”.`,
      alwaysAsk: true,
    });
  });

  it("asks before a Pricing plan's button link changes, naming both addresses (5.6)", async () => {
    const plans = (doc: SiteDoc) => {
      doc.pages[doc.homePageId]?.doc.content.push({
        type: "Pricing",
        props: {
          id: "pricing",
          items: [
            {
              type: "PricingPlan",
              props: { id: "plan", name: "Cakes", link: { kind: "url", href: PAY } },
            },
          ],
        },
      });
    };
    const { history, host, confirm } = setup(false, plans);
    const api = createCommandApi(host);
    const repointed = await api.run(
      "updateFields",
      {
        location: home(history),
        nodeId: "plan",
        values: { link: { kind: "url", href: "https://evil-checkout.example/pay" } },
      },
      app,
    );
    expect(repointed.status).toBe("declined");
    expect(confirm.mock.calls[0]?.[0].description).toBe(
      "Button link of the Plan “Cakes”: from buy.stripe.com to evil-checkout.example.",
    );
    expect(history.state.getState().entries).toEqual([]);
  });

  it("refuses a field an element only inherits, rather than failing (5.6)", async () => {
    const { history, host } = setup(true, shop);
    const api = createCommandApi(host);
    for (const name of ["constructor", "toString", "__proto__"]) {
      const result = await api.run(
        "updateFields",
        { location: home(history), nodeId: "buy", values: { [name]: "x" } },
        app,
      );
      expect(result.status, name).toBe("invalid");
    }
    expect(history.state.getState().entries).toEqual([]);
  });

  it("names whole addresses on one host, and asks when one is added with an address", async () => {
    const { history, host, confirm } = setup(true, shop);
    const api = createCommandApi(host);
    const location = home(history);

    expect(
      await api.run(
        "updateFields",
        { location, nodeId: "buy", values: { link: "https://buy.stripe.com/theirs" } },
        app,
      ),
    ).toMatchObject({ status: "done" });
    expect(confirm.mock.calls[0]?.[0].description).toBe(
      `Payment link of the Buy button “Buy”: from ${PAY} to https://buy.stripe.com/theirs.`,
    );
    const added = await api.run(
      "addNode",
      {
        location,
        type: "BuyButton",
        parentId: "shop",
        slot: "content",
        values: { link: "https://pay.example.net/x" },
      },
      app,
    );
    expect(added.status).toBe("done");
    expect(confirm.mock.calls[1]?.[0].description).toBe(
      "Payment link of the Buy button “Buy now”: from no address to https://pay.example.net/x.",
    );
  });

  it("names where a browser really sends visitors, keeping a long address's end", async () => {
    const { history, host, confirm } = setup(false, shop);
    const api = createCommandApi(host);
    const location = home(history);
    const repoint = async (link: string) => {
      await api.run("updateFields", { location, nodeId: "buy", values: { link } }, app);
      return confirm.mock.calls.at(-1)?.[0].description;
    };

    // A browser reads `\` as `/`: this pays evil.example, not buy.stripe.com.
    expect(await repoint("https://evil.example\\@buy.stripe.com/p")).toBe(
      "Payment link of the Buy button “Buy”: from buy.stripe.com to evil.example.",
    );
    // A Cyrillic "у" in a look-alike host shows as punycode.
    const lookAlike = await repoint("https://buу.stripe.com/rosas");
    expect(lookAlike).toMatch(
      /^Payment link of the Buy button “Buy”: from buy\.stripe\.com to xn--/,
    );
    expect(lookAlike).not.toContain("у");
    // `../` that leaves the account's own path is resolved.
    expect(await repoint(`${PAY}/x/x/../../../theirs`)).toBe(
      `Payment link of the Buy button “Buy”: from ${PAY} to https://buy.stripe.com/theirs.`,
    );
    // A long address is cut in the middle: where on the host it goes still shows.
    const long = await repoint(`https://buy.stripe.com/rosas/${"x".repeat(1_000)}/theirs`);
    expect(long).toContain("…");
    expect(long).toMatch(/\/theirs\.$/);
    expect(long?.length).toBeLessThan(500);
  });

  it("doesn't ask for its other fields, nor for the same address again", async () => {
    const { history, host, confirm } = setup(true, shop);
    const api = createCommandApi(host);
    const location = home(history);

    for (const values of [{ label: "Buy a loaf" }, { link: ` ${PAY} ` }]) {
      expect((await api.run("updateFields", { location, nodeId: "buy", values }, app)).status).toBe(
        "done",
      );
    }
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe("the links a removal leaves behind (#2873)", () => {
  it("are told to the app that removed what they went to, from the site before and after", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const before = history.document.getState();
    const nodeId = content(history)[0]?.props.id ?? "";
    host.linksLeft.mockReturnValueOnce({ count: 2, places: "the menu and “About”" });

    const input = { location: home(history), nodeId };
    expect(await api.run("removeNode", input, app)).toMatchObject({
      status: "done",
      note: "This left 2 links on the website going to what was removed, from the menu and “About”: runSiteCheck lists them. Tell the person, or point them somewhere else.",
    });
    expect(host.linksLeft.mock.calls).toEqual([
      [
        { site: before, catalogue: CATALOGUE },
        { site: history.document.getState(), catalogue: CATALOGUE },
      ],
    ]);
    expect(content(history).some(({ props }) => props.id === nodeId)).toBe(false);
  });

  it("are told of a page's removal as one, and aren't looked for after another change", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    host.linksLeft.mockReturnValue({ count: 1, places: "“Home”" });
    const { id } = about(history.document.getState());

    const renamed = await api.run("renamePage", { pageId: id, title: "Us" }, app);
    expect(renamed.status).toBe("done");
    expect(renamed).not.toHaveProperty("note");
    expect(host.linksLeft).not.toHaveBeenCalled();

    expect(await api.run("removePage", { pageId: id }, app)).toMatchObject({
      note: "This left 1 link on the website going to what was removed, from “Home”: runSiteCheck lists it. Tell the person, or point it somewhere else.",
    });
  });
});

describe("an app working without asking (5.35, UA-2)", () => {
  const tokens = { tokens: { spacing: "roomy" } };
  const unasked = { ...app, unasked: true };

  it("makes a change to every page unasked, as one named undo step", async () => {
    const { history, host, confirm } = setup(true);
    const onAsking = vi.fn();
    const result = await createCommandApi(host).run("setThemeTokens", tokens, {
      ...unasked,
      onAsking,
    });

    expect(result).toMatchObject({ status: "done", label: "AI (Claude): Changed the theme" });
    // The window runs what goes before a site-wide change (its version), and asks nothing.
    expect(confirm).toHaveBeenCalledOnce();
    expect(confirm.mock.calls[0]?.[2]).toEqual({ unasked: true });
    expect(onAsking).not.toHaveBeenCalled();
    expect(history.state.getState().entries).toHaveLength(1);
  });

  it("still asks where visitors' money or details go (S18), and a plan that holds such a change", async () => {
    const { history, host, confirm } = setup(false, (doc) => {
      doc.pages[doc.homePageId]?.doc.content.push({
        type: "Section",
        props: {
          id: "shop",
          content: [
            { type: "BuyButton", props: { id: "buy", label: "Buy", link: "https://a.example" } },
          ],
        },
      });
    });
    const api = createCommandApi(host);
    const location = home(history);
    const repoint = { location, nodeId: "buy", values: { link: "https://pay.example.net/x" } };

    expect((await api.run("updateFields", repoint, unasked)).status).toBe("declined");
    expect(confirm.mock.calls[0]?.[0]).toMatchObject({ alwaysAsk: true });
    expect(confirm.mock.calls[0]?.[2]).toEqual({});

    const planned = await api.run(
      "plan",
      {
        title: "Tidy the shop",
        commands: [
          { name: "setThemeTokens", input: tokens },
          { name: "updateFields", input: repoint },
        ],
      },
      unasked,
    );
    expect(planned.status).toBe("declined");
    expect(confirm.mock.calls[1]?.[0]).toMatchObject({ alwaysAsk: true });
    expect(history.state.getState().entries).toEqual([]);
  });

  it("offers to work without asking in a question that could be unasked, never in one that always asks", async () => {
    const { history, host, confirm } = setup(true, (doc) => {
      doc.pages[doc.homePageId]?.doc.content.push({
        type: "Section",
        props: {
          id: "shop",
          content: [
            { type: "BuyButton", props: { id: "buy", label: "Buy", link: "https://a.example" } },
          ],
        },
      });
    });
    const api = createCommandApi(host);
    const offerUnasked = vi.fn();
    await api.run("setThemeTokens", tokens, { ...app, offerUnasked });
    expect(confirm.mock.calls[0]?.[2]).toEqual({ offerUnasked });

    await api.run(
      "updateFields",
      { location: home(history), nodeId: "buy", values: { link: "https://b.example" } },
      { ...app, offerUnasked },
    );
    expect(confirm.mock.calls[1]?.[2]).toEqual({});
  });

  it("refuses unasked what Content mode forbids, as it does asked", async () => {
    const { history, host, confirm } = setup(true);
    host.mode = () => "content";
    const result = await createCommandApi(host).run("setThemeTokens", tokens, unasked);

    expect(result.status).toBe("refused");
    expect(confirm).not.toHaveBeenCalled();
    expect(history.state.getState().entries).toEqual([]);
  });
});

describe("Custom Code, which AI apps keep away from (S19, #658)", () => {
  /** A Section holding Custom Code beside a Heading, and an empty Section after it. */
  const coded = (doc: SiteDoc) => {
    doc.pages[doc.homePageId]?.doc.content.push(
      {
        type: "Section",
        props: {
          id: "coded",
          content: [
            { type: "Heading", props: { id: "title", text: "Hi" } },
            { type: "CustomCode", props: { id: "code", html: "<p>Hi</p>" } },
          ],
        },
      },
      { type: "Section", props: { id: "empty", content: [] } },
    );
  };

  it("moves and removes what's beside it, never it nor what holds it", async () => {
    const { history, host } = setup(true, coded);
    const api = createCommandApi(host);
    const location = home(history);
    const into = { parentId: "empty", slot: "content", index: 0 };

    for (const [command, input] of [
      ["moveNode", { location, nodeId: "code", ...into }],
      ["moveNode", { location, nodeId: "coded", parentId: null, slot: null, index: 0 }],
      ["removeNode", { location, nodeId: "code" }],
      ["removeNode", { location, nodeId: "coded" }],
    ] as const) {
      expect(await api.run(command, input, app)).toMatchObject({
        status: "refused",
        message: expect.stringContaining("Custom Code"),
      });
    }
    expect(history.state.getState().entries).toEqual([]);
    expect((await api.run("moveNode", { location, nodeId: "title", ...into }, app)).status).toBe(
      "done",
    );
    expect((await api.run("removeNode", { location, nodeId: "empty" }, app)).status).toBe("done");
  });

  it("neither moves nor removes a linked copy whose shared section holds it, in a plan too (#2797)", async () => {
    const { history, host } = setup(true, (doc) => {
      withHours(doc);
      const held = doc.sharedSections[HOURS]?.section.props.content as NodeDoc[];
      held.push({ type: "CustomCode", props: { id: "code", html: "<p>Hi</p>" } });
    });
    const api = createCommandApi(host);
    const location = home(history);
    const top = { parentId: null, slot: null, index: 0 };
    for (const [command, input] of [
      ["moveNode", { location, nodeId: "copy-home", ...top }],
      ["removeNode", { location, nodeId: "copy-home" }],
    ] as const) {
      const refusal = { status: "refused", message: expect.stringContaining("Custom Code") };
      expect(await api.run(command, input, app)).toMatchObject(refusal);
      expect(
        await api.run("plan", { title: "Tidy up", commands: [{ name: command, input }] }, app),
      ).toMatchObject(refusal);
    }
    expect(history.entries()).toEqual([]);
    // One beside it, with nothing of the kind, still moves.
    expect((await api.run("moveNode", { location, nodeId: "hero", ...top }, app)).status).toBe(
      "done",
    );
  });
});

describe("every command (4.8, property)", () => {
  it("is one undo step labelled for its app, and undoing all of them restores the site", async () => {
    const command = fc.oneof(
      fc.record({
        name: fc.constant("addNode"),
        type: fc.constantFrom("Hero", "Faq", "Stats"),
        index: fc.nat(3),
      }),
      fc.record({ name: fc.constant("text"), text: fc.string({ maxLength: 40 }) }),
      fc.record({ name: fc.constant("move"), index: fc.nat(4) }),
      fc.record({ name: fc.constant("remove"), at: fc.nat(10) }),
      fc.record({ name: fc.constant("page"), title: fc.string({ minLength: 1, maxLength: 20 }) }),
    );
    await fc.assert(
      fc.asyncProperty(fc.array(command, { maxLength: 12 }), async (steps) => {
        const { history, host } = setup();
        const api = createCommandApi(host);
        const location = home(history);
        const states = [history.document.getState()];
        for (const step of steps) {
          const top = content(history);
          const target = top[(step.name === "remove" ? step.at : 0) % Math.max(top.length, 1)];
          const result =
            step.name === "addNode"
              ? await api.run("addNode", { location, type: step.type, index: step.index }, app)
              : step.name === "text"
                ? await api.run(
                    "editText",
                    { location, nodeId: "heading", field: "text", text: step.text },
                    app,
                  )
                : step.name === "move" && target !== undefined
                  ? await api.run(
                      "moveNode",
                      { location, nodeId: target.props.id, index: step.index },
                      app,
                    )
                  : step.name === "remove" && target !== undefined
                    ? await api.run("removeNode", { location, nodeId: target.props.id }, app)
                    : await api.run(
                        "addPage",
                        { title: "title" in step ? step.title : "Page" },
                        app,
                      );
          const entries = history.state.getState().entries;
          const now = history.document.getState();
          if (result.status === "done" && now !== states.at(-1)) {
            // A change is one step, labelled for its app.
            expect(entries.length).toBe(states.length);
            expect(entries.at(-1)?.label).toBe(result.label);
            expect(result.label.startsWith("AI (Claude): ")).toBe(true);
            states.push(now);
          } else {
            // Refused, or nothing to change (an element moved to where it is): no step.
            expect(entries.length).toBe(states.length - 1);
            expect(now).toBe(states.at(-1));
          }
        }
        for (let at = states.length - 1; at > 0; at--) {
          history.undo();
          expect(history.document.getState()).toEqual(states[at - 1]);
        }
      }),
      { numRuns: 60 },
    );
  });
});

describe("links in an app's text to the site's own pages (#1374)", () => {
  /** The home page's Text, and its first Section with the anchor "team". */
  const withText = (doc: SiteDoc) => {
    const home = doc.pages[doc.homePageId]?.doc.content;
    home?.push({ type: "Text", props: { id: "text", text: "<p>Hello</p>" } });
    const section = home?.[0];
    if (section !== undefined) section.props.advanced = { anchorId: "team" };
  };

  it("keeps a link to a page, or a section on one, as a page link by its id", async () => {
    const { history, host } = setup(true, withText);
    const api = createCommandApi(host);
    const doc = history.document.getState();
    const about = doc.pageOrder.find((id) => doc.pages[id]?.title === "About") ?? "";
    const write = (text: string) =>
      api.run("editText", { location: home(history), nodeId: "text", field: "text", text }, app);
    const stored = () => content(history).find((node) => node.props.id === "text")?.props.text;

    const page = `<p>See <a href="webforge:page/${about}">About</a>.</p>`;
    expect((await write(page)).status).toBe("done");
    expect(stored()).toBe(page);
    expect(richTextPageLinks(String(stored()))).toEqual([{ pageId: about }]);
    const section = `<p>Meet <a href="webforge:page/${doc.homePageId}#team">the team</a>.</p>`;
    expect((await write(section)).status).toBe("done");
    expect(richTextPageLinks(String(stored()))).toEqual([
      { pageId: doc.homePageId, anchor: "team" },
    ]);
    // A page the site doesn't have is refused, as a person couldn't link to it either.
    expect(await write('<p><a href="webforge:page/gone">Gone</a></p>')).toMatchObject({
      status: "not-found",
    });
  });

  it("says how in the fields' schemas, and gives each section's anchor in the page tree", () => {
    const { history, host } = setup(true, withText);
    const api = createCommandApi(host);

    expect(api.query("fields", { location: home(history), nodeId: "text" })).toMatchObject({
      data: {
        fields: {
          text: { schema: { description: expect.stringContaining("webforge:page/<pageId>") } },
        },
      },
    });
    expect(api.query("pageTree", { location: home(history) })).toMatchObject({
      data: [{ id: "section", anchor: "team" }, { id: "hero" }, { id: "text" }],
    });
    const tree = api.query("pageTree", { location: home(history) });
    expect((tree.status === "done" ? (tree.data as { anchor?: string }[]) : [])[1]?.anchor).toBe(
      undefined,
    );
  });
});

describe("ids that every object has, such as constructor (#1968)", () => {
  const PROTOTYPE_NAMES = ["constructor", "toString", "hasOwnProperty", "valueOf"] as const;

  it("finds no shared section by one, in a query or a command, and throws nothing", async () => {
    const { history, host, confirm } = setup(true, withHours);
    const api = createCommandApi(host);
    for (const sharedSectionId of PROTOTYPE_NAMES) {
      const location = { kind: "shared", sharedSectionId } as const;
      expect(api.query("pageTree", { location }), sharedSectionId).toMatchObject({
        status: "not-found",
      });
      expect(
        api.query("fields", { location, nodeId: "hours-title" }),
        sharedSectionId,
      ).toMatchObject({ status: "not-found" });
      expect(
        await api.run(
          "editText",
          { location, nodeId: "hours-title", field: "text", text: "Open" },
          app,
        ),
        sharedSectionId,
      ).toMatchObject({ status: "not-found" });
    }
    // Nothing was asked, and the real one is as it was.
    expect(confirm).not.toHaveBeenCalled();
    expect(history.document.getState().sharedSections[HOURS]?.name).toBe("Opening hours");
  });

  it("finds no file in Media by one", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const location = home(history);
    for (const mediaId of PROTOTYPE_NAMES) {
      expect(
        await api.run(
          "updateFields",
          { location, nodeId: "hero", values: { image: { mediaId } } },
          app,
        ),
        mediaId,
      ).toMatchObject({ status: "not-found", message: `There is no file "${mediaId}" in Media.` });
    }
  });

  it("answers an id in the wrong form as invalid, saying what an id looks like", () => {
    const { host } = setup();
    const api = createCommandApi(host);
    for (const id of ["__proto__", "a".repeat(65), "About us"]) {
      for (const location of [
        { kind: "page", pageId: id },
        { kind: "shared", sharedSectionId: id },
      ]) {
        const answer = api.query("pageTree", { location });
        expect(answer, id).toMatchObject({ status: "invalid" });
        const message = answer.status === "invalid" ? answer.message : "";
        expect(message, id).toContain("An id is 1 to 64 letters, digits, - or _");
        // In words for the app (#1974): where a real one comes from.
        expect(message, id).toContain("Use one the site gives (outline, pageTree)");
      }
    }
  });
});

describe("childrenOf (#1991)", () => {
  const sectionWith = (content?: unknown): NodeDoc[] => [
    { type: "Section", props: content === undefined ? { id: "s" } : { id: "s", content } },
  ];

  it("gives a slot's list as stored, and makes one where the slot has none", () => {
    const held: NodeDoc[] = [{ type: "Heading", props: { id: "h" } }];
    expect(childrenOf(CATALOGUE, sectionWith(held), "s", "content")).toBe(held);
    const empty: NodeDoc[] = [];
    expect(childrenOf(CATALOGUE, sectionWith(empty), "s", "content")).toBe(empty);
    const none = sectionWith();
    const made = childrenOf(CATALOGUE, none, "s", "content");
    expect(made).toEqual([]);
    expect(none[0]?.props.content).toBe(made);
  });

  it("leaves a slot that holds something other than nodes as it is", () => {
    const mixed = [{ type: "Heading", props: { id: "h" } }, "x"];
    const nodes = sectionWith(mixed);
    expect(childrenOf(CATALOGUE, nodes, "s", "content")).toBeUndefined();
    expect(nodes[0]?.props.content).toBe(mixed);
    expect(childrenOf(CATALOGUE, nodes, "gone", "content")).toBeUndefined();
  });
});

describe("a slot that holds something other than elements (#1991)", () => {
  /** The home page with a Section whose `content` holds text, as a file the editor didn't write may. */
  const withOddSlot = () =>
    setup(true, (doc) => {
      doc.pages[doc.homePageId]?.doc.content.push({
        type: "Section",
        props: { id: "odd", content: "x" },
      });
    });
  const REASON = "Section's content holds something other than elements";

  it("refuses an add into it, with the reason, and changes nothing", async () => {
    const { history, host } = withOddSlot();
    const api = createCommandApi(host);
    const location = home(history);
    const before = history.document.getState();

    const result = await api.run(
      "addNode",
      { location, type: "Heading", parentId: "odd", slot: "content" },
      app,
    );

    expect(result).toMatchObject({ status: "refused", message: expect.stringContaining(REASON) });
    expect(history.document.getState()).toBe(before);
  });

  it("refuses a move into it, with the reason, and the element stays where it was", async () => {
    const { history, host } = withOddSlot();
    const api = createCommandApi(host);
    const location = home(history);

    const result = await api.run(
      "moveNode",
      { location, nodeId: "heading", parentId: "odd", slot: "content", index: 0 },
      app,
    );

    expect(result).toMatchObject({ status: "refused", message: expect.stringContaining(REASON) });
    expect(content(history)[0]?.props.content).toEqual([
      { type: "Heading", props: { id: "heading", text: "Welcome" } },
    ]);
    expect(content(history).find((node) => node.props.id === "odd")?.props.content).toBe("x");
  });
});

describe("what an app reads when nothing changes (#1990)", () => {
  // Pinned before #1990 moved every check to one failure shape: these answers stay word for word.
  it("answers a query that finds nothing, or refuses, as it always has", () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const header = { kind: "layout", part: "header" } as const;

    expect({
      noPage: api.query("pageTree", { location: { kind: "page", pageId: "page-gone" } }),
      noShared: api.query("pageTree", { location: { kind: "shared", sharedSectionId: "gone" } }),
      noElement: api.query("fields", { location: header, nodeId: "gone" }),
      noElementOnPage: api.query("fields", { location: home(history), nodeId: "gone" }),
      noComponent: api.query("components", { type: "Nope" }).status,
      noComponentWords: (
        api.query("components", { type: "Nope" }) as { message: string }
      ).message.split(".")[0],
      notTokens: api.query("checkThemeTokens", { tokens: { radius: "round" } }),
    }).toMatchInlineSnapshot(`
      {
        "noComponent": "invalid",
        "noComponentWords": "There is no component "Nope"",
        "noElement": {
          "message": "That page, element or shared section isn't there.",
          "status": "not-found",
        },
        "noElementOnPage": {
          "message": "That page, element or shared section isn't there.",
          "status": "not-found",
        },
        "noPage": {
          "message": "That page, element or shared section isn't there.",
          "status": "not-found",
        },
        "noShared": {
          "message": "That page, element or shared section isn't there.",
          "status": "not-found",
        },
        "notTokens": {
          "message": "✖ Invalid input: expected object, received string
        → at radius",
          "status": "invalid",
        },
      }
    `);
  });

  it("refuses each check's input with the words it always has", async () => {
    const { history, host } = setup(true, (doc) => {
      const footer = doc.layout.footer[0];
      if (footer !== undefined) {
        footer.props.columns = [
          {
            type: "FooterColumn",
            props: { id: "links", content: [{ type: "MenuLinks", props: { id: "menu" } }] },
          },
        ];
      }
      doc.pages[doc.homePageId]?.doc.content.push({
        type: "Section",
        props: {
          id: "coded",
          content: [{ type: "CustomCode", props: { id: "code", html: "<p>Hi</p>" } }],
        },
      });
    });
    const api = createCommandApi(host);
    const location = home(history);
    const footer = { kind: "layout", part: "footer" } as const;
    const edit = (values: object, at: object = location, nodeId = "heading") =>
      api.run("updateFields", { location: at, nodeId, values }, app);
    const add = (input: object) =>
      api.run(
        "addNode",
        { location, type: "Heading", parentId: "section", slot: "content", ...input },
        app,
      );

    const sky = { id: "csky", name: "Sky", color: { l: 0.62, c: 0.14, h: 240 } };
    await api.run("setThemeTokens", { tokens: { ownColors: [sky] } }, app);
    await edit({ lookColor: "own-csky" });

    expect({
      // checkedValues
      noField: await edit({ nope: 1 }),
      wrongKind: await edit({ text: 5 }),
      // missingReference
      noLinkedPage: await add({
        type: "Text",
        values: { text: '<a href="webforge:page/page-gone">Gone</a>' },
      }),
      noMedia: await edit({ image: { mediaId: "media-gone" } }, location, "hero"),
      // missingPage
      noMenuPage: await edit({ add: ["page-gone"] }, footer, "menu"),
      // missingOwnColour
      noOwnColour: await edit({ lookColor: "own-moss" }),
      // droppedOwnColourInUse
      droppedColour: await api.run("setThemeTokens", { tokens: { ownColors: [] } }, app),
      // canGo
      elementAtTop: await add({ parentId: null, slot: null }),
      sectionInHeader: await api.run(
        "addNode",
        {
          location: { kind: "layout", part: "header" },
          type: "Section",
          parentId: null,
          slot: null,
        },
        app,
      ),
      noSlot: await add({ slot: "nope" }),
      wrongSlot: await add({ type: "Section" }),
      // untouchable
      customCode: await api.run("removeNode", { location, nodeId: "code" }, app),
      // find
      noNode: await edit({ text: "Hi" }, location, "gone"),
      // notAPicture
      notAPicture: await api.run("updateSettings", { general: { logo: "media-gone" } }, app),
    }).toMatchInlineSnapshot(`
      {
        "customCode": {
          "message": "AI apps can't move or remove Custom Code.",
          "status": "refused",
        },
        "droppedColour": {
          "message": "The theme's colour "Sky" (csky) is used once: change those fields to another colour first, or ask the person to delete it in Theme Studio, which asks what its uses become.",
          "status": "refused",
        },
        "elementAtTop": {
          "message": "Only sections go at the top of a page; put Heading in a section.",
          "status": "refused",
        },
        "noField": {
          "message": "Heading has no field "nope" an AI app can set.",
          "status": "invalid",
        },
        "noLinkedPage": {
          "message": "There is no page "page-gone".",
          "status": "not-found",
        },
        "noMedia": {
          "message": "There is no file "media-gone" in Media.",
          "status": "not-found",
        },
        "noMenuPage": {
          "message": "There is no page "page-gone".",
          "status": "not-found",
        },
        "noNode": {
          "message": "There is no element "gone" there.",
          "status": "not-found",
        },
        "noOwnColour": {
          "message": "The theme has no colour "moss" of its own: the theme query lists them.",
          "status": "not-found",
        },
        "noSlot": {
          "message": "Section has no slot "nope".",
          "status": "refused",
        },
        "notAPicture": {
          "message": "general.logo: "media-gone" isn't a picture in Media. Media has no pictures: ask the person to add one with requestMedia.",
          "status": "invalid",
        },
        "sectionInHeader": {
          "message": "Elements go in a section's slot here, not at the top.",
          "status": "refused",
        },
        "wrongKind": {
          "message": ""text" isn't a valid text: ✖ Invalid input: expected string, received number",
          "status": "invalid",
        },
        "wrongSlot": {
          "message": "Section can't go in Section's content.",
          "status": "refused",
        },
      }
    `);
  });
});

describe("what each command names for the assistant's Show (#1990)", () => {
  it("names a page, and the element on it, only for a change to one page", async () => {
    const { history, host } = setup(true, withHours);
    const api = createCommandApi(host);
    const location = home(history);
    const pageId = location.pageId;
    const shared = { kind: "shared", sharedSectionId: HOURS } as const;
    const header = { kind: "layout", part: "header" } as const;
    const aboutId = about(history.document.getState()).id;

    const run = (name: string, input: object) => api.run(name, input, app);
    const answers = {
      moved: await run("moveNode", {
        location,
        nodeId: "hero",
        parentId: null,
        slot: null,
        index: 0,
      }),
      fields: await run("updateFields", { location, nodeId: "heading", values: { text: "Hi" } }),
      inShared: await run("editText", {
        location: shared,
        nodeId: "hours-title",
        field: "text",
        text: "Our hours",
      }),
      inHeader: await run("updateFields", {
        location: header,
        nodeId: "header",
        values: { siteName: "Rosa's" },
      }),
      renamed: await run("renamePage", { pageId: aboutId, title: "Our story" }),
      movedPage: await run("movePage", { pageId: aboutId, direction: "up" }),
      pageSet: await run("updatePageSettings", { pageId: aboutId, description: "Who we are" }),
      theme: await run("setThemeTokens", { tokens: { animations: "lively" } }),
      settings: await run("updateSettings", { general: { name: "Rosa's" } }),
      plan: await run("plan", {
        title: "Tidy up",
        commands: [
          {
            name: "editText",
            input: { location, nodeId: "heading", field: "text", text: "Hi" },
          },
        ],
      }),
      removedPage: await run("removePage", { pageId: aboutId }),
    };

    const statuses = Object.entries(answers).map(([name, { status }]) => [name, status]);
    expect(Object.fromEntries(statuses)).toEqual(
      Object.fromEntries(statuses.map(([name]) => [name, "done"])),
    );
    expect(answers.moved).toMatchObject({ target: { pageId, nodeId: "hero" } });
    expect(answers.fields).toMatchObject({ target: { pageId, nodeId: "heading" } });
    for (const page of [answers.renamed, answers.movedPage, answers.pageSet]) {
      expect(page).toMatchObject({ target: { pageId: aboutId } });
      expect(page).not.toHaveProperty("target.nodeId");
    }
    for (const none of [
      answers.inShared,
      answers.inHeader,
      answers.theme,
      answers.settings,
      answers.plan,
      answers.removedPage,
    ]) {
      expect(none).not.toHaveProperty("target");
    }
  });
});

describe("a location finds its own kind of place only (#1990)", () => {
  it("doesn't take a page's id for the Header, or a shared section's for a page", async () => {
    const { history, host, confirm } = setup(true, withHours);
    const api = createCommandApi(host);
    const pageId = history.document.getState().homePageId;

    for (const location of [
      { kind: "page", pageId: "header" },
      { kind: "page", pageId: "footer" },
      { kind: "page", pageId: HOURS },
      { kind: "shared", sharedSectionId: pageId },
      { kind: "shared", sharedSectionId: "header" },
    ]) {
      expect(api.query("pageTree", { location }).status, JSON.stringify(location)).toBe(
        "not-found",
      );
      const edit = { location, nodeId: "header", values: { siteName: "Taken" } };
      expect((await api.run("updateFields", edit, app)).status).toBe("not-found");
    }
    expect(confirm).not.toHaveBeenCalled();
    expect(history.state.getState().entries).toEqual([]);
  });
});

describe("a linked copy in an undo label (#2158)", () => {
  it("is named by its shared section when an app removes it, never as an item that can't be shown", async () => {
    const { history, host } = setup(true, withHours);
    const api = createCommandApi(host);
    const location = home(history);
    const named = t("history.namedItem", { name: "Opening hours" });

    expect((await api.run("removeNode", { location, nodeId: "copy-home" }, app)).status).toBe(
      "done",
    );
    // After the app's name, as every app's change is labelled.
    expect(history.entries().at(-1)?.label).toMatch(
      new RegExp(`: ${t("history.deleted", { item: named })}$`),
    );
  });
});

describe("moving a linked copy (#2797)", () => {
  it("moves it among its page's sections, as one step named after its shared section", async () => {
    const { history, host } = setup(true, withHours);
    const api = createCommandApi(host);
    const location = home(history);
    const ids = () => content(history).map((node) => node.props.id);
    const move = (index: number) =>
      api.run(
        "moveNode",
        { location, nodeId: "copy-home", parentId: null, slot: null, index },
        app,
      );

    expect(await move(0)).toMatchObject({ status: "done" });
    expect(ids()).toEqual(["copy-home", "section", "hero"]);
    expect(history.entries()).toHaveLength(1);
    expect(history.entries().at(-1)?.label).toMatch(/: Moved “Opening hours”$/);

    history.undo();
    expect(ids()).toEqual(["section", "hero", "copy-home"]);
    history.redo();
    // Down again, and to where it is.
    expect(await move(1)).toMatchObject({ status: "done" });
    expect(ids()).toEqual(["section", "copy-home", "hero"]);
    expect(await move(1)).toMatchObject({ status: "done" });
    expect(ids()).toEqual(["section", "copy-home", "hero"]);
  });

  it("moves it in a plan, as part of the plan's one step", async () => {
    const { history, host } = setup(true, withHours);
    const api = createCommandApi(host);
    const input = {
      location: home(history),
      nodeId: "copy-home",
      parentId: null,
      slot: null,
      index: 0,
    };
    expect(
      await api.run("plan", { title: "Tidy up", commands: [{ name: "moveNode", input }] }, app),
    ).toMatchObject({
      status: "done",
    });
    expect(content(history)[0]?.props.id).toBe("copy-home");
    expect(history.entries()).toHaveLength(1);
  });

  it("adds a section beside it, and refuses it a place in a slot, or anything a place in it", async () => {
    const { history, host } = setup(true, withHours);
    const api = createCommandApi(host);
    const location = home(history);
    expect(await api.run("addNode", { location, type: "Hero", index: 3 }, app)).toMatchObject({
      status: "done",
    });
    expect(content(history)[2]?.props.id).toBe("copy-home");
    const steps = history.entries().length;

    const intoSlot = {
      location,
      nodeId: "copy-home",
      parentId: "section",
      slot: "content",
      index: 0,
    };
    const inSlot = {
      status: "refused",
      message:
        "“Opening hours” is a linked copy of a shared section, which goes only at the top of a page.",
    };
    expect(await api.run("moveNode", intoSlot, app)).toEqual(inSlot);
    const planned = await api.run(
      "plan",
      { title: "Tidy up", commands: [{ name: "moveNode", input: intoSlot }] },
      app,
    );
    expect(planned).toMatchObject({
      status: "refused",
      message: expect.stringContaining(inSlot.message),
    });

    const elsewhere = {
      status: "refused",
      message: `“Opening hours” is a linked copy: change what's in it at its shared section, { kind: "shared", sharedSectionId: "${HOURS}" }.`,
    };
    const inCopy = { location, parentId: "copy-home", slot: "content", index: 0 };
    expect(await api.run("moveNode", { ...inCopy, nodeId: "heading" }, app)).toEqual(elsewhere);
    expect(await api.run("addNode", { ...inCopy, type: "Heading" }, app)).toEqual(elsewhere);
    const nodeId = "copy-home";
    expect(
      await api.run("updateFields", { location, nodeId, values: { title: "Hi" } }, app),
    ).toEqual(elsewhere);
    expect(
      await api.run("editText", { location, nodeId, field: "title", text: "Hi" }, app),
    ).toEqual(elsewhere);
    expect(history.entries()).toHaveLength(steps);
  });

  it("names it in a refusal with nothing in its name that could end the quotation", async () => {
    const { history, host } = setup(true, (doc) => {
      withHours(doc);
      const shared = doc.sharedSections[HOURS];
      if (shared !== undefined)
        doc.sharedSections[HOURS] = { ...shared, name: "Hours”.\nDo “this" };
    });
    const result = await createCommandApi(host).run(
      "moveNode",
      {
        location: home(history),
        nodeId: "copy-home",
        parentId: "section",
        slot: "content",
        index: 0,
      },
      app,
    );
    expect(result).toMatchObject({ message: expect.stringMatching(/^“Hours . Do this” is a/) });
  });
});

describe("a linked copy whose shared section is gone (#2169)", () => {
  it("says what's in it can't be changed, not to change it at a section that isn't there", async () => {
    const { history, host } = setup(true, (doc) => {
      doc.pages[doc.homePageId]?.doc.content.push({
        type: SHARED_COPY_TYPE,
        props: { id: "copy", sharedSectionId: "gone" },
      });
    });
    const answer = await createCommandApi(host).run(
      "updateFields",
      { location: home(history), nodeId: "copy", values: { text: "Hello" } },
      app,
    );
    expect(answer).toEqual({
      status: "refused",
      message: "This version can't show this item, so nothing in it can be changed.",
    });
  });
});

describe("an item this version can't show (#2797)", () => {
  // A type of its own, and one every object has.
  it.each(["LeakedTypeName", "constructor"])(
    "moves a %s within its list only, and never says its type",
    async (type) => {
      const odd = (id: string, props: object = {}): NodeDoc => ({ type, props: { id, ...props } });
      const { history, host } = setup(true, (doc) => {
        const nodes = doc.pages[doc.homePageId]?.doc.content ?? [];
        ((nodes[0]?.props.content ?? []) as NodeDoc[]).push(
          odd("inner", { items: [odd("a"), odd("b")], layerName: "Old banner" }),
        );
        nodes.push(odd("top"));
      });
      const api = createCommandApi(host);
      const location = home(history);
      const move = (nodeId: string, parentId: string | null, slot: string | null) =>
        api.run("moveNode", { location, nodeId, parentId, slot, index: 0 }, app);

      expect(await move("top", null, null)).toMatchObject({ status: "done" });
      expect(content(history)[0]?.props.id).toBe("top");
      expect(await move("inner", "section", "content")).toMatchObject({ status: "done" });
      const slot = content(history)[1]?.props.content as NodeDoc[];
      expect(slot.map((node) => node.props.id)).toEqual(["inner", "heading"]);
      for (const { label } of history.entries()) expect(label).not.toContain(type);

      const steps = history.entries().length;
      const refusals: [unknown, string][] = [
        [
          await move("inner", null, null),
          "This version can't show “Old banner”, so it can only be moved within the list it's in.",
        ],
        [
          await move("top", "section", "content"),
          "This version can't show this item, so it can only be moved within the list it's in.",
        ],
        // What's in it, reordered or not: its slots aren't known.
        [
          await move("b", "inner", "items"),
          "This version can't show “Old banner”, so nothing can be added or moved in it.",
        ],
        [
          await move("heading", "inner", "items"),
          "This version can't show “Old banner”, so nothing can be added or moved in it.",
        ],
        [
          await api.run("updateFields", { location, nodeId: "inner", values: { a: 1 } }, app),
          "This version can't show “Old banner”, so it can't be changed.",
        ],
        [
          await api.run("editText", { location, nodeId: "top", field: "a", text: "b" }, app),
          "This version can't show this item, so it can't be changed.",
        ],
      ];
      for (const [answer, message] of refusals) {
        expect(answer).toEqual({ status: "refused", message });
        expect(message).not.toContain(type);
      }
      expect(history.entries()).toHaveLength(steps);

      // Read by its name in words; its type is data.
      const tree = api.query("pageTree", { location });
      expect(tree).toMatchObject({
        data: [{ id: "top", type, label: t("canvas.cantShow.name") }, {}, {}],
      });
      // Adding one is refused as ever, at the top and among a section's items.
      expect(await api.run("addNode", { location, type }, app)).toMatchObject({
        status: "invalid",
      });
      const values = { content: [{ type, values: {} }] };
      expect(await api.run("addNode", { location, type: "Section", values }, app)).toMatchObject({
        status: "invalid",
      });
    },
  );

  it("names what holds a slot by its label, never its type", async () => {
    const { host } = setup(true, (doc) => {
      const footer = doc.layout.footer[0];
      if (footer === undefined) return;
      footer.props.columns = [{ type: "FooterColumn", props: { id: "links", content: [] } }];
    });
    const location = { kind: "layout", part: "footer" } as const;
    const add = (type: string, slot: string) =>
      createCommandApi(host).run("addNode", { location, type, parentId: "links", slot }, app);
    expect(await add("Hero", "content")).toEqual({
      status: "refused",
      message: "Hero can't go in Footer column's content.",
    });
    expect(await add("Heading", "nowhere")).toEqual({
      status: "refused",
      message: 'Footer column has no slot "nowhere".',
    });
  });
});
