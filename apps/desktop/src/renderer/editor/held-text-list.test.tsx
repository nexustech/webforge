// @vitest-environment happy-dom

import { type CanvasEngine, createPuckEngine } from "@webforge/engine";
import { RICH_TEXT_MENU } from "@webforge/engine/puck-dom";
import { t } from "@webforge/i18n";
import {
  DEFAULT_THEME,
  type NodeDoc,
  type PageId,
  restoreSite,
  type SiteDoc,
} from "@webforge/model";
import { testComponent, testSite } from "@webforge/model/testing";
import type { ComponentLibrary } from "@webforge/site-components";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VersionSummary, VersionsApi } from "../../shared/ipc/versions.js";
import { createVersionActions } from "../versions/index.js";
import { connectEngine, createEditorSession, type EditorSession } from "./editor-session.js";
import { canvasLayout } from "./shared-layout.js";
import { addComponent, changeComponent, removeComponent } from "./site-components.js";

// What the person is told, which these leave out.
vi.mock("@webforge/editor-ui", async (original) => ({
  ...(await original<typeof import("@webforge/editor-ui")>()),
  toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock("../versions/working-notice.js", () => ({ workingNotice: () => () => undefined }));

// A change from outside the canvas that brings another list of components (C1, #2159), made while
// a keystroke is still held back in a rich text being typed. A version's restore sends the held
// text first, as its own step, and restores straight after, so the canvas draws the version's page
// with its list. Undo, which can't send first, has the canvas take the document's page at once,
// never one worked out later from the page it showed before. The new list mounts every rich-text
// editor anew, and none sends its old text as it does (our Puck patch, ADR 0007 item 14).

/** What the test needs of the Tiptap editor, which keeps itself on its `.ProseMirror` element. */
type TypingEditor = {
  readonly state: { readonly doc: { readonly content: { readonly size: number } } };
  readonly commands: { insertContentAt(at: number, text: string): boolean };
};

const text = {
  label: "Text",
  fields: { body: { kind: "richtext", label: "Text", inline: true } },
  defaults: { body: "<p>Text</p>" },
  render: ({ values }) => <div className="t-text">{values.body as never}</div>,
} satisfies ComponentLibrary["components"][string];
const badge = {
  label: "Badge",
  fields: {},
  defaults: {},
  render: () => <span className="t-badge">New badge</span>,
} satisfies ComponentLibrary["components"][string];
const PLAIN: ComponentLibrary = { components: { Text: text } };
/** The list of a site with a component of its own: a Badge only it has. */
const OWN: ComponentLibrary = { components: { Text: text, Badge: badge } };
const listFor = (site: SiteDoc) => (Object.keys(site.components).length > 0 ? OWN : PLAIN);

const CARD = testComponent("pricecard0000000", { label: "Price card" });
const ABOUT = "page-about" as PageId;
const textNode = (id: string, body: string): NodeDoc => ({ type: "Text", props: { id, body } });

/** Home, with a text "t", and About; the Header and Footer each with a text. */
function plainSite(): SiteDoc {
  const site = testSite([textNode("t", "<p>Tell visitors what you do.</p>")], {
    layout: {
      header: [textNode("h", "<p>Rosa's</p>")],
      footer: [textNode("f", "<p>Open daily.</p>")],
    },
  });
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("No home page");
  site.pages[ABOUT] = {
    ...structuredClone(home),
    id: ABOUT,
    slug: "about",
    title: "About",
    doc: { root: { props: {} }, content: [textNode("a", "<p>About us.</p>")] },
  };
  site.pageOrder.push(ABOUT);
  return site;
}

/** `site` as a version has it: with a component of its own, and `changes` made. */
function versionOf(site: SiteDoc, change: (version: SiteDoc) => void): SiteDoc {
  const version = structuredClone(site);
  version.components = { [CARD.id]: CARD };
  change(version);
  return version;
}

let engine: CanvasEngine | undefined;
let element: HTMLDivElement | undefined;
let disconnect: (() => void) | undefined;

afterEach(async () => {
  disconnect?.();
  engine?.destroy();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  element?.remove();
});

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

/** A session on `site`, showing `pageId`, drawn by a Puck canvas as the editor connects one. */
async function drawn(site: SiteDoc, pageId: PageId = site.homePageId): Promise<EditorSession> {
  const session = createEditorSession(listFor, site, pageId);
  element = document.createElement("div");
  document.body.append(element);
  engine = createPuckEngine({ iframe: false });
  await act(async () => {
    engine?.mount(element as HTMLDivElement, {
      library: session.library,
      theme: { ...DEFAULT_THEME, preset: "test" },
    });
    const page = site.pages[pageId];
    if (page !== undefined) engine?.loadPage(page.doc, canvasLayout(site, pageId), {});
  });
  const connection = connectEngine(engine, session);
  disconnect = () => connection.disconnect();
  await settle();
  return session;
}

/**
 * Types " Indeed." into text `nodeId`, which shows `shown`, the keystroke held back as Puck holds
 * it.
 */
async function typeHeld(session: EditorSession, nodeId: string, shown: string): Promise<void> {
  await act(async () => session.select(nodeId));
  await settle();
  const editable = [...(element?.querySelectorAll(".ProseMirror") ?? [])].find(
    (editor) => editor.textContent === shown,
  ) as (HTMLElement & { editor?: TypingEditor }) | undefined;
  if (editable?.editor === undefined) throw new Error("No rich-text editor");
  await act(async () => editable.focus());
  await settle();
  editable.editor.commands.insertContentAt(editable.editor.state.doc.content.size - 1, " Indeed.");
  // Held back: not in the document yet.
  expect(JSON.stringify(session.history.document.getState())).not.toContain("Indeed.");
}

const doc = (session: EditorSession) => session.history.document.getState();
const labels = (session: EditorSession) => session.history.entries().map((entry) => entry.label);

const SUMMARY: VersionSummary = {
  id: "0b6c8f8e-9a1d-4c2e-8f3a-5d7b9c1e2f40",
  name: "Before the menu",
  reason: "manual",
  createdAt: "2026-11-06T10:05:00.000Z",
  bytes: 1024,
};

/** Restores `version` through Version History, main's calls answering as for a site that saves. */
async function restore(session: EditorSession, version: SiteDoc): Promise<void> {
  const versions = {
    list: vi.fn(async () => ({ status: "ok" as const, versions: [], bytes: 0 })),
    save: vi.fn(async () => ({ status: "saved" as const, version: SUMMARY })),
    update: vi.fn<VersionsApi["update"]>(async () => ({ status: "updated" })),
    delete: vi.fn(async () => ({ status: "deleted" as const })),
    readSite: vi.fn<VersionsApi["readSite"]>(async () => ({ status: "ok", site: version })),
    addPicture: vi.fn<VersionsApi["addPicture"]>(async () => ({ status: "added" })),
    onSaved: vi.fn<VersionsApi["onSaved"]>(() => () => undefined),
    openAsNewSite: vi.fn<VersionsApi["openAsNewSite"]>(async () => ({ status: "canceled" })),
    cleanUp: vi.fn<VersionsApi["cleanUp"]>(async () => ({ status: "cleaned", freedBytes: 0 })),
  } satisfies VersionsApi;
  const actions = createVersionActions({
    versions,
    preview: { openVersion: vi.fn(async () => ({ status: "opened" as const })) },
    sessionId: () => "5d1c6e2a-3b4f-4c5d-8e9f-0a1b2c3d4e5f",
    session,
    list: {
      state: undefined as never,
      refresh: vi.fn(async () => undefined),
      dismissCleanUp: vi.fn(),
    },
    restart: vi.fn(),
    republish: vi.fn(),
    showHistory: vi.fn(),
  });
  await act(async () => {
    expect(await actions.restore(SUMMARY)).toBe(true);
  });
}

/** What was typed reached the document as its own step, before the restore: Undo shows it. */
function typedBeforeRestore(session: EditorSession, typed: string): void {
  expect(labels(session)).toHaveLength(2);
  session.history.undo();
  expect(JSON.stringify(doc(session))).toContain(typed);
}

describe("a change that brings another list while text is held (C1, #2159)", () => {
  it("keeps a restored page without the text being typed", async () => {
    const site = plainSite();
    const session = await drawn(site);
    const version = versionOf(site, (v) => {
      const home = v.pages[v.homePageId];
      if (home !== undefined) home.doc.content = [{ type: "Badge", props: { id: "b" } }];
    });

    await typeHeld(session, "t", "Tell visitors what you do.");
    await restore(session, version);
    await settle();

    expect(doc(session).pages[site.homePageId]?.doc.content).toEqual([
      { type: "Badge", props: { id: "b" } },
    ]);
    expect(element?.querySelector(".t-badge")?.textContent).toBe("New badge");
    typedBeforeRestore(session, "Tell visitors what you do. Indeed.");
  });

  it("keeps a restored text that the text being typed was, with the version's wording", async () => {
    const site = plainSite();
    const session = await drawn(site);
    const version = versionOf(site, (v) => {
      const home = v.pages[v.homePageId];
      if (home !== undefined) {
        home.doc.content = [
          textNode("t", "<p>Fresh bread daily.</p>"),
          { type: "Badge", props: { id: "b" } },
        ];
      }
    });

    await typeHeld(session, "t", "Tell visitors what you do.");
    await restore(session, version);
    await settle();
    await settle();

    expect(doc(session).pages[site.homePageId]?.doc.content).toEqual(
      version.pages[site.homePageId]?.doc.content,
    );
    typedBeforeRestore(session, "Tell visitors what you do. Indeed.");
  });

  it("keeps a restored Header and Footer while the Footer's text is typed", async () => {
    const site = plainSite();
    const session = await drawn(site);
    const version = versionOf(site, (v) => {
      v.layout.header = [textNode("h2", "<p>Rosa's Bakery</p>")];
      v.layout.footer = [textNode("f2", "<p>Closed Mondays.</p>")];
    });

    await typeHeld(session, "f", "Open daily.");
    await restore(session, version);
    await settle();

    expect(doc(session).layout).toEqual(version.layout);
    typedBeforeRestore(session, "Open daily. Indeed.");
  });

  it("writes nothing of a page a restore removed into the page shown next", async () => {
    const site = plainSite();
    const session = await drawn(site, ABOUT);
    const version = versionOf(site, (v) => {
      delete v.pages[ABOUT];
      v.pageOrder = v.pageOrder.filter((id) => id !== ABOUT);
    });

    await typeHeld(session, "a", "About us.");
    await restore(session, version);
    await settle();

    // The editor goes to the home page, which holds nothing of About's.
    expect(session.ui.getState().pageId).toBe(site.homePageId);
    expect(doc(session).pages[site.homePageId]?.doc.content).toEqual(
      site.pages[site.homePageId]?.doc.content,
    );
    expect(Object.hasOwn(doc(session).pages, ABOUT)).toBe(false);
    typedBeforeRestore(session, "About us. Indeed.");
  });

  it("undoes at once with the list undone to, and keeps the text held as a step after it", async () => {
    const site = plainSite();
    const session = await drawn(site);
    const version = versionOf(site, (v) => {
      v.pages[v.homePageId]?.doc.content.push({ type: "Badge", props: { id: "b" } });
    });
    session.edit("root", "Restored", (draft) => restoreSite(draft, version));
    await settle();
    expect(session.library).toBe(OWN);

    await typeHeld(session, "t", "Tell visitors what you do.");
    session.history.undo();
    await settle();

    // Undo can't send the text first: the restore is undone, and the text arrives after it, on the
    // page undone to, as its own step. Nothing of what was typed is lost.
    expect(doc(session).components).toEqual({});
    expect(session.library).toBe(PLAIN);
    expect(doc(session).pages[site.homePageId]?.doc.content).toEqual([
      textNode("t", "<p>Tell visitors what you do. Indeed.</p>"),
    ]);
    expect(labels(session)).toEqual([t("history.editedText", { item: "Text" })]);
    expect(element?.querySelector(".t-badge")).toBeNull();
  });

  it("adds one of the site's own components after the text being typed, as its own step", async () => {
    const session = await drawn(plainSite());
    const { id: _id, type: _type, kept: _kept, ...draft } = CARD;

    await typeHeld(session, "t", "Tell visitors what you do.");
    await act(async () => {
      expect(await addComponent(session, draft)).toBeDefined();
    });
    await settle();

    expect(session.library).toBe(OWN);
    expect(labels(session)).toEqual([
      t("history.editedText", { item: "Text" }),
      t("history.addedComponent", { name: "Price card" }),
    ]);
    expect(JSON.stringify(doc(session))).toContain("Tell visitors what you do. Indeed.");
  });

  it("changes one of the site's own components after the text being typed, as its own step", async () => {
    const site = plainSite();
    site.components = { [CARD.id]: CARD };
    const session = await drawn(site);

    await typeHeld(session, "t", "Tell visitors what you do.");
    await act(async () => {
      expect(await changeComponent(session, CARD.id, { ...CARD, source: "changed()" })).toBe(true);
    });
    await settle();

    expect(doc(session).components[CARD.id]?.source).toBe("changed()");
    expect(labels(session)).toEqual([
      t("history.editedText", { item: "Text" }),
      t("history.changedComponent", { name: "Price card" }),
    ]);
    expect(JSON.stringify(doc(session))).toContain("Tell visitors what you do. Indeed.");
  });

  it("removes one of the site's own components after the text being typed, as its own step", async () => {
    const site = plainSite();
    site.components = { [CARD.id]: CARD };
    const session = await drawn(site);

    await typeHeld(session, "t", "Tell visitors what you do.");
    await act(async () => {
      expect(await removeComponent(session, CARD.id)).toBe(true);
    });
    await settle();

    expect(session.library).toBe(PLAIN);
    expect(doc(session).components).toEqual({});
    expect(labels(session)).toEqual([
      t("history.editedText", { item: "Text" }),
      t("history.deletedComponent", { name: "Price card" }),
    ]);
    expect(JSON.stringify(doc(session))).toContain("Tell visitors what you do. Indeed.");
  });
});

// The format toolbar goes with the editor it works on (our Puck patch, ADR 0007 item 16, #3077),
// and `flushRichText` finds that editor through it: the letters held back in it are sent as the text
// loses the focus, which comes first in each of these, once, and nothing is sent after it has gone
// (#2159). Where the focus stays in the text, as on a press on the element's bar, they're lost (#2817).
describe("the text held as its editor goes, the focus gone first (#3077)", () => {
  const held = "Tell visitors what you do. Indeed.";
  const toolbar = () => element?.querySelector(RICH_TEXT_MENU) ?? null;
  const editorFocused = () => document.activeElement as HTMLElement;
  const letGo = () => act(async () => editorFocused().blur());

  it("is undone whole by the title bar's Undo pressed at once, and Redo brings it all back", async () => {
    const site = plainSite();
    const session = await drawn(site);
    await typeHeld(session, "t", "Tell visitors what you do.");
    expect(toolbar()).not.toBeNull();

    // The press takes the focus from the text before the button's click runs the command.
    await letGo();
    await act(async () => session.history.undo());
    await settle();
    await settle();

    expect(doc(session)).toEqual(site);
    expect(labels(session)).toEqual([t("history.editedText", { item: "Text" })]);
    expect(toolbar()).toBeNull();
    await act(async () => session.history.redo());
    await settle();
    expect(JSON.stringify(doc(session))).toContain(held);
    expect(element?.textContent).toContain(held);
    expect(labels(session)).toHaveLength(1);
  });

  it("is in the element an Undo brings back, when the element is deleted at once", async () => {
    const site = plainSite();
    const session = await drawn(site);
    await typeHeld(session, "t", "Tell visitors what you do.");

    await letGo();
    await act(async () =>
      session.edit("root", "Deleted Text", (draft) => {
        const home = draft.pages[site.homePageId];
        if (home !== undefined) home.doc.content = [];
      }),
    );
    await settle();
    await settle();

    expect(doc(session).pages[site.homePageId]?.doc.content).toEqual([]);
    expect(labels(session)).toEqual([t("history.editedText", { item: "Text" }), "Deleted Text"]);
    expect(toolbar()).toBeNull();
    await act(async () => session.history.undo());
    await settle();
    expect(element?.textContent).toContain(held);
  });

  it("stays on its own page when another page is opened at once", async () => {
    const site = plainSite();
    const session = await drawn(site);
    await typeHeld(session, "t", "Tell visitors what you do.");

    await letGo();
    await act(async () => session.showPage(ABOUT));
    await settle();
    await settle();

    expect(doc(session).pages[site.homePageId]?.doc.content).toEqual([
      textNode("t", `<p>${held}</p>`),
    ]);
    expect(doc(session).pages[ABOUT]).toEqual(site.pages[ABOUT]);
    expect(labels(session)).toEqual([t("history.editedText", { item: "Text" })]);
    expect(toolbar()).toBeNull();
    expect(element?.textContent).toContain("About us.");
  });
});
