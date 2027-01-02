import { eachElement, findBrokenLinks, type SiteDoc } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { createCommandApi } from "./api.js";
import { app, home, setup } from "./api.test-helper.js";
import type { CommandName } from "./commands.js";

// An anchor is changed by model's `changeAnchor` alone, which takes the links to it with it (#3225).
// No command changes one; one that starts to must not do it on its own.

const TRIES = { anchorId: "changed" };
const VALUES = { advanced: TRIES, "advanced.anchorId": "changed", anchorId: "changed" };
type At = { readonly kind: "page"; readonly pageId: string };

/**
 * What each command is sent: an anchor for `section`, wherever the command takes values. A command
 * that's missing here doesn't compile.
 */
const ATTEMPTS: Readonly<Record<CommandName, (at: At) => readonly unknown[]>> = {
  addNode: (location) =>
    Object.entries(VALUES).map(([name, value]) => ({
      location,
      type: "Section",
      values: { id: "section", [name]: value },
    })),
  updateFields: (location) =>
    Object.entries(VALUES).map(([name, value]) => ({
      location,
      nodeId: "section",
      values: { [name]: value },
    })),
  editText: (location) =>
    Object.keys(VALUES).map((field) => ({ location, nodeId: "section", field, text: "changed" })),
  moveNode: (location) => [{ location, nodeId: "section", index: 1 }],
  removeNode: (location) => [{ location, nodeId: "section" }],
  addPage: () => [{ title: "Changed" }],
  removePage: ({ pageId }) => [{ pageId }],
  renamePage: ({ pageId }) => [{ pageId, title: "Changed" }],
  movePage: ({ pageId }) => [{ pageId, direction: "down" }],
  updatePageSettings: ({ pageId }) => [
    { pageId, settings: VALUES },
    { pageId, ...VALUES },
  ],
  updateSettings: () => [{ settings: VALUES }, VALUES],
  setThemeTokens: () => [{ tokens: VALUES }],
  switchTheme: () => [{ theme: "modern" }],
  createComponent: () => [{ source: "export const changed = 1;" }],
  changeComponent: () => [{ type: "custom:section", source: "changed", codeVersion: "1" }],
  plan: (location) => [
    {
      title: "Changed",
      commands: Object.entries(VALUES).map(([name, value]) => ({
        name: "updateFields",
        input: { location, nodeId: "section", values: { [name]: value } },
      })),
    },
  ],
};

/** A site whose home page has a section with an anchor, and links to it. */
const linked = () =>
  setup(true, (doc) => {
    const page = doc.pages[doc.homePageId];
    const section = page?.doc.content[0];
    if (page === undefined || section === undefined) throw new Error("no section");
    section.props.advanced = { anchorId: "welcome" };
    const link = { kind: "page", pageId: doc.homePageId, anchor: "welcome" };
    page.doc.content.push({ type: "Button", props: { id: "to-it", label: "Go", link } });
  });

/** The anchor of each element of `site`, by its id. */
function anchorsOf(site: SiteDoc): ReadonlyMap<string, string | undefined> {
  const found = new Map<string, string | undefined>();
  eachElement(site, (node) => void found.set(node.props.id, node.props.advanced?.anchorId));
  return found;
}

/** Whether a change gave an element another anchor and left links to its old one behind. */
function changedAlone(before: SiteDoc, after: SiteDoc): boolean {
  const now = anchorsOf(after);
  const changed = [...anchorsOf(before)].some(
    ([id, anchor]) => now.has(id) && now.get(id) !== anchor,
  );
  return changed && findBrokenLinks(after).length > findBrokenLinks(before).length;
}

describe("a section's anchor and the commands (#3225)", () => {
  it.each(Object.entries(ATTEMPTS))(
    "%s never changes one without its links",
    async (name, attempts) => {
      const { history, host } = linked();
      const { pageId } = home(history);
      for (const input of attempts({ kind: "page", pageId })) {
        const before = history.document.getState();
        const api = createCommandApi(host);
        await api.run(name as never, input as never, app);
        expect(changedAlone(before, history.document.getState())).toBe(false);
      }
    },
  );

  it("would notice a command that did", () => {
    const { history } = linked();
    const before = history.document.getState();
    history.run("Changed Section anchor ID", (draft) => {
      const section = draft.pages[draft.homePageId]?.doc.content[0];
      if (section !== undefined) section.props.advanced = TRIES;
    });
    expect(changedAlone(before, history.document.getState())).toBe(true);
  });
});
