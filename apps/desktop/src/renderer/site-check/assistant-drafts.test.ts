// @vitest-environment happy-dom
import type { ImageMeta, MediaId, PageId, SiteDoc } from "@webforge/model";
import { teamComponent, testNode } from "@webforge/model/testing";
import type { Finding } from "@webforge/site-check";
import {
  type ComponentLibrary,
  siteLibrary,
  withStoredComponents,
} from "@webforge/site-components";
import { describe, expect, it } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { createEditorSession } from "../editor/editor-session.js";
import {
  type DraftAsk,
  draftAskFor,
  draftRequestFor,
  keepDraftText,
  mayWrite,
} from "./assistant-drafts.js";

/** A section, a heading, rich text and a photo: what the drafts read text from. */
const library: ComponentLibrary = {
  components: {
    Section: { label: "Section", fields: {}, defaults: {}, render: () => null },
    Heading: {
      label: "Heading",
      fields: { text: { kind: "text", label: "Text" } },
      defaults: {},
      render: () => null,
    },
    Text: {
      label: "Text",
      fields: { text: { kind: "richtext", label: "Text" } },
      defaults: {},
      render: () => null,
    },
    Photo: {
      label: "Photo",
      fields: { image: { kind: "media", label: "Image" } },
      defaults: {},
      render: () => null,
    },
  },
} as ComponentLibrary;

const PHOTO = "loaf" as MediaId;

/** A bakery's home page: a section with a heading, text and a photo, and a hidden section. */
function bakery(): { site: SiteDoc; home: PageId } {
  const site = starterSite({ name: "Rise Bakery" });
  const home = site.homePageId;
  const page = site.pages[home];
  if (page === undefined) throw new Error("no home page");
  page.doc.content = [
    {
      type: "Section",
      props: {
        id: "bread",
        content: [
          { type: "Heading", props: { id: "title", text: "Our bread" } },
          {
            type: "Text",
            props: { id: "about", text: "<p>Sourdough &amp; rye, <b>baked</b> daily.</p>" },
          },
          { type: "Photo", props: { id: "photo", image: { mediaId: PHOTO } } },
        ],
      },
    },
    {
      type: "Section",
      props: {
        id: "hidden",
        hidden: true,
        content: [{ type: "Heading", props: { id: "secret", text: "Not shown" } }],
      },
    },
  ];
  site.media[PHOTO] = {
    id: PHOTO,
    kind: "image",
    hash: "a".repeat(64),
    name: "loaf",
    fileName: "sourdough-loaf.jpg",
    mimeType: "image/jpeg",
    width: 800,
    height: 600,
    alt: "",
  } as ImageMeta;
  return { site, home };
}

const altFinding = (home: PageId): Finding => ({
  key: `${home}/photo/image`,
  place: { kind: "element", on: home, nodeId: "photo" },
  values: { image: "sourdough-loaf.jpg", mediaId: PHOTO },
});

describe("Site Check's drafts by the assistant (#873)", () => {
  it("offers to write a missing description or alt text, and nothing else", () => {
    const { site, home } = bakery();
    const description: Finding = { key: home, place: { kind: "page", pageId: home } };
    expect(mayWrite("pageDescriptions", description)).toBe(true);
    expect(mayWrite("altText", altFinding(home))).toBe(true);
    expect(mayWrite("pageTitles", description)).toBe(false);
    expect(mayWrite("altText", { ...altFinding(home), values: { image: "x.jpg" } })).toBe(false);

    expect(draftAskFor("pageDescriptions", description, site)).toEqual({
      kind: "description",
      pageId: home,
    });
    expect(draftAskFor("altText", altFinding(home), site)).toMatchObject({
      kind: "alt",
      mediaId: PHOTO,
    });
  });

  it("writes a description from the page's text as visitors read it, not its hidden parts", () => {
    const { site, home } = bakery();
    const ask: DraftAsk = { kind: "description", pageId: home };
    expect(draftRequestFor(ask, site, library)).toEqual({
      kind: "description",
      language: "en",
      site: "Rise Bakery",
      page: { title: "Rise Bakery", text: "Our bread\nSourdough & rye, baked daily." },
    });
  });

  it("leaves out a section's text under its title while its switch is off (#1598)", () => {
    const { site, home } = bakery();
    const text = (showText: boolean) => {
      const page = site.pages[home];
      if (page === undefined) throw new Error("no home page");
      const props = { id: "words", title: "Kind words", text: "<p>Since 2015.</p>", showText };
      page.doc.content = [{ type: "Testimonials", props }];
      const request = draftRequestFor({ kind: "description", pageId: home }, site, siteLibrary);
      return request?.kind === "description" ? request.page.text : undefined;
    };
    expect(text(false)).toBe("Kind words");
    expect(text(true)).toBe("Kind words\nSince 2015.");
  });

  it("leaves out the cells of a Table's row past its Columns, which no visitor reads (#3032)", () => {
    const { site, home } = bakery();
    const text = (columns: string) => {
      const page = site.pages[home];
      if (page === undefined) throw new Error("no home page");
      const row = { id: "row", cell1: "Sourdough", cell2: "£4", cell3: "Old price" };
      const rows = [{ type: "TableRow", props: row }];
      page.doc.content = [{ type: "Table", props: { id: "prices", columns, rows } }];
      const request = draftRequestFor({ kind: "description", pageId: home }, site, siteLibrary);
      return request?.kind === "description" ? request.page.text : undefined;
    };
    expect(text("2")).toBe("Sourdough\n£4");
    expect(text("3")).toBe("Sourdough\n£4\nOld price");
  });

  it("reads the texts of a list's items, but not of a list that isn't drawn (#2942)", () => {
    const { site, home } = bakery();
    const team = teamComponent();
    const text = (type: string, props: Readonly<Record<string, unknown>>) => {
      const page = site.pages[home];
      if (page === undefined) throw new Error("no home page");
      page.doc.content = [testNode(type, "team", props)];
      const all = withStoredComponents(siteLibrary, [team]);
      const field = all.components.FormField;
      const options = field?.fields.options;
      if (field === undefined || options === undefined) throw new Error("no choices");
      // Shown for a choice only, as any field may be with some values.
      const shownWhen = ({ kind }: Readonly<Record<string, unknown>>) => kind === "select";
      const fields = { ...field.fields, options: { ...options, shownWhen } };
      const own = { components: { ...all.components, FormField: { ...field, fields } } };
      const request = draftRequestFor({ kind: "description", pageId: home }, site, own);
      return request?.kind === "description" ? request.page.text : undefined;
    };
    const members = [
      { id: "a", name: "Rosa", bio: "<p>Up at <b>four</b></p>", more: { kind: "url", href: "x" } },
      { id: "b", name: " ", bio: "<p>Makes the cakes</p>" },
    ];
    expect(text(team.type, { members })).toBe("Rosa\nUp at four\nMakes the cakes");
    const options = [{ id: "s", label: "Small" }];
    expect(text("FormField", { kind: "select", label: "Size", options })).toBe("Size\nSmall");
    expect(text("FormField", { kind: "text", label: "Size", options })).toBe("Size");
  });

  it("writes alt text from the file's name and the section's text, never the image", () => {
    const { site, home } = bakery();
    const ask = draftAskFor("altText", altFinding(home), site);
    expect(ask).toBeDefined();
    const request = draftRequestFor(ask as DraftAsk, site, library);
    expect(request).toMatchObject({
      kind: "alt",
      language: "en",
      fileName: "sourdough-loaf.jpg",
      nearby: "Our bread\nSourdough & rye, baked daily.",
    });
    expect(Object.keys(request ?? {}).sort()).toEqual([
      "fileName",
      "kind",
      "language",
      "nearby",
      "page",
    ]);
  });

  it("keeps what the person used as one undo step labelled as the assistant's", () => {
    const { site, home } = bakery();
    const session = createEditorSession(() => library, site);
    keepDraftText(session, { kind: "description", pageId: home }, site, "Fresh sourdough daily.");
    const ask = draftAskFor("altText", altFinding(home), site) as DraftAsk;
    keepDraftText(session, ask, site, "A sourdough loaf on a board");

    const after = session.history.document.getState();
    expect(after.pages[home]?.settings.description).toBe("Fresh sourdough daily.");
    expect(after.media[PHOTO]).toMatchObject({ alt: "A sourdough loaf on a board" });
    expect(session.history.entries().map((entry) => entry.label)).toEqual([
      "AI (Assistant): Wrote the description of “Rise Bakery”",
      "AI (Assistant): Edited alt text of “sourdough-loaf.jpg”",
    ]);
    session.history.undo();
    expect(session.history.document.getState().media[PHOTO]).toMatchObject({ alt: "" });
  });
});
