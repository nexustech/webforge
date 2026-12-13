// @vitest-environment happy-dom

import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EditorLevel } from "@webforge/editor-ui";
import { atLevel, simpleModeCodesIn } from "@webforge/editor-ui/simple-mode";
import type { OwnColor } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { siteWideForTest } from "../../testing/fixtures.js";
import { StudioOneOffColours, type StudioOneOffColoursProps } from "./StudioOneOffColours.js";

afterEach(cleanup);

const SKY: OwnColor = { id: "csky", name: "Sky", color: { l: 0.6, c: 0.17, h: 260 } };

/** The list with `props`, its callbacks recorded: in Advanced mode, which names each by its hex. */
function shown(props: Partial<StudioOneOffColoursProps> = {}, level: EditorLevel = "advanced") {
  const all: StudioOneOffColoursProps = {
    colours: [
      {
        hex: "#1f6feb",
        uses: [
          { key: "a", where: "Heading on “Home”", canShow: true },
          { key: "b", where: "Button in the Header", canShow: true },
        ],
      },
      { hex: "#c0392b", uses: [{ key: "c", where: "Text on “About”", canShow: true }] },
    ],
    own: [SKY],
    nearest: () => SKY,
    onAdd: vi.fn(async () => true),
    onUseNearest: vi.fn(),
    onShow: vi.fn(),
    saving: siteWideForTest(),
    ...props,
  };
  render(<StudioOneOffColours {...all} />, { wrapper: atLevel(level) });
  return { ...all, user: userEvent.setup({ delay: null }) };
}

describe("StudioOneOffColours (5.32, TC-4)", () => {
  it("lists every one-off with how often and where it's used, and goes to a use", async () => {
    const { onShow, user } = shown();
    const blue = screen.getByRole("listitem", { name: "#1f6feb" });
    expect(within(blue).getByText("Used 2 times")).toBeDefined();
    expect(
      within(screen.getByRole("listitem", { name: "#c0392b" })).getByText("Used once"),
    ).toBeDefined();
    const where = within(blue).getByRole("list", { name: "Where #1f6feb is used" });
    expect(
      within(where)
        .getAllByRole("button")
        .map((each) => each.textContent),
    ).toEqual(["Heading on “Home”", "Button in the Header"]);

    await user.click(
      within(where).getByRole("button", { name: "Show Button in the Header on the page" }),
    );
    expect(onShow).toHaveBeenCalledWith("#1f6feb", "b");
  });

  it("shows a use that can't be gone to as text, saying why", () => {
    shown({
      colours: [
        {
          hex: "#1f6feb",
          uses: [
            { key: "a", where: "Heading on “Home”", canShow: true },
            { key: "b", where: "Text in the shared section “Hours”", canShow: false },
          ],
        },
      ],
    });
    const where = screen.getByRole("list", { name: "Where #1f6feb is used" });
    expect(
      within(where)
        .getAllByRole("button")
        .map((each) => each.textContent),
    ).toEqual(["Heading on “Home”"]);
    expect(within(where).getAllByRole("listitem")[1]?.textContent).toBe(
      "Text in the shared section “Hours” (not on any page)",
    );
  });

  it("uses the nearest of the person's colours instead, or offers none while they have none", async () => {
    const { onUseNearest, user } = shown();
    await user.click(
      screen.getByRole("button", {
        name: "Use “Sky” Instead, the nearest of your colours, everywhere #c0392b is used",
      }),
    );
    expect(onUseNearest).toHaveBeenCalledWith("#c0392b");
    cleanup();

    shown({ own: [], nearest: () => undefined });
    expect(screen.queryByRole("button", { name: /nearest of your colours/ })).toBeNull();
  });

  it("adds one to the person's colours, named there and then", async () => {
    const { onAdd, user } = shown();
    const blue = screen.getByRole("listitem", { name: "#1f6feb" });
    await user.click(within(blue).getByRole("button", { name: "Add to Your Colours…" }));
    const name = within(blue).getByRole("textbox", { name: "Name" });
    expect((name as HTMLInputElement).value).toBe("Colour 2");
    await user.clear(name);
    await user.type(name, "Ocean");
    await user.click(within(blue).getByRole("button", { name: "Add to Your Colours" }));

    expect(onAdd).toHaveBeenCalledWith("#1f6feb", "Ocean");
    // Closed on the next render, which a loaded run can draw a moment later.
    await waitFor(() => expect(within(blue).queryByRole("textbox", { name: "Name" })).toBeNull());
  });

  it("says an add waits while a version is saved first, as a colour field does (#1949, #2011)", async () => {
    const { user } = shown({
      // A version being saved first, which the add waits for.
      saving: { savingFirst: () => true, subscribe: () => () => undefined },
      onAdd: () => new Promise<boolean>(() => undefined),
    });
    const blue = screen.getByRole("listitem", { name: "#1f6feb" });
    await user.click(within(blue).getByRole("button", { name: "Add to Your Colours…" }));
    const add = within(blue).getByRole("button", { name: "Add to Your Colours" });
    await user.click(add);

    const why = document.getElementById(add.getAttribute("aria-describedby") ?? "");
    expect(why?.textContent).toBe("Saving a version first.");
    expect(add.getAttribute("aria-disabled")).toBe("true");
  });

  it("says when the site uses its theme's colours only", () => {
    shown({ colours: [] });
    expect(screen.getByText("Your site uses only your theme's colours.")).toBeDefined();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("names each by its place in Simple mode, with no hex code (UI rules §8.3, #1738)", () => {
    shown({}, "simple");
    const list = screen.getByRole("list", { name: "Colours outside your theme" });
    expect(within(list).getByRole("listitem", { name: "Other colour 1" })).toBeTruthy();
    expect(within(list).getByRole("listitem", { name: "Other colour 2" })).toBeTruthy();
    expect(screen.getAllByRole("list", { name: "Where this colour is used" })).toHaveLength(2);
    expect(simpleModeCodesIn(document.body)).toEqual([]);
  });
});
