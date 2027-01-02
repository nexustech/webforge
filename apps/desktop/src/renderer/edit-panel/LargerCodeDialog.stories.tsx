import type { Meta, StoryObj } from "@storybook/react-vite";
import { EditorLevelProvider } from "@webforge/editor-ui";
import { testNode } from "@webforge/model/testing";
import { useState } from "react";
import { userEvent, within } from "storybook/test";
import { starterSite } from "../../shared/starter-site.js";
import { codeField } from "../fields/index.js";
import { createDialogRequest } from "../shell/dialog-request.js";
import { CODE_FOR_TEST, sessionWith } from "../testing/fixtures.js";
import { codeEditorsDrawn } from "../testing/stories.js";
import { storyPreloadApi } from "../testing/story-preload.js";
import { type LargerCode, largerCodeDialog, openLargerCode } from "./LargerCodeDialog.js";

/** The larger editor on a Custom Code element with `code`, which can be deleted behind it. */
function Larger({ code, deleted }: { readonly code: string; readonly deleted: boolean }) {
  const [{ Dialog }] = useState(() => {
    const site = starterSite();
    site.pages[site.homePageId]?.doc.content.push(testNode("CustomCode", "one", { code }));
    const session = sessionWith(site);
    const request = createDialogRequest<LargerCode>();
    const place = { pageId: site.homePageId, nodeId: "one", name: "code" };
    const about = { item: "Custom Code", field: "HTML", anchors: undefined };
    openLargerCode(request, session, place, about);
    if (deleted) {
      session.edit("remove", "Deleted Custom Code", (draft) => {
        const home = draft.pages[draft.homePageId];
        if (home !== undefined) home.doc.content = [];
      });
    }
    const renderers = {
      code: codeField({ ...CODE_FOR_TEST, session, canvas: () => storyPreloadApi().canvas }),
    };
    return { Dialog: largerCodeDialog({ request, session, renderers, flush: () => undefined }) };
  });
  return (
    <EditorLevelProvider level="advanced">
      <Dialog />
    </EditorLevelProvider>
  );
}

/** The dialog, once its editor is drawn. */
async function shown(canvasElement: HTMLElement) {
  const page = within(canvasElement.ownerDocument.body);
  const dialog = await page.findByRole("dialog");
  await codeEditorsDrawn(dialog);
  return within(dialog);
}

const meta = {
  title: "Dialogs/Larger code editor",
  component: Larger,
  tags: ["full-window"],
  args: {
    code: '<div class="opening-hours">\n  <h3>Opening hours</h3>\n  <p>Every day from <b>8 am</b></p>\n</div>',
    deleted: false,
  },
  play: async ({ canvasElement }) => {
    await shown(canvasElement);
  },
} satisfies Meta<typeof Larger>;

export default meta;
type Story = StoryObj<typeof meta>;

/** An element's code, with room to write. */
export const Open: Story = {};

/** Saved once its element has been deleted: it says so, and the code stays to copy. */
export const ElementGone: Story = {
  args: { deleted: true },
  play: async ({ canvasElement }) => {
    const dialog = await shown(canvasElement);
    await userEvent.click(dialog.getByRole("textbox", { name: "HTML" }));
    await userEvent.keyboard("x");
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    await dialog.findByText(/This element isn't on your site any more/);
  },
};
