// @vitest-environment happy-dom
import { type CanvasEngine, createPuckEngine } from "@webforge/engine";
import type { NodeDoc, PageId } from "@webforge/model";
import { testSite } from "@webforge/model/testing";
import type { ComponentLibrary } from "@webforge/site-components";
import { scaledTestTimeout } from "@webforge/test-utils/renderer";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandRegistryProvider } from "../shell/command-context.js";
import { createCommandRegistry } from "../shell/commands.js";
import { ContextualToolbarsProvider } from "../shell/contextual-toolbar-context.js";
import { createContextualToolbars } from "../shell/contextual-toolbars.js";
import { PanelRegistryProvider } from "../shell/panel-context.js";
import { createPanelRegistry } from "../shell/panels.js";
import { preferencesForTest } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { windowServicesForTest } from "../testing/window-services.js";
import { Editor } from "./Editor.js";
import { createEditorSession, type EditorSession } from "./editor-session.js";

// A page that fails to draw on the canvas (#2841), with the real engine and error boundary: its
// message goes by itself once what's wrong is undone, mended or left for another page.

// Puck draws each page here, slowly on a busy machine.
vi.setConfig({ testTimeout: scaledTestTimeout(20_000) });

const BREAKS = "breaks the page";
const ABOUT = "page-about" as PageId;

/** Every drawing of a note that failed. */
let failures = 0;
const library: ComponentLibrary = {
  components: {
    Note: {
      label: "Note",
      fields: { text: { kind: "text", label: "Text" } },
      defaults: { text: "Note" },
      render: ({ values }) => {
        if (values.text === BREAKS) {
          failures += 1;
          throw new Error("A note that breaks the page");
        }
        return <p className="t-note">{String(values.text)}</p>;
      },
    },
  },
};
const note = (id: string, text: string): NodeDoc => ({ type: "Note", props: { id, text } });

let container: HTMLDivElement;
let root: Root;
let session: EditorSession;
let engine: CanvasEngine;
const reportError = vi.fn();

const settle = (ms = 60) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  failures = 0;
  reportError.mockClear();
  const site = testSite([note("first", "Welcome"), note("second", "Opening hours")]);
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("No home page");
  site.pages[ABOUT] = {
    ...structuredClone(home),
    id: ABOUT,
    slug: "about",
    title: "About",
    doc: { root: { props: {} }, content: [note("about", "About us")] },
  };
  site.pageOrder.push(ABOUT);
  session = createEditorSession(() => library, site);
  const api = fakePreloadApi({
    canvas: { compileCss: async () => ({ status: "compiled", css: "", bodyClass: "" }) },
  });
  const commands = createCommandRegistry();
  const panels = createPanelRegistry();
  const services = windowServicesForTest({ api, session, commands, panels });
  const preferences = preferencesForTest();
  const createEngine = () => {
    engine = createPuckEngine({ iframe: false });
    return engine;
  };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <CommandRegistryProvider registry={commands}>
        <PanelRegistryProvider registry={panels}>
          <ContextualToolbarsProvider registry={createContextualToolbars()}>
            <Editor
              session={session}
              services={services}
              areas={[]}
              api={api}
              createEngine={createEngine}
              reportError={reportError}
              preferences={preferences}
            />
          </ContextualToolbarsProvider>
        </PanelRegistryProvider>
      </CommandRegistryProvider>,
    ),
  );
  await settle();
});

afterEach(async () => {
  await act(async () => root.unmount());
  await settle(20);
  container.remove();
  vi.restoreAllMocks();
});

/** Sets note `id`'s text on the page shown, as a panel or an AI app does: outside the canvas. */
const write = (id: string, text: string) =>
  act(async () =>
    session.edit("props", "Edited Note", (draft) => {
      const node = draft.pages[session.ui.getState().pageId]?.doc.content.find(
        (each) => each.props.id === id,
      );
      if (node !== undefined) node.props.text = text;
    }),
  );
const notes = () => [...container.querySelectorAll(".t-note")].map((each) => each.textContent);
const message = () => container.querySelector("[role=alert]");
const HOME = ["Welcome", "Opening hours"];

describe("a page the canvas can't draw (#2841)", () => {
  it("shows the page again after Undo, and the message again after Redo", async () => {
    expect(notes()).toEqual(HOME);
    await write("second", BREAKS);
    await settle();
    expect(message()?.textContent).toContain("Something went wrong showing this page");

    await act(async () => void session.history.undo());
    await settle();
    expect(message()).toBeNull();
    expect(notes()).toEqual(HOME);

    await act(async () => void session.history.redo());
    await settle();
    expect(message()).not.toBeNull();
    await act(async () => void session.history.undo());
    await settle();
    expect(notes()).toEqual(HOME);
  });

  it("shows another page chosen, and the message again on the one that fails", async () => {
    await write("second", BREAKS);
    await settle();
    await act(async () => session.showPage(ABOUT));
    await settle();
    expect(message()).toBeNull();
    expect(notes()).toEqual(["About us"]);

    await act(async () => session.showPage(session.history.document.getState().homePageId));
    await settle();
    expect(message()).not.toBeNull();
  });

  it("shows the page once an edit from outside the canvas mends it, its element still selected", async () => {
    await act(async () => session.select("second"));
    await write("second", BREAKS);
    await settle();
    expect(message()).not.toBeNull();
    expect(session.ui.getState().nodeId).toBe("second");

    await write("second", "Open daily");
    await settle();
    expect(message()).toBeNull();
    expect(notes()).toEqual(["Welcome", "Open daily"]);
    expect(session.ui.getState().nodeId).toBe("second");
  });

  it("tries a page that still fails once for each change, then waits", async () => {
    await write("second", BREAKS);
    await settle();
    const before = reportError.mock.calls.length;
    await write("first", "Hello");
    await settle();
    expect(message()).not.toBeNull();
    expect(reportError.mock.calls.length).toBe(before + 1);

    const drawn = failures;
    await settle(1_500);
    expect(failures).toBe(drawn);
    expect(message()).not.toBeNull();
  });

  it("still shows the page from Reload Page, keeping the selection", async () => {
    await act(async () => session.select("first"));
    await write("second", BREAKS);
    await settle();
    // Mended with no change to the document: nothing tells the message.
    const broken = library.components.Note;
    if (broken === undefined) throw new Error("No Note");
    const render = vi.spyOn(broken, "render").mockImplementation(() => <p className="t-note" />);
    await act(async () => container.querySelector<HTMLElement>("[role=alert] button")?.click());
    await settle();
    expect(message()).toBeNull();
    expect(session.ui.getState().nodeId).toBe("first");
    render.mockRestore();
  });

  it("tries nothing once the editor closes with a try waiting", async () => {
    await write("second", BREAKS);
    await settle();
    await write("first", "Hello");
    await settle();
    // Soon after a failed try: this one waits.
    await write("first", "Hello there");
    const drawn = failures;
    await act(async () => root.unmount());
    await settle(1_000);
    expect(failures).toBe(drawn);
  });
});
