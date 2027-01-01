// @vitest-environment happy-dom
import { cleanup, screen, waitFor } from "@testing-library/react";
import { createCommandApi } from "@webforge/commands";
import {
  copiedNodeId,
  insertPage,
  newId,
  type PageId,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SiteDoc,
} from "@webforge/model";
import { afterEach, describe, expect, it } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import type { EditorSession } from "../editor/editor-session.js";
import { linksLeftBy } from "../editor/lost-links-notice.js";
import { shown } from "../testing/assistant-panel.test-helper.js";
import { ownDrawingsForTest, sessionWith } from "../testing/fixtures.js";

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

/** The assistant's commands on `session`'s site, each question allowed. */
const commandsOn = (session: EditorSession) =>
  createCommandApi({
    history: session.history,
    run: (label, recipe, kind) => session.edit(kind, label, recipe),
    editing: () => false,
    mode: () => "design",
    published: () => false,
    catalogue: session.catalogue,
    confirm: async () => true,
    sendHeldText: async () => undefined,
    checkComponent: async () => ({ status: "failed" }),
    madeUp: session.madeUp,
    codeWritten: session.writtenCode.add,
    linksLeft: linksLeftBy(ownDrawingsForTest(session)),
  });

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

  it("is an element in a copy by its own id, at its shared section", async () => {
    const session = sessionWith(withHours());
    const { homePageId: pageId } = session.history.document.getState();
    const told = await toldWith(session, copiedNodeId("copy-1", "hours-title"));

    const location = { kind: "shared", sharedSectionId: HOURS } as const;
    expect(told).toEqual({ pageId, location, nodeId: "hours-title" });
    const text = "Open today";
    expect(
      await commandsOn(session).run(
        "editText",
        { location: told?.location, nodeId: told?.nodeId, field: "text", text },
        app,
      ),
    ).toMatchObject({ status: "done" });
    const shared = session.history.document.getState().sharedSections[HOURS];
    expect(JSON.stringify(shared)).toContain(text);
  });

  it.each(["header", "footer"] as const)("is the %s's at its layout", async (part) => {
    const session = sessionWith(withHours());
    const { homePageId: pageId } = session.history.document.getState();
    const told = await toldWith(session, part);

    expect(told).toEqual({ pageId, location: { kind: "layout", part }, nodeId: part });
    const { location, nodeId } = told ?? {};
    expect(commandsOn(session).query("fields", { location, nodeId })).toMatchObject({
      status: "done",
      data: { type: part === "header" ? "Header" : "Footer" },
    });
  });

  it("is an element of the page by its page and id alone, as is one id the Header has too", async () => {
    const site = withHours();
    site.pages[site.homePageId]?.doc.content.push({ type: "Hero", props: { id: "header" } });
    const pageId = site.homePageId;
    expect(await toldWith(sessionWith(site), "section-1")).toEqual({ pageId, nodeId: "section-1" });
    cleanup();
    // The page's, as the Edit panel edits it.
    expect(await toldWith(sessionWith(site), "header")).toEqual({ pageId, nodeId: "header" });
  });

  it("is what a message was written about, as the site is when it goes", async () => {
    const site = withHours();
    const about = newId("page");
    insertPage(site, about, "About");
    const session = sessionWith(site);
    const { homePageId: pageId } = site;
    const { api, send, user } = shown({ delayMs: 5 }, undefined, session);
    const box = await screen.findByRole("textbox", { name: "Message the assistant" });
    /** What a message held with `nodeId` selected says, `meanwhile` done before the reply ends. */
    const heldThen = async (on: PageId, nodeId: string, meanwhile: () => void) => {
      send.mockClear();
      await user.type(box, "First{Enter}");
      await waitFor(() => expect(send).toHaveBeenCalledOnce());
      session.showPage(on);
      session.select(nodeId);
      await user.type(box, "Then this{Enter}");
      expect(send).toHaveBeenCalledOnce();
      meanwhile();
      await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
      const told = send.mock.calls[1]?.[2];
      await waitFor(async () =>
        expect((await api.conversation("site-1")).every((turn) => turn.state === "done")).toBe(
          true,
        ),
      );
      return told;
    };

    // Something else selected since: what it was written about.
    const inCopy = copiedNodeId("copy-1", "hours-title");
    expect(await heldThen(pageId, inCopy, () => session.select("section-1"))).toEqual({
      pageId,
      location: { kind: "shared", sharedSectionId: HOURS },
      nodeId: "hours-title",
    });
    // Its element deleted since: its page only. Then its page.
    const remove = () =>
      session.history.run("Deleted", (draft) => {
        const content = draft.pages[pageId]?.doc.content;
        content?.splice(0, 1);
      });
    expect(await heldThen(pageId, "section-1", remove)).toEqual({ pageId });
    const removePage = () => {
      session.showPage(pageId);
      session.history.run("Deleted page", (draft) => {
        delete draft.pages[about];
        draft.pageOrder = draft.pageOrder.filter((id) => id !== about);
      });
    };
    expect(await heldThen(about, "header", removePage)).toEqual({});
  });
});

describe("Show on a reply's change (#2797)", () => {
  it("selects a linked copy as the canvas knows it, or opens the change's page", async () => {
    const site = withHours();
    const about = newId("page");
    insertPage(site, about, "About");
    const session = sessionWith(site, about);
    const pageId = site.homePageId;
    // A step's changes are in Undo History, or the card has nothing to show.
    session.history.run("AI (Assistant): Moved “Opening hours”", (draft) => {
      draft.settings.general.name = "Changed";
    });
    const entryId = session.history.entries()[0]?.id ?? "";
    const step = (change: string, target: { pageId: string; nodeId?: string }) => ({
      entryId,
      label: `AI (Assistant): ${change}`,
      target,
    });
    const steps = [
      step("Moved “Opening hours”", { pageId, nodeId: "copy-2" }),
      step("Edited Section", { pageId, nodeId: "section-1" }),
      step("Changed About", { pageId: about }),
      step("Changed a page since deleted", { pageId: "page-gone", nodeId: "copy-1" }),
    ];
    const { user } = shown({ reply: { text: "Done.", steps } }, undefined, session);
    await user.type(
      await screen.findByRole("textbox", { name: "Message the assistant" }),
      "Move it{Enter}",
    );
    const show = async (name: string) => {
      await user.click(await screen.findByRole("button", { name }));
      const { pageId, nodeId } = session.ui.getState();
      return { pageId, nodeId };
    };

    expect(await show("Moved “Opening hours”")).toEqual({
      pageId,
      nodeId: copiedNodeId("copy-2", "hours"),
    });
    expect(await show("Edited Section")).toEqual({ pageId, nodeId: "section-1" });
    expect(await show("Changed About")).toMatchObject({ pageId: about });
    expect(await show("Changed a page since deleted")).toMatchObject({ pageId: about });
  });
});
