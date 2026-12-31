// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LOADING_DELAY_MS, toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { sessionWith } from "../../testing/fixtures.js";
import type { ItemCssApi } from "../item-css.js";
import { ItemCssView } from "./ItemCssView.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The canvas styles worker, writing `html` for the item and a rule for each class. */
function fakeApi(
  html: string | null = '<h2 class="text-primary p-4">Fresh bread</h2>',
): ItemCssApi {
  return {
    itemHtml: vi.fn(async () => ({ status: "html" as const, html })),
    classCss: vi.fn(async (_theme, classes: readonly string[]) => ({
      status: "css" as const,
      css: classes.map((name) =>
        name === "text-primary" ? ".text-primary { color: var(--color-primary); }" : `.${name} {}`,
      ),
    })),
  };
}

function setUp(api = fakeApi(), drawings = createStore(() => 0)) {
  const session = sessionWith();
  const nodeId =
    session.history.document.getState().pages[session.ui.getState().pageId]?.doc.content[0]?.props
      .id;
  if (typeof nodeId !== "string") throw new Error("no section");
  session.select(nodeId);
  const copyText = vi.fn(async () => null);
  const openCustomCode = vi.fn();
  render(
    <ItemCssView
      session={session}
      api={api}
      drawings={drawings}
      copyText={copyText}
      groups={[{ field: "lookColor", classes: "text-primary!" }]}
      labelOf={(field) => (field === "lookColor" ? "Text colour" : field)}
      onOpenStylesheet={openCustomCode}
    />,
  );
  return { session, api, copyText, openCustomCode };
}

describe("ItemCssView (3.14)", () => {
  it("shows the item's markup, its classes by control with their tokens, and their rules", async () => {
    setUp();

    expect(await screen.findByText('<h2 class="text-primary p-4">Fresh bread</h2>')).toBeDefined();
    const classes = screen.getByRole("region", { name: "Classes by control" });
    expect(within(classes).getByText("Text colour")).toBeDefined();
    expect(within(classes).getByText("text-primary!")).toBeDefined();
    const rules = screen.getByRole("region", { name: "Stylesheet rules" });
    expect(rules.textContent).toContain(".text-primary { color: var(--color-primary); }");
    // It says it's read only, and where CSS of the person's own goes.
    expect(screen.getByText(/Read only/)).toBeDefined();
  });

  it("copies each part, and opens the Stylesheet panel", async () => {
    const { copyText, openCustomCode } = setUp();
    await screen.findByText('<h2 class="text-primary p-4">Fresh bread</h2>');

    await userEvent.click(screen.getByRole("button", { name: "Copy Markup" }));
    expect(copyText).toHaveBeenCalledWith('<h2 class="text-primary p-4">Fresh bread</h2>');
    expect(await screen.findByText("Copied")).toBeDefined();
    // Named by what it shows while it says so (WCAG 2.5.3).
    expect(screen.getByRole("button", { name: "Copied" })).toBeDefined();
    await userEvent.click(screen.getByRole("button", { name: "Copy Classes by control" }));
    expect(copyText).toHaveBeenLastCalledWith("Text colour: text-primary!");
    await userEvent.click(screen.getByRole("button", { name: "Open Stylesheet" }));
    expect(openCustomCode).toHaveBeenCalled();
  });

  it("says so when a part couldn't be copied, and never that it was (#3138)", async () => {
    const said = vi.spyOn(toast, "error").mockImplementation(() => "");
    const { copyText } = setUp();
    copyText.mockRejectedValueOnce(new Error("busy"));
    await screen.findByText('<h2 class="text-primary p-4">Fresh bread</h2>');

    await userEvent.click(screen.getByRole("button", { name: "Copy Markup" }));

    await vi.waitFor(() => expect(said).toHaveBeenCalledWith(t("site.clipboard.copyFailed")));
    expect(screen.queryByText("Copied")).toBeNull();
  });

  it("asks again once the item changes", async () => {
    const { session, api } = setUp();
    await screen.findByText('<h2 class="text-primary p-4">Fresh bread</h2>');
    vi.mocked(api.itemHtml).mockResolvedValue({ status: "html", html: "<h2>Cakes</h2>" });

    act(() => {
      session.edit("props", "Edited", (draft) => {
        draft.settings.general.name = "Rosa's";
      });
    });

    expect(await screen.findByText("<h2>Cakes</h2>")).toBeDefined();
  });

  it("asks again once a component of the site's own is drawn (#2163)", async () => {
    const api = fakeApi("");
    const drawings = createStore(() => 0);
    setUp(api, drawings);
    await screen.findByText(/can’t be shown/);
    vi.mocked(api.itemHtml).mockResolvedValue({ status: "html", html: "<h2>Cakes</h2>" });

    act(() => drawings.setState(1, true));

    expect(await screen.findByText("<h2>Cakes</h2>")).toBeDefined();
  });

  it("shows another item's CSS only once it has it, not the last item's", async () => {
    const { session, api } = setUp();
    await screen.findByText('<h2 class="text-primary p-4">Fresh bread</h2>');
    const other = Promise.withResolvers<Awaited<ReturnType<typeof api.itemHtml>>>();
    vi.mocked(api.itemHtml).mockReturnValue(other.promise);

    vi.useFakeTimers();
    act(() => session.select("other"));

    expect(screen.queryByText('<h2 class="text-primary p-4">Fresh bread</h2>')).toBeNull();
    // Said once it has taken a second, as every loading line is (#2009).
    await act(async () => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByText("Writing the CSS…")).toBeDefined();
    vi.useRealTimers();
    expect(screen.queryByText('<h2 class="text-primary p-4">Fresh bread</h2>')).toBeNull();
    other.resolve({ status: "html", html: "<p>Other</p>" });
    expect(await screen.findByText("<p>Other</p>")).toBeDefined();
    expect(screen.queryByText("Writing the CSS…")).toBeNull();
  });

  it("says what it found in a status already there, so it's read out (#2009)", async () => {
    const api = fakeApi();
    const written = Promise.withResolvers<Awaited<ReturnType<ItemCssApi["itemHtml"]>>>();
    vi.mocked(api.itemHtml).mockReturnValue(written.promise);
    setUp(api);
    const waiting = screen.getAllByRole("status");
    written.resolve({ status: "html", html: "" });
    const said = await screen.findByText(
      "This item is hidden here or can’t be shown, so the export leaves it out.",
    );
    expect(waiting).toContain(said);
  });

  it("says when the item is hidden", async () => {
    setUp(fakeApi(""));

    expect(
      await screen.findByText(
        "This item is hidden here or can’t be shown, so the export leaves it out.",
      ),
    ).toBeDefined();
  });
});
