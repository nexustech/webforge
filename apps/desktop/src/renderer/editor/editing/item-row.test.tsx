// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorLevelProvider, FieldRenderersProvider } from "@webforge/editor-ui";
import { createTextEditor } from "@webforge/engine";
import type { PageId } from "@webforge/model";
import { teamComponent, testImage, testNode } from "@webforge/model/testing";
import { describedText } from "@webforge/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../../shared/starter-site.js";
import { fieldRenderers } from "../../fields/index.js";
import { addMedia, imageFieldRenderer } from "../../media/index.js";
import { chooserForTest } from "../../testing/chooser.test-helper.js";
import { CODE_FOR_TEST, preferencesForTest, sessionWith } from "../../testing/fixtures.js";
import { storyPreloadApi } from "../../testing/story-preload.js";
import { currentPage } from "../editor-session.js";
import { createImagePickRequests } from "../image-picks.js";
import type { ItemRequests } from "../window-services.js";
import { EditPanelHost } from "./EditPanelHost.js";

// The row of an item in a list of the site's own component (#2942): its picture, link and rich text.

afterEach(cleanup);

const TEAM = teamComponent();
const SHOP = testImage("shop", { name: "shop.jpg", alt: "" });

/** The Edit panel for a Team cards with `members`, on a page with an "Opening times" section. */
function setUp(members: readonly object[]) {
  const site = starterSite();
  site.components[TEAM.id] = TEAM;
  site.pages[site.homePageId as PageId]?.doc.content.push(
    testNode(TEAM.type, "team", { members }),
    testNode("Section", "times", { layerName: "Opening times", content: [] }),
    testNode("Section", "other", { content: [] }),
  );
  const session = sessionWith(site);
  act(() => addMedia(session, [SHOP]));
  session.select("team");
  const imagePicks = createImagePickRequests();
  const itemToShow: ItemRequests = createStore(() => ({}));
  const renderers = {
    ...fieldRenderers({
      code: CODE_FOR_TEST,
      api: storyPreloadApi(),
      session,
      preferences: preferencesForTest(),
      imagePicks,
      itemToShow,
      createTextEditor,
    }),
    image: imageFieldRenderer({
      session,
      media: chooserForTest({ status: "canceled" }).media,
      notify: () => undefined,
      imageUrl: (item) => `test://${item.name}`,
      picks: imagePicks,
    }),
  };
  render(
    <FieldRenderersProvider renderers={renderers}>
      <EditorLevelProvider level="advanced">
        <EditPanelHost session={session} flush={vi.fn()} itemToShow={itemToShow} />
      </EditorLevelProvider>
    </FieldRenderersProvider>,
  );
  const node = (id: string) =>
    currentPage(session)?.doc.content.find((each) => each.props.id === id)?.props;
  const undone = session.history.entries().length;
  return {
    session,
    imagePicks,
    itemToShow,
    node,
    members: () => node("team")?.members as unknown as Record<string, unknown>[],
    labels: () =>
      session.history
        .entries()
        .slice(undone)
        .map(({ label }) => label),
    undo: () => act(() => void session.history.undo()),
    user: userEvent.setup({ delay: null }),
  };
}

const row = (name: string) => screen.getByRole("button", { name });
const isOpen = (name: string) => row(name).getAttribute("aria-expanded") === "true";

describe("an item's picture, link and rich text (#2942)", () => {
  it("chooses a picture and describes it, each a step named by the item and its field", async () => {
    const { user, members, labels, undo } = setUp([{ id: "a", name: "Rosa" }, { id: "b" }]);
    await user.click(row("Rosa"));
    await user.click(screen.getByRole("button", { name: "Photo Choose an Image…" }));
    await user.dblClick(screen.getByRole("option", { name: "shop.jpg" }));
    const alt = screen.getByLabelText("Alt text here");
    await user.type(alt, "Rosa kneading");
    fireEvent.blur(alt);

    expect(members()).toEqual([
      { id: "a", name: "Rosa", photo: { mediaId: "shop", alt: "Rosa kneading" } },
      { id: "b" },
    ]);
    expect(labels()).toEqual(["Changed Member photo", "Changed Member photo alt text"]);

    await user.click(screen.getByRole("button", { name: "Photo Remove Image" }));
    expect(members()[0]).toEqual({ id: "a", name: "Rosa" });
    undo();
    undo();
    undo();
    expect(members()[0]).toEqual({ id: "a", name: "Rosa" });
  });

  it("links to a section, giving it its anchor in the same step", async () => {
    const { user, members, node, labels, undo } = setUp([{ id: "a", name: "Rosa" }]);
    await user.click(row("Rosa"));
    await user.click(screen.getByRole("button", { name: "More Add Link…" }));
    const dialog = within(screen.getByRole("dialog", { name: "Link" }));
    await user.selectOptions(dialog.getByRole("combobox", { name: "Section" }), "Opening times");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    expect(members()[0]?.more).toMatchObject({ kind: "page", anchor: "opening-times" });
    expect(node("times")?.advanced).toMatchObject({ anchorId: "opening-times" });
    expect(labels()).toEqual(["Changed Member more"]);
    undo();
    expect(members()[0]).toEqual({ id: "a", name: "Rosa" });
    expect(node("times")?.advanced).toBeUndefined();
  });

  it("removes a link, leaving no trace of it in the item", async () => {
    const more = { kind: "url", href: "https://rosa.example" };
    const { user, members, labels } = setUp([{ id: "a", name: "Rosa", more }]);
    await user.click(row("Rosa"));
    await user.click(screen.getByRole("button", { name: "More Remove Link" }));
    expect(Object.keys(members()[0] ?? {})).toEqual(["id", "name"]);
    expect(labels()).toEqual(["Changed Member more"]);
  });

  it("writes rich text, a visit one step", async () => {
    const { user, members, labels, undo } = setUp([{ id: "a", name: "Rosa", bio: "<p>Baker</p>" }]);
    await user.click(row("Rosa"));
    const box = screen.getByRole<
      HTMLElement & { editor: { commands: { insertContentAt(at: number, text: string): boolean } } }
    >("textbox", { name: "Bio" });
    act(() => void box.editor.commands.insertContentAt(1, "Our "));
    act(() => void box.editor.commands.insertContentAt(1, "Hi. "));
    expect(members()[0]?.bio).toBe("<p>Hi. Our Baker</p>");
    expect(labels()).toEqual(["Edited Member bio"]);
    undo();
    expect(members()[0]?.bio).toBe("<p>Baker</p>");
    expect(box.textContent).toBe("Baker");
  });

  it("names a row by its rich text without its tags, and one with only a picture by its number", () => {
    setUp([
      { id: "a", bio: "<p>Up at <strong>four</strong></p>" },
      { id: "b", photo: { mediaId: "shop" } },
    ]);
    expect(row("Up at four")).toBeTruthy();
    expect(row("Member 2")).toBeTruthy();
  });

  it("isn't the picture the canvas's Edit asks for", async () => {
    const { user, imagePicks } = setUp([{ id: "a", name: "Rosa" }]);
    await user.click(row("Rosa"));
    act(() => imagePicks.request("team"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("a full list (#2942)", () => {
  const some = (count: number) => Array.from({ length: count }, (_, id) => ({ id: `m${id}` }));

  it("adds no more than are drawn, and says why", async () => {
    const { user, members } = setUp(some(99));
    const add = screen.getByRole("button", { name: "Add Member" });
    await user.click(add);
    expect(members()).toHaveLength(100);
    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(add)).toBe(
      "A list can hold 100 at most: you can add again when it has fewer.",
    );
    await user.click(add);
    expect(members()).toHaveLength(100);
  });
});

describe("a form field's choices, as full (#2942)", () => {
  it.each([100, 120])("says why Add is off with %i", (count) => {
    const site = starterSite();
    const options = Array.from({ length: count }, (_, id) => ({ id: `c${id}`, label: `${id}` }));
    site.pages[site.homePageId]?.doc.content.push(
      testNode("FormField", "size", { kind: "select", label: "Size", options }),
    );
    const session = sessionWith(site);
    session.select("size");
    render(<EditPanelHost session={session} flush={vi.fn()} />);
    const add = screen.getByRole("button", { name: /^Add / });
    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(add)).toBe(
      "A list can hold 100 at most: you can add again when it has fewer.",
    );
  });
});

describe("the item asked for (#2942)", () => {
  const ask = (requests: ItemRequests, id: string, nodeId = "team", list = "members") =>
    act(() => requests.setState({ item: { nodeId, list, id } }));

  it("has its row opened, again after it's closed, and one that has gone opens none", async () => {
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    const { user, itemToShow } = setUp([
      { id: "a", name: "Rosa" },
      { id: "b", name: "Tom" },
    ]);
    ask(itemToShow, "b");
    expect([isOpen("Rosa"), isOpen("Tom")]).toEqual([false, true]);
    expect(scrolled.mock.contexts.at(-1)).toBe(row("Tom").closest("li"));
    expect(itemToShow.getState().item).toBeUndefined();
    await user.click(row("Tom"));
    expect(isOpen("Tom")).toBe(false);
    ask(itemToShow, "b");
    expect(isOpen("Tom")).toBe(true);
    ask(itemToShow, "gone");
    expect([isOpen("Rosa"), isOpen("Tom")]).toEqual([false, false]);
  });

  it("is shown from another tab, in a closed group and past a search", async () => {
    const { user, itemToShow } = setUp([
      { id: "a", name: "Rosa" },
      { id: "b", name: "Tom" },
    ]);
    await user.click(screen.getByRole("tab", { name: "Advanced" }));
    expect(screen.queryByRole("button", { name: "Tom" })).toBeNull();
    ask(itemToShow, "b");
    expect(isOpen("Tom")).toBe(true);

    await user.click(row("Items"));
    expect(screen.queryByRole("button", { name: "Rosa" })).toBeNull();
    ask(itemToShow, "a");
    expect(isOpen("Rosa")).toBe(true);

    await user.type(screen.getByRole("searchbox"), "padding");
    expect(screen.queryByRole("button", { name: "Tom" })).toBeNull();
    ask(itemToShow, "b");
    expect(isOpen("Tom")).toBe(true);
  });

  it("waits for its own element and its own list", () => {
    const { itemToShow } = setUp([{ id: "a", name: "Rosa" }]);
    ask(itemToShow, "a", "other");
    expect(isOpen("Rosa")).toBe(false);
    ask(itemToShow, "a", "team", "prices");
    expect(isOpen("Rosa")).toBe(false);
    expect(itemToShow.getState().item).toBeDefined();
  });

  it("opens once its list is shown", () => {
    const { session, itemToShow } = setUp([{ id: "a", name: "Rosa" }]);
    act(() => session.select("times"));
    ask(itemToShow, "a");
    act(() => session.select("team"));
    expect(isOpen("Rosa")).toBe(true);
  });
});
