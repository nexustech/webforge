import { CATALOGUE, type Catalogue } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { createCommandApi } from "./api.js";
import { app, content, home, setup } from "./api.test-helper.js";
import { catalogueResourceText } from "./catalogue.js";

// The commands read the open site's components, from their host, never Webforge's own list
// (#2158): a site with a component of its own (ADR 0028) is listed, checked and added with it.

const EXTRA = "TestExtra";

/**
 * Webforge's own catalogue with one more element, which a Section's content takes: made here, as
 * `catalogueOf(extraLibrary)` would, since the commands import nothing of site-components but its
 * data (dependency-cruiser's `commands-only-catalogue-data`).
 */
function withExtra(): Catalogue {
  const section = CATALOGUE.Section;
  const slot = section?.fields.content;
  if (section === undefined || slot?.kind !== "slot") throw new Error("No Section content");
  return {
    ...CATALOGUE,
    Section: {
      ...section,
      fields: { ...section.fields, content: { ...slot, allow: [...(slot.allow ?? []), EXTRA] } },
    },
    [EXTRA]: {
      label: "Opening times strip",
      icon: "star",
      place: "element",
      fields: { note: { kind: "text", label: "Note" } },
      defaults: { note: "Open every day" },
    },
  };
}

describe("the site's own components (#2158)", () => {
  it("lists and describes them, from the host's catalogue", () => {
    const { host } = setup();
    const api = createCommandApi(host);
    const listed = () => api.query("components", {});
    const types = () => {
      const answer = listed();
      return answer.status === "done" ? (answer.data as { type: string }[]).map((c) => c.type) : [];
    };
    expect(types()).not.toContain(EXTRA);
    expect(api.query("components", { type: EXTRA }).status).toBe("invalid");

    host.catalogue.mockReturnValue(withExtra());
    expect(types()).toContain(EXTRA);
    const detail = api.query("components", { type: EXTRA });
    expect(detail.status).toBe("done");
    expect(detail.status === "done" && (detail.data as { label: string }).label).toBe(
      "Opening times strip",
    );
  });

  it("adds one where the site's catalogue lets it go, and only then", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const add = () =>
      api.run(
        "addNode",
        { location: home(history), type: EXTRA, parentId: "section", slot: "content" },
        app,
      );
    expect((await add()).status).toBe("invalid");

    host.catalogue.mockReturnValue(withExtra());
    expect((await add()).status).toBe("done");
    const section = content(history)[0];
    const held = (section?.props.content ?? []) as { type: string; props: object }[];
    const added = held.at(-1);
    expect(added?.type).toBe(EXTRA);
    expect(added?.props).toMatchObject({ note: "Open every day" });
  });

  it("names them in the page tree and checks their fields", async () => {
    const { history, host } = setup();
    host.catalogue.mockReturnValue(withExtra());
    const api = createCommandApi(host);
    const placed = await api.run(
      "addNode",
      { location: home(history), type: EXTRA, parentId: "section", slot: "content" },
      app,
    );
    const nodeId = placed.status === "done" ? placed.id : undefined;
    const tree = api.query("pageTree", { location: home(history) });
    expect(JSON.stringify(tree)).toContain("Opening times strip");
    const update = (values: object) =>
      api.run("updateFields", { location: home(history), nodeId, values }, app);
    expect((await update({ note: "Closed Mondays" })).status).toBe("done");
    expect((await update({ note: 3 })).status).toBe("invalid");
  });

  it("puts them in the catalogue resource", () => {
    expect(JSON.parse(catalogueResourceText(CATALOGUE)).components[EXTRA]).toBeUndefined();
    expect(JSON.parse(catalogueResourceText(withExtra())).components[EXTRA]).toMatchObject({
      type: EXTRA,
      place: "element",
    });
  });
});
