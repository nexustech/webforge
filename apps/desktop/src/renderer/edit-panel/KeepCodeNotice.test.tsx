// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentId, SiteDoc } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../shared/starter-site.js";
import { EditPanelHost } from "../editor/editing/EditPanelHost.js";
import { sessionWith } from "../testing/fixtures.js";
import { KeepCodeNotice } from "./KeepCodeNotice.js";

afterEach(cleanup);

const card = testComponent("card000000000000", { label: "Price card" });
const other = testComponent("other00000000000", { label: "Other" });

describe("KeepCodeNotice (C7, #2165)", () => {
  it("offers Keep the Code… for the one selected, while its code isn't trusted", async () => {
    const site: SiteDoc = {
      ...starterSite(),
      components: { [card.id]: card, [other.id]: other },
    };
    site.pages[site.homePageId]?.doc.content.push(
      { type: card.type, props: { id: "a-card" } },
      { type: other.type, props: { id: "another" } },
    );
    const session = sessionWith(site);
    const untrustedComponents = createStore<ReadonlySet<ComponentId>>(() => new Set([card.id]));
    const confirmComponent = vi.fn(async () => true);
    render(
      <EditPanelHost
        session={session}
        flush={() => undefined}
        notice={(id) => (
          <KeepCodeNotice id={id} trust={{ untrustedComponents, confirmComponent }} />
        )}
      />,
    );
    const keep = () => screen.queryByRole("button", { name: "Keep the Code…" });

    expect(keep()).toBeNull();
    act(() => session.select("another"));
    expect(keep()).toBeNull();
    act(() => session.select("a-card"));
    await userEvent.click(screen.getByRole("button", { name: "Keep the Code…" }));
    expect(confirmComponent).toHaveBeenCalledExactlyOnceWith(card.id);
    act(() => untrustedComponents.setState(new Set(), true));
    expect(keep()).toBeNull();
  });
});
