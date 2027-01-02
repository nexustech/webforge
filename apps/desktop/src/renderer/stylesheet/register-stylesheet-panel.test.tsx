// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { describedText } from "@webforge/test-utils";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import type { WebforgeApi } from "../../shared/webforge-api.js";
import { CodeEditor } from "../code-editor/index.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { preferencesForTest, registriesForTest, sessionWith } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { registerStylesheetPanel, STYLESHEET_PANEL_ID } from "./register-stylesheet-panel.js";

afterEach(cleanup);

// CodeMirror loads with the panel. Loaded once here, so no test waits on the import, which a busy
// run can take seconds over; the editor is still drawn after the panel, so each test waits for it.
beforeAll(async () => {
  const nothing = { variables: [], classes: [], ids: [] };
  render(
    <CodeEditor
      code=""
      language="css"
      label="First"
      onChange={() => undefined}
      names={() => nothing}
    />,
  );
  await screen.findByRole("textbox", { name: "First" }, { timeout: 30_000 });
  cleanup();
}, scaledTestTimeout(60_000));

/** The panel's editor, once CodeMirror has drawn it. */
const findEditor = () => screen.findByRole("textbox", { name: "Stylesheet (custom.css)" });

/** The panel as the area registers it, in `level` mode. */
function setUp(level: "simple" | "advanced", canvas: Partial<WebforgeApi["canvas"]> = {}) {
  const session = sessionWith();
  const { panels, commands } = registriesForTest();
  const preferences = preferencesForTest({
    preferences: { editorLevel: level },
  });
  const show = vi.spyOn(panels, "show");
  const api = fakePreloadApi({ canvas });
  const remove = registerStylesheetPanel({
    session,
    panels,
    commands,
    preferences,
    canvas: () => api.canvas,
    allowListConfirmed: createStore(() => false),
  });
  return { session, panels, commands, preferences, show, remove };
}

describe("registerStylesheetPanel (CT-8, 6.8)", () => {
  it("puts the Stylesheet panel in the drawer in Advanced mode, and removes it", () => {
    const { panels, remove } = setUp("advanced");

    expect(panels.list()).toEqual([
      expect.objectContaining({
        id: STYLESHEET_PANEL_ID,
        slot: "drawer",
        title: "Stylesheet",
        advancedOnly: true,
      }),
    ]);
    remove();
    expect(panels.list()).toEqual([]);
  });

  it("shows the panel from Site › Stylesheet, there only in Advanced mode (#1016)", () => {
    const { commands, preferences, show } = setUp("simple");
    const ids = () => commands.list().map((command) => command.id);

    // Not in Simple mode's menus or command box at all, nor its CSS-only commands.
    expect(ids().some((id) => id === COMMAND_IDS.stylesheet || id.startsWith("stylesheet."))).toBe(
      false,
    );
    expect(commands.run(COMMAND_IDS.stylesheet)).toBe(false);

    act(() => preferences.change({ editorLevel: "advanced" }));
    expect(commands.get(COMMAND_IDS.stylesheet)).toMatchObject({ menu: "site" });
    expect(commands.run(COMMAND_IDS.stylesheet)).toBe(true);
    expect(show).toHaveBeenCalledWith(STYLESHEET_PANEL_ID);

    // Back to Simple mode: gone again, and a change of something else leaves them as they are.
    act(() => preferences.change({ editorLevel: "simple" }));
    expect(commands.get(COMMAND_IDS.stylesheet)).toBeUndefined();
    act(() => preferences.change({ editorLevel: "advanced" }));
    act(() => preferences.change({ theme: "dark" }));
    expect(commands.get(COMMAND_IDS.stylesheet)).toBeDefined();
  });

  it("draws the site's stylesheet in a code editor, with the buttons off until something is selected", async () => {
    const { panels, session } = setUp("advanced");
    act(() =>
      session.edit("props", "Edited site CSS", (draft) => {
        draft.code.css = ".hero { color: red; }";
      }),
    );
    const [panel] = panels.list();
    if (panel === undefined) throw new Error("No panel");
    const Panel = panel.component;
    render(<Panel />);

    // CodeMirror loads with the panel, never with the window.
    const editor = await findEditor();
    expect(editor.textContent).toBe(".hero { color: red; }");
    // Off with nothing selected, saying why to the keyboard too (#1677).
    for (const name of ["Target This Element", "Move This Look to CSS"]) {
      const button = screen.getByRole("button", { name });
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(describedText(button)).toBe(
        "Nothing selected: select an element on the canvas first.",
      );
    }
  });

  it("marks a rule nothing matches once the site's pages are read, without a key pressed (#1223)", async () => {
    const { panels, session } = setUp("advanced");
    act(() =>
      session.edit("props", "Edited site CSS", (draft) => {
        draft.code.css = ".nowhere { color: red; }";
      }),
    );
    const [panel] = panels.list();
    if (panel === undefined) throw new Error("No panel");
    const Panel = panel.component;
    const { container } = render(<Panel />);
    await findEditor();

    await waitFor(
      () => expect(container.querySelector(".cm-lintRange")?.textContent).toBe(".nowhere"),
      { timeout: 10_000 },
    );
  });

  it("turns both buttons off while a look is being moved, saying why, and on again after (#3213)", async () => {
    let answer: () => void = () => undefined;
    const { panels, session, commands } = setUp("advanced", {
      itemHtml: () =>
        new Promise((_, reject) => {
          answer = () => reject(new Error("gone"));
        }),
    });
    const said = vi.spyOn(toast, "error").mockImplementation(() => "");
    const home = session.history.document.getState().homePageId;
    act(() => {
      session.edit("props", "Edited look", (draft) => {
        const node = draft.pages[home]?.doc.content[0];
        if (node !== undefined) node.props.lookCorners = "large";
      });
      const [first] = session.history.document.getState().pages[home]?.doc.content ?? [];
      session.select(first?.props.id ?? "");
    });
    const [panel] = panels.list();
    if (panel === undefined) throw new Error("No panel");
    const Panel = panel.component;
    render(<Panel />);
    const both = () =>
      ["Target This Element", "Move This Look to CSS"].map((name) => {
        const button = screen.getByRole("button", { name });
        return button.getAttribute("aria-disabled") === "true" ? describedText(button) : "on";
      });
    expect(both()).toEqual(["on", "on"]);

    act(() => void commands.run(COMMAND_IDS.stylesheetMoveLook));
    const why = t("stylesheet.writing");
    expect(both()).toEqual([why, why]);
    await act(async () => answer());
    await vi.waitFor(() => expect(both()).toEqual(["on", "on"]));
    said.mockRestore();
  });

  it("puts the caret in a targeted rule once, not again when the panel reopens after Undo", async () => {
    const { panels, session, commands } = setUp("advanced");
    const home = session.history.document.getState().homePageId;
    const [first] = session.history.document.getState().pages[home]?.doc.content ?? [];
    if (first === undefined) throw new Error("Nothing on the home page");
    act(() => {
      session.edit("props", "Set anchor", (draft) => {
        const node = draft.pages[home]?.doc.content[0];
        if (node !== undefined) node.props.advanced = { anchorId: "welcome" };
      });
      session.select(first.props.id);
    });
    const [panel] = panels.list();
    if (panel === undefined) throw new Error("No panel");
    const Panel = panel.component;
    const editorBox = findEditor;

    // Target This Element: the rule, and the caret in it.
    const shown = render(<Panel />);
    await act(async () => {
      commands.run("stylesheet.target");
    });
    const editor = await editorBox();
    await waitFor(() => expect(editor.textContent).toContain("#welcome {"));
    await waitFor(() => expect(editor.contains(document.activeElement)).toBe(true));

    // Closed, the rule undone, then opened again: the old caret is gone, nothing throws.
    shown.unmount();
    act(() => session.history.undo());
    (document.activeElement as HTMLElement | null)?.blur();
    render(<Panel />);
    const reopened = await editorBox();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(reopened.textContent).toBe("");
    expect(reopened.contains(document.activeElement)).toBe(false);
  });

  it.each([
    [COMMAND_IDS.stylesheetTarget, "stylesheet.target.failed"],
    [COMMAND_IDS.stylesheetMoveLook, "stylesheet.move.failed"],
  ] as const)(
    "says so once when the canvas's styles couldn't be read, pressed twice, and again after: %s (#3138, #3162)",
    async (id, words) => {
      const said = vi.spyOn(toast, "error").mockImplementation(() => "");
      const fails = () => Promise.reject(new Error("gone"));
      const { session, commands } = setUp("advanced", { classCss: fails, itemHtml: fails });
      const home = session.history.document.getState().homePageId;
      const [first] = session.history.document.getState().pages[home]?.doc.content ?? [];
      if (first === undefined) throw new Error("Nothing on the home page");
      act(() => {
        // A look of its own, which is what moves.
        session.edit("props", "Edited look", (draft) => {
          const node = draft.pages[home]?.doc.content[0];
          if (node !== undefined) node.props.lookCorners = "large";
        });
        session.select(first.props.id);
      });

      commands.run(id);
      commands.run(id);
      // Both wait for it, and say why.
      const both = () =>
        [COMMAND_IDS.stylesheetTarget, COMMAND_IDS.stylesheetMoveLook].map(
          (each) => commands.get(each)?.disabledReason,
        );
      const why = t("stylesheet.writing");
      expect(both()).toEqual([why, why]);
      await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
      expect(both()).toEqual([undefined, undefined]);
      expect(said.mock.calls).toEqual([[t(words)]]);

      commands.run(id);
      await vi.waitFor(() => expect(said).toHaveBeenCalledTimes(2));
      said.mockRestore();
    },
  );
});
