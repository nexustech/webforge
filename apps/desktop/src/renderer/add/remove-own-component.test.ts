import type { SiteDoc } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { sessionWith } from "../testing/fixtures.js";
import { removeOwnComponent } from "./remove-own-component.js";

const card = testComponent("card000000000000", { label: "Price card", place: "section" });

function setUp(uses: number, confirmed = true) {
  const site: SiteDoc = { ...starterSite(), components: { [card.id]: card } };
  for (let at = 0; at < uses; at += 1) {
    site.pages[site.homePageId]?.doc.content.push({ type: card.type, props: { id: `card-${at}` } });
  }
  const session = sessionWith(site);
  const confirmSiteWide = vi.fn(async () => confirmed);
  const own = () => Object.keys(session.history.document.getState().components);
  const labels = () => session.history.state.getState().entries.map(({ label }) => label);
  return { session, confirmSiteWide, own, labels };
}

describe("removeOwnComponent (C7, #2165)", () => {
  it("deletes one that's not used without asking", async () => {
    const { session, confirmSiteWide, own, labels } = setUp(0);
    await removeOwnComponent(session, card.id, { confirmSiteWide });
    expect(confirmSiteWide).not.toHaveBeenCalled();
    expect([own(), labels()]).toEqual([[], ["Deleted “Price card”"]]);
  });

  it("asks with its uses and pages, and deletes them with it in one step", async () => {
    const { session, confirmSiteWide, own, labels } = setUp(4);
    await removeOwnComponent(session, card.id, { confirmSiteWide });
    expect(confirmSiteWide).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        action: "Delete “Price card” and Its 4 Uses?",
        affectedPages: 1,
        destructive: false,
        skippable: true,
      }),
    );
    expect([own(), labels()]).toEqual([[], ["Deleted “Price card” and its 4 uses"]]);
    session.history.undo();
    expect(own()).toEqual([card.id]);
  });

  it("leaves it when the answer is no", async () => {
    const { session, confirmSiteWide, own, labels } = setUp(1, false);
    await removeOwnComponent(session, card.id, { confirmSiteWide });
    expect([own(), labels()]).toEqual([[card.id], []]);
  });
});
