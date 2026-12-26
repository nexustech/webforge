// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { NodeDoc } from "@webforge/model";
import { createFakeEngine, scaledTestTimeout } from "@webforge/test-utils/renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_PREFERENCES } from "../shared/ipc/prefs.js";
import { starterSite } from "../shared/starter-site.js";
import { App } from "./App.js";
import type { EditPanelHostProps } from "./editor/editing/EditPanelHost.js";
import type { EditorSession } from "./editor/editor-session.js";
import { useDocument, useUi } from "./editor/use-document.js";
import { fakePreloadApi } from "./testing/preload.js";

// A panel that fails to draw, in the whole window (#2870): its message goes by itself once another
// element is chosen, or what's wrong is undone. Nothing in the app breaks a panel, so the Edit
// panel is made to, for a heading that says so.

vi.setConfig({ testTimeout: scaledTestTimeout(30_000) });

const BREAKS = "breaks the panel";
let session: EditorSession | undefined;

vi.mock("./editor/editing/EditPanelHost.js", async (original) => {
  const module = await original<typeof import("./editor/editing/EditPanelHost.js")>();
  return {
    ...module,
    EditPanelHost: (props: EditPanelHostProps) => {
      session = props.session;
      const { pageId, nodeId } = useUi(props.session, (ui) => ui);
      const text = useDocument(
        props.session,
        (site) =>
          site.pages[pageId]?.doc.content.find((each) => each.props.id === nodeId)?.props.text,
      );
      if (text === BREAKS) throw new Error("A heading that breaks the panel");
      return <module.EditPanelHost {...props} />;
    },
  };
});

beforeEach(() => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const heading = (id: string, text: string): NodeDoc => ({ type: "Heading", props: { id, text } });

function open(): EditorSession {
  const site = structuredClone(starterSite());
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("No home page");
  home.doc.content = [heading("broken", BREAKS), heading("fine", "Opening hours")];
  render(
    <App
      api={fakePreloadApi({
        canvas: { compileCss: async () => ({ status: "failed" as const, retry: false }) },
      })}
      info={{ name: "Webforge", version: "1.2.0" }}
      preferences={DEFAULT_PREFERENCES}
      createEngine={createFakeEngine}
      loaded={{ site } as never}
    />,
  );
  if (session === undefined) throw new Error("No session");
  return session;
}
const right = () => within(screen.getByRole("region", { name: "Right panels" }));
const failed = () => right().queryByRole("alert") !== null;

it("shows the Edit panel again when another element is chosen, or the change is undone", () => {
  const open_ = open();
  act(() => open_.select("broken"));
  expect(failed()).toBe(true);
  act(() => open_.select("fine"));
  expect(failed()).toBe(false);
  expect(right().getByRole("textbox", { name: "Text" })).toBeTruthy();

  act(() =>
    open_.edit("props", "Edited Heading text", (draft) => {
      const node = draft.pages[draft.homePageId]?.doc.content[1];
      if (node !== undefined) node.props.text = BREAKS;
    }),
  );
  expect(failed()).toBe(true);
  fireEvent.keyDown(document.body, { key: "z", code: "KeyZ", ctrlKey: true });
  expect(failed()).toBe(false);
  expect(right().getByRole("textbox", { name: "Text" })).toBeTruthy();
});
