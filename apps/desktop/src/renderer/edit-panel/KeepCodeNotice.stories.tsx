import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ComponentId } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { useState } from "react";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../shared/starter-site.js";
import { sessionWith } from "../testing/fixtures.js";
import { KeepCodeNotice } from "./KeepCodeNotice.js";

const card = testComponent("card000000000000", { label: "Price card", place: "section" });

function Selected() {
  const [props] = useState(() => {
    const site = { ...starterSite(), components: { [card.id]: card } };
    site.pages[site.homePageId]?.doc.content.push(testNode(card.type, "card"));
    const session = sessionWith(site);
    session.select("card");
    return {
      session,
      trust: {
        untrustedComponents: createStore<ReadonlySet<ComponentId>>(() => new Set([card.id])),
        confirmComponent: async () => false,
      },
    };
  });
  // As wide as the Edit panel.
  return (
    <div className="w-72 bg-panel pb-3">
      <KeepCodeNotice {...props} />
    </div>
  );
}

const meta = {
  title: "Edit/Keep the Code notice",
  component: Selected,
} satisfies Meta<typeof Selected>;

export default meta;

/** Under the Edit panel's heading, for one whose code isn't trusted on this computer (#2165). */
export const NotKept: StoryObj<typeof meta> = {};
