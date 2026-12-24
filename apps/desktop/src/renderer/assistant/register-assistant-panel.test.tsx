// @vitest-environment happy-dom
import { cleanup, screen, waitFor } from "@testing-library/react";
import { createCommandApi } from "@webforge/commands";
import {
  copiedNodeId,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SiteDoc,
} from "@webforge/model";
import { afterEach, describe, expect, it } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { commandHost } from "../ai/command-host.js";
import type { EditorSession } from "../editor/editor-session.js";
import { createSiteWideConfirm } from "../shell/confirm-site-wide.js";
import { sessionWith } from "../testing/fixtures.js";
import { shown } from "./assistant-panel.test-helper.js";

afterEach(cleanup);

const HOURS = "shared-hours" as SharedSectionId;
const app = { app: "Assistant" };

/** The starter site with opening hours as a shared section, two copies of it on the home page. */
function withHours(): SiteDoc {
  const site = starterSite();
  site.sharedSections[HOURS] = {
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
  const content = site.pages[site.homePageId]?.doc.content;
  for (const id of ["copy-1", "copy-2"]) {
    content?.push({ type: SHARED_COPY_TYPE, props: { id, sharedSectionId: HOURS } });
  }
  return site;
}

/** The assistant's commands on `session`'s site, as main runs them, each question allowed. */
function commandsOn(session: EditorSession) {
  const siteWide = createSiteWideConfirm({ askFirst: () => true });
  siteWide.subscribe(() => {
    if (siteWide.current() !== null) siteWide.answer(true);
  });
  return createCommandApi(
    commandHost(session, { getState: () => ({ mode: "design" }) as never }, siteWide),
  );
}

/** What the assistant is told once a message is sent from the panel with `nodeId` selected. */
async function toldWith(session: EditorSession, nodeId: string | null) {
  const { send, user } = shown({}, undefined, session);
  session.select(nodeId);
  await user.type(
    await screen.findByRole("textbox", { name: "Message the assistant" }),
    "Change this{Enter}",
  );
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  return send.mock.calls[0]?.[2];
}

describe("what the assistant is told is selected (#2818)", () => {
  it("is a linked copy by its own id, which the commands find on its page", async () => {
    const session = sessionWith(withHours());
    const { homePageId: pageId } = session.history.document.getState();
    const told = await toldWith(session, copiedNodeId("copy-2", "hours"));

    expect(told).toEqual({ pageId, nodeId: "copy-2" });
    const api = commandsOn(session);
    const location = { kind: "page", pageId } as const;
    expect(JSON.stringify(api.query("pageTree", { location }))).toContain('"id":"copy-2"');
    expect(
      await api.run(
        "moveNode",
        { location, nodeId: told?.nodeId, parentId: null, slot: null, index: 0 },
        app,
      ),
    ).toMatchObject({ status: "done" });
  });
});
