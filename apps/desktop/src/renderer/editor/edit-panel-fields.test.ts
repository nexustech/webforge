import type { CollectionId, NodeDoc, PageId, SiteDoc } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { describe, expect, it } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { fieldsFor } from "./edit-panel-fields.js";
import { fieldTarget } from "./field-target.js";

const BLOG = "blog000000000000" as CollectionId;
const POST = "post000000000000" as PageId;

const picture = (id: string): NodeDoc => ({ type: "Image", props: { id } });

/** The starter site with a Blog whose design shows a picture, and a post with one of its own. */
function siteWithPost(): SiteDoc {
  const site = starterSite();
  site.collections[BLOG] = {
    id: BLOG,
    preset: "blog",
    name: "Blog",
    folder: "blog",
    fields: [],
    design: { before: [picture("in-design")], after: [] },
  };
  site.pages[POST] = {
    id: POST,
    kind: "page",
    slug: "spring",
    folder: "blog",
    title: "Spring",
    collection: BLOG,
    settings: { hideHeader: false, hideFooter: false, hideFromNavigation: false },
    doc: { root: { props: {} }, content: [picture("in-post")] },
  };
  site.pageOrder.push(POST);
  return site;
}

/** The names of the fields the Edit panel shows for `nodeId` on the post. */
function shown(site: SiteDoc, nodeId: string): string[] {
  const target = fieldTarget(site, siteLibrary, POST, nodeId);
  if (target === undefined) throw new Error(`no ${nodeId}`);
  return fieldsFor(target, {
    library: siteLibrary,
    theme: site.theme,
    breakpoint: "desktop",
    advanced: false,
    anchors: [],
    appearanceOnly: false,
  }).map((field) => field.name);
}

describe("fieldsFor in a Blog's design (#1541)", () => {
  it("offers a picture's link in a post's own body, and not in the design every post shares", () => {
    const site = siteWithPost();

    expect(shown(site, "in-post")).toContain("link");
    expect(shown(site, "in-design")).not.toContain("link");
    // The rest of it is the same: Open larger is offered in both.
    expect(shown(site, "in-design")).toContain("enlarge");
  });
});
