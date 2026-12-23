// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { t } from "@webforge/i18n";
import { type NodeDoc, SHARED_COPY_TYPE, type SharedSectionId } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { sessionWith } from "../testing/fixtures.js";
import { selectionPath } from "./breadcrumbs.js";
import { deleteSelected, moveSelected } from "./bulk-layers.js";
import { EditPanelHost } from "./editing/EditPanelHost.js";
import { currentPage } from "./editor-session.js";
import { pageLayers } from "./layers.js";

// A section of a component the site's list lacks (#2158), as a newer version may have written:
// named in words wherever the editor names it, never by its type, and kept whole.

afterEach(cleanup);

/** A type no version has: the test fails if it shows anywhere. */
const LEAKED = "LeakedTypeName";

/** The section, with values and an element in a slot, as only the newer version knows them. */
const unknown: NodeDoc = {
  type: LEAKED,
  props: {
    id: "gone",
    photos: 12,
    caption: "Our cakes",
    content: [{ type: "Heading", props: { id: "inside", text: "Inside it" } }],
  },
};

/** The starter site with {@link unknown} after its first section, selected. */
function setup() {
  const site = starterSite();
  site.pages[site.homePageId]?.doc.content.push(structuredClone(unknown));
  const session = sessionWith(site);
  session.select("gone");
  return session;
}

const NAME = t("canvas.cantShow.name");

describe("an item of a component the list lacks (#2158)", () => {
  it("is named in words in Layers and the breadcrumbs", () => {
    const session = setup();
    const site = session.history.document.getState();
    const { pageId } = session.ui.getState();

    const layer = pageLayers(site, pageId, session.library).find((each) => each.id === "gone");
    expect(layer?.kind).toBe(NAME);
    expect(JSON.stringify(layer)).not.toContain(LEAKED);
    const crumbs = selectionPath(site, pageId, "gone", session.library);
    expect(crumbs.at(-1)?.label).toBe(NAME);
    expect(JSON.stringify(crumbs)).not.toContain(LEAKED);
  });

  it("has the Edit panel say why there's nothing to edit", () => {
    const session = setup();
    render(<EditPanelHost session={session} flush={vi.fn()} />);

    expect(screen.getByText(t("editPanel.cantShow"))).toBeTruthy();
    expect(document.body.textContent).not.toContain(LEAKED);
    // Only the message: no option group, so "Items", the Edit panel's own for a list, never shows.
    expect(screen.queryByRole("heading")).toBeNull();
    expect(document.body.textContent).not.toContain(t("editPanel.optionGroup.items"));
  });

  it("takes an Object method's name for a type the list lacks, never one it has", () => {
    const site = starterSite();
    site.pages[site.homePageId]?.doc.content.push({ type: "constructor", props: { id: "odd" } });
    const session = sessionWith(site);
    session.select("odd");
    render(<EditPanelHost session={session} flush={vi.fn()} />);

    expect(screen.getByText(t("editPanel.cantShow"))).toBeTruthy();
  });

  it("is deleted as one undo step named in words, and the undo brings it back whole", () => {
    const session = setup();
    const before = structuredClone(currentPage(session)?.doc.content);

    expect(deleteSelected(session)).toEqual({});
    expect(currentPage(session)?.doc.content.some((node) => node.type === LEAKED)).toBe(false);
    expect(session.history.entries().at(-1)?.label).toBe("Deleted item that can’t be shown");

    session.history.undo();
    // Its values and the element in its slot, as they were.
    expect(currentPage(session)?.doc.content).toEqual(before);
  });

  it("starts a sentence with its capital: moved past the end, it is already last", () => {
    const session = setup();

    expect(moveSelected(session, "down")).toEqual({ refused: `${NAME} is already last.` });
  });

  it("is never a linked copy, which no list has: one is named by its section and edited", () => {
    const HOURS = "shared-hours" as SharedSectionId;
    const site = starterSite();
    site.sharedSections[HOURS] = {
      id: HOURS,
      name: "Opening hours",
      section: { type: "Section", props: { id: "s", content: [] } },
    };
    site.pages[site.homePageId]?.doc.content.push({
      type: SHARED_COPY_TYPE,
      props: { id: "copy", sharedSectionId: HOURS },
    });
    const session = sessionWith(site);
    // As the assistant's Show selects a copy an app moved: by the copy's own id.
    session.select("copy");
    const { pageId } = session.ui.getState();

    expect(selectionPath(site, pageId, "copy", session.library).at(-1)?.label).toBe(
      "Opening hours",
    );
    render(<EditPanelHost session={session} flush={vi.fn()} />);
    expect(screen.queryByText(t("editPanel.cantShow"))).toBeNull();
  });
});
