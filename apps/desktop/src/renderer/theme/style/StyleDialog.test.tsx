// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { dialogHasChanges } from "@webforge/editor-ui";
import type { NodeDoc } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { starterSite } from "../../../shared/starter-site.js";
import { undoReachesSite } from "../../editor/dialog-keys.js";
import { preferencesForTest, sessionWith } from "../../testing/fixtures.js";
import { followersOf } from "../../testing/followers.test-helper.js";
import { itemCssForTest, themeAsksForTest } from "../../testing/theme-fixtures.js";
import { StyleDialog } from "./StyleDialog.js";
import type { StyleScope } from "./style-apply.js";
import { openStyle } from "./style-apply.js";
import { createStyleDialog } from "./style-state.js";

afterEach(cleanup);

const button = (id: string): NodeDoc => ({
  type: "Button",
  props: { id, label: "Book", link: "about" },
});

/**
 * The dialog open on the Button `styled` of a page with another Button, previews recorded, its
 * changes applying to `scope`.
 */
function setUp(editorLevel: "simple" | "advanced" = "simple", scope: StyleScope = "this") {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  home.doc.content = [
    { type: "Section", props: { id: "s", content: [button("styled"), button("plain")] } },
  ];
  const session = sessionWith(site);
  session.select("styled");
  const state = createStyleDialog();
  state.setState({ open: true, since: openStyle(session), scope });
  const previews = vi.fn((node: NodeDoc, device: string) => (
    <span data-testid={`preview-${device}`}>{String(node.props.lookShadow ?? "none")}</span>
  ));
  render(
    <StyleDialog
      session={session}
      state={state}
      asks={themeAsksForTest()}
      preferences={preferencesForTest({ preferences: { editorLevel } })}
      itemPreviews={previews}
      itemCss={itemCssForTest()}
    />,
  );
  const props = (id: string) => {
    const page = session.history.document.getState().pages[site.homePageId];
    const nodes = (page?.doc.content[0]?.props.content as NodeDoc[] | undefined) ?? [];
    return nodes.find((node) => node.props.id === id)?.props;
  };
  return {
    session,
    state,
    props,
    dialog: () => within(screen.getByRole("dialog", { name: "Style This Button" })),
    labels: () => session.history.entries().map((entry) => entry.label),
    user: userEvent.setup({ delay: null }),
  };
}

describe("StyleDialog (3.13a, CT-2)", () => {
  it("stays open, and applies, when the step it opened on drops off the front of the history (#1528 review)", async () => {
    const { dialog, session, state, props, labels, user } = setUp();
    session.edit("page", "Renamed page", (draft) => {
      const home = draft.pages[draft.homePageId];
      if (home !== undefined) home.title = "Start";
    });
    const opened = session.history.entries().at(-1)?.id ?? null;
    act(() => state.setState({ open: true, since: opened, scope: "this" }));
    // It edits the site as it goes, so Undo in it is the site's (#3262).
    expect(undoReachesSite(document)).toBe(true);

    // A long session in it: past the history's 200 steps, its first step is dropped.
    const shadows = ["small", "medium", "large"] as const;
    for (let step = 0; step < 205; step++) {
      session.edit("props", "Changed Button shadow", (draft) => {
        const nodes = Object.values(draft.pages)[0]?.doc.content[0]?.props.content as NodeDoc[];
        const node = nodes.find((each) => each.props.id === "styled");
        if (node !== undefined) node.props.lookShadow = shadows[step % shadows.length];
      });
    }
    expect(session.history.entries().some((entry) => entry.id === opened)).toBe(false);
    // Nothing was undone: it's still open, and its Apply still makes its changes one step.
    expect(state.getState().open).toBe(true);
    await user.click(dialog().getByRole("button", { name: "Apply" }));
    expect(state.getState().open).toBe(false);
    expect(props("styled")?.lookShadow).toBe(shadows[204 % shadows.length]);
    expect(labels().at(-1)).toMatch(/^Styled/);
  });
  it("closes once the step it opened on is undone, as a notice's Undo can from inside it (#1528)", () => {
    const { session, state } = setUp();
    session.edit("page", "Renamed page", (draft) => {
      const home = draft.pages[draft.homePageId];
      if (home !== undefined) home.title = "Start";
    });
    const opened = session.history.entries().at(-1)?.id ?? null;
    act(() => state.setState({ open: true, since: opened, scope: "this" }));
    expect(screen.queryByRole("dialog")).not.toBeNull();

    // An Undo of that step, or of an earlier one, takes back what the dialog did with it.
    act(() => {
      session.history.jumpTo(null);
    });
    expect(state.getState().open).toBe(false);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("shows the item's Appearance fields with their sources, and previews it on Desktop and Mobile", async () => {
    const { dialog, session } = setUp();

    expect(dialog().getByRole("button", { name: "Appearance" })).toBeTruthy();
    expect(dialog().queryByRole("tab")).toBeNull();
    expect(dialog().getByTestId("preview-desktop").textContent).toBe("none");
    expect(dialog().getByTestId("preview-mobile")).toBeTruthy();
    session.edit("props", "Changed Button shadow", (draft) => {
      const nodes = Object.values(draft.pages)[0]?.doc.content[0]?.props.content as NodeDoc[];
      const node = nodes.find((each) => each.props.id === "styled");
      if (node !== undefined) node.props.lookShadow = "large";
    });
    // 3.12's provenance: where each value comes from.
    await vi.waitFor(() =>
      expect(document.querySelector('[data-field="lookShadow"] [data-source]')?.textContent).toBe(
        "Set here",
      ),
    );
  });

  it("shows a change in the preview at once, and applies it to every one on the page as one step", async () => {
    const { dialog, session, state, props, labels, user } = setUp();
    session.edit("props", "Changed Button shadow", (draft) => {
      const nodes = Object.values(draft.pages)[0]?.doc.content[0]?.props.content as NodeDoc[];
      const node = nodes.find((each) => each.props.id === "styled");
      if (node !== undefined) node.props.lookShadow = "large";
    });

    await vi.waitFor(() =>
      expect(dialog().getByTestId("preview-desktop").textContent).toBe("large"),
    );
    await user.click(dialog().getByRole("button", { name: "Change" }));
    const scopes = within(dialog().getByRole("group", { name: "Where it applies" }));
    const page = scopes.getByRole("radio", { name: /^Every Button on this page/ });
    expect(document.getElementById(page.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "1 other",
    );
    await user.click(page);
    // Chosen, the choices close to their one line again.
    expect(dialog().getByText("Applies to: Every Button on this page")).toBeTruthy();
    await user.click(dialog().getByRole("button", { name: "Apply" }));

    expect(state.getState().open).toBe(false);
    expect(props("plain")?.lookShadow).toBe("large");
    expect(labels()).toEqual(["Styled every Button on this page"]);
  });

  it("has nothing to lose as the window closes: its changes are in the site, though Esc asks (#3244)", async () => {
    const { session, state, user } = setUp();
    act(() =>
      session.edit("props", "Changed Button shadow", (draft) => {
        const nodes = Object.values(draft.pages)[0]?.doc.content[0]?.props.content as NodeDoc[];
        const node = nodes.find((each) => each.props.id === "styled");
        if (node !== undefined) node.props.lookShadow = "large";
      }),
    );
    expect(dialogHasChanges()).toBe(false);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog", { name: "Discard your changes?" })).toBeTruthy();
    expect(state.getState().open).toBe(true);
  });

  it("takes its changes back on Cancel", async () => {
    const { dialog, session, state, props, user } = setUp();
    session.edit("props", "Changed Button shadow", (draft) => {
      const nodes = Object.values(draft.pages)[0]?.doc.content[0]?.props.content as NodeDoc[];
      const node = nodes.find((each) => each.props.id === "styled");
      if (node !== undefined) node.props.lookShadow = "large";
    });

    await user.click(dialog().getByRole("button", { name: "Cancel" }));

    expect(state.getState().open).toBe(false);
    expect(props("styled")?.lookShadow).toBeUndefined();
  });

  it("offers the theme's colours and another colour of its own in either mode (ST-6, TC-2)", () => {
    setUp();
    expect(screen.getAllByRole("radio", { name: "Another colour…" }).length).toBeGreaterThan(0);
    cleanup();

    setUp("advanced");
    expect(screen.getAllByRole("radio", { name: "Another colour…" }).length).toBeGreaterThan(0);
  });

  it("has a CSS tab beside the groups in Advanced mode only (3.14)", async () => {
    const { dialog, user } = setUp("advanced");

    await user.click(dialog().getByRole("tab", { name: "CSS" }));
    expect(await dialog().findByText('<a class="btn">Book</a>')).toBeTruthy();
    await user.click(dialog().getByRole("tab", { name: "Style" }));
    expect(dialog().getByRole("button", { name: "Appearance" })).toBeTruthy();

    cleanup();
    const simple = setUp("simple");
    expect(simple.dialog().queryByRole("tab")).toBeNull();
  });

  it("follows nothing of the document or the selection while it's closed (R9)", () => {
    const session = sessionWith(starterSite());
    const followers = [followersOf(session.history.document), followersOf(session.ui)];
    const state = createStyleDialog();
    render(
      <StyleDialog
        session={session}
        state={state}
        asks={themeAsksForTest()}
        preferences={preferencesForTest()}
        itemPreviews={() => null}
        itemCss={itemCssForTest()}
      />,
    );

    expect(followers.map((count) => count())).toEqual([0, 0]);
  });

  it("says where it applies on one line, and offers the four places on Change (H3)", async () => {
    const { dialog, user } = setUp();
    expect(dialog().getByText("Applies to: This Button only")).toBeTruthy();
    expect(dialog().queryByRole("group", { name: "Where it applies" })).toBeNull();
    const change = dialog().getByRole("button", { name: "Change" });
    expect(change.getAttribute("aria-expanded")).toBe("false");

    // Opened, the focus is on the one chosen.
    await user.click(change);
    const scopes = within(dialog().getByRole("group", { name: "Where it applies" }));
    expect(scopes.getAllByRole("radio").map((radio) => radio.getAttribute("value"))).toEqual([
      "this",
      "page",
      "site",
      "theme",
    ]);
    const chosen = scopes.getByRole("radio", { name: /^This Button only/ });
    expect(chosen).toHaveProperty("checked", true);
    expect(document.activeElement).toBe(chosen);

    // The arrows choose and leave them open; Escape closes them, not the dialog, and the focus is
    // back on Change.
    await user.keyboard("{ArrowDown}");
    expect(dialog().getByRole("group", { name: "Where it applies" })).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(dialog().queryByRole("group", { name: "Where it applies" })).toBeNull();
    expect(dialog().getByText("Applies to: Every Button on this page")).toBeTruthy();
    expect(document.activeElement).toBe(dialog().getByRole("button", { name: "Change" }));
  });

  it("says a place chosen before it opened, as Style Every… chooses one (H3)", () => {
    const { dialog } = setUp("simple", "site");
    expect(dialog().getByText("Applies to: Every Button on the site")).toBeTruthy();
  });

  it("previews one device at a time in a short window, drawing only the one shown (H3)", async () => {
    const height = vi.spyOn(window, "innerHeight", "get").mockReturnValue(600);
    try {
      const { dialog, user } = setUp();
      const devices = within(dialog().getByRole("radiogroup", { name: "Preview" }));
      expect(devices.getByRole("radio", { name: "Desktop" }).getAttribute("aria-checked")).toBe(
        "true",
      );
      expect(dialog().getByTestId("preview-desktop")).toBeTruthy();
      expect(dialog().queryByTestId("preview-mobile")).toBeNull();

      await user.click(devices.getByRole("radio", { name: "Mobile" }));
      expect(dialog().getByTestId("preview-mobile")).toBeTruthy();
      expect(dialog().queryByTestId("preview-desktop")).toBeNull();
    } finally {
      height.mockRestore();
    }
  });
});
