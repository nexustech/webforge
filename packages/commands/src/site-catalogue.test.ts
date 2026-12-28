import { testComponent, testImage, testNode } from "@webforge/model/testing";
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

describe("a list of a site's own component's, with pictures, links and rich text (#2942)", () => {
  const TEAM = "custom:teamcards0000000";
  const picture = (id: string, alt = "") =>
    testImage(id, { fileName: `${id}.png`, mimeType: "image/png", width: 400, height: 100, alt });
  const ROSA = picture("media-rosa", "Rosa");
  const TOM = picture("media-tom");

  /** The commands on a site whose component `TEAM` is placed with `members`. */
  function withTeam(members: readonly unknown[]) {
    const { history, host } = setup(true, (doc) => {
      doc.media[ROSA.id] = ROSA;
      doc.media[TOM.id] = TOM;
      doc.pages[doc.homePageId]?.doc.content.push(testNode(TEAM, "team", { members }));
    });
    const { type, descriptor } = testComponent("teamcards0000000", {
      place: "section",
      fields: {
        members: {
          kind: "list",
          label: "Members",
          itemLabel: "Member",
          fields: {
            name: { kind: "text", label: "Name" },
            photo: { kind: "media", label: "Photo" },
            more: { kind: "link", label: "More" },
            bio: { kind: "richtext", label: "Bio" },
          },
          defaults: {},
        },
      },
      defaults: {},
    });
    host.catalogue.mockReturnValue({ ...CATALOGUE, [type]: { ...descriptor, icon: "star" } });
    const api = createCommandApi(host);
    const set = (values: readonly unknown[]) =>
      api.run(
        "updateFields",
        { location: home(history), nodeId: "team", values: { members: values } },
        app,
      );
    const placed = () => content(history).find((node) => node.props.id === "team")?.props;
    return { set, placed };
  }

  it("is stored with its rich text cleaned, and nothing the site doesn't have", async () => {
    const { set, placed } = withTeam([]);
    const bio = '<p onclick="x()">Baker<script>x()</script></p>';
    expect(await set([{ id: "a", name: "<b>Rosa</b>", bio }])).toMatchObject({ status: "done" });
    expect(placed()?.members).toEqual([{ id: "a", name: "<b>Rosa</b>", bio: "<p>Baker</p>" }]);

    for (const wrong of [
      { photo: { mediaId: "media-gone" } },
      { more: { kind: "page", pageId: "page-gone" } },
      { bio: '<p><a href="webforge:page/page-gone">Us</a></p>' },
    ]) {
      expect(await set([{ id: "a", ...wrong }]), JSON.stringify(wrong)).toMatchObject({
        status: "not-found",
      });
    }
  });

  it("says where a new picture cleared the old one's alt text, by the item's id (#1371)", async () => {
    const rosa = { id: "a", photo: { mediaId: ROSA.id, alt: "Rosa at the oven" } };
    const tom = { id: "b", photo: { mediaId: TOM.id } };
    const { set } = withTeam([rosa, tom]);
    // Moved about, with what each has: nothing cleared.
    expect(await set([tom, rosa])).not.toHaveProperty("note");
    expect(await set([tom, { id: "a", photo: { mediaId: TOM.id } }])).toMatchObject({
      status: "done",
      note: expect.stringContaining('in element "team" ("members", item "a", "photo").'),
    });
  });

  it("isn't marked as an example when an app sends back an item it didn't change", async () => {
    const members = [{ id: "a", name: "Call 020 7946 0123", bio: "<p>Since 1998</p>" }];
    const { set, placed } = withTeam(members);
    expect(await set([...members, { id: "b", name: "Tom" }])).toMatchObject({ status: "done" });
    expect(placed()).not.toHaveProperty("examples");
  });
});
