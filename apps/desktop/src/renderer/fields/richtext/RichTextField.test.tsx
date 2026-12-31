// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster, withKeys } from "@webforge/editor-ui";
import { createTextEditor } from "@webforge/engine";
import { reason, t } from "@webforge/i18n";
import { MAX_TEXT_LENGTH } from "@webforge/site-components";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { currentPage } from "../../editor/editor-session.js";
import { openedDialog } from "../../shell/opened-dialog.test-helper.js";
import { sessionWith } from "../../testing/fixtures.js";
import { richTextField } from "./field.js";

afterEach(cleanup);

/** What the test needs of the Tiptap editor, which keeps itself on its box. */
type Typing = {
  readonly commands: {
    insertContentAt(at: number, text: string): boolean;
    setTextSelection(at: number | { from: number; to: number }): boolean;
  };
  getHTML(): string;
};

/** The field on `text`, its value kept as the Edit panel keeps it, and what it reported. */
function shown(text: unknown, off = false) {
  const session = sessionWith();
  session.edit("insert", "Added", (draft) => {
    draft.pages[draft.homePageId]?.doc.content.push({
      type: "Section",
      props: { id: "times", layerName: "Opening times", content: [] },
    });
  });
  const RichText = richTextField({ session, createTextEditor });
  const changes: unknown[] = [];
  const onCommit = vi.fn();
  let set: (value: unknown) => void = () => undefined;
  function Host() {
    const [value, setValue] = useState(text);
    set = setValue;
    return (
      <>
        <span id="label">Description</span>
        <RichText
          id="field"
          labelId="label"
          field={{ kind: "richtext", label: "Description", maxLength: MAX_TEXT_LENGTH }}
          value={value}
          onChange={(next) => {
            changes.push(next);
            setValue(typeof next === "string" ? next : (next as { text: string }).text);
          }}
          onCommit={onCommit}
          {...(off
            ? { disabled: true as const, disabledReason: reason("canvas.richText.noText") }
            : {})}
        />
        <button type="button">Elsewhere</button>
      </>
    );
  }
  const { unmount } = render(<Host />);
  const box = screen.getByRole<HTMLElement & { editor: Typing }>("textbox", {
    name: "Description",
  });
  const select = (from: number, to: number) =>
    act(() => void box.editor.commands.setTextSelection({ from, to }));
  return {
    session,
    box,
    changes,
    onCommit,
    select,
    setValue: (value: unknown) => act(() => set(value)),
    remove: unmount,
    user: userEvent.setup({ delay: null }),
  };
}

const button = (name: string) => screen.getByRole("button", { name });

describe("RichTextField (#2853)", () => {
  it("reports each change, and nothing as it opens or is given another text", () => {
    const { box, changes, setValue } = shown("Our <b>bread</b>");
    expect(changes).toEqual([]);
    setValue("<p>Cakes</p>");
    expect(box.textContent).toBe("Cakes");
    expect(changes).toEqual([]);
    act(() => void box.editor.commands.insertContentAt(6, "!"));
    expect(changes).toEqual(["<p>Cakes!</p>"]);
    // An Undo of it.
    setValue("<p>Cakes</p>");
    expect(box.textContent).toBe("Cakes");
    expect(changes).toHaveLength(1);
  });

  it("formats the selected text from its bar, and shows what's on", async () => {
    const { changes, select, user } = shown("<p>Our bread</p>");
    select(5, 10);
    await user.click(button("Bold"));
    expect(changes).toEqual(["<p>Our <strong>bread</strong></p>"]);
    expect(button("Bold").getAttribute("aria-pressed")).toBe("true");
    await user.selectOptions(screen.getByRole("combobox", { name: "Text colour" }), "Accent");
    expect(changes.at(-1)).toMatch(/<span class="[^"]+">/);
    await user.click(button("Bulleted list"));
    expect(changes.at(-1)).toMatch(/^<ul><li>/);
  });

  it("is left when the focus leaves it, not as it goes to its bar", async () => {
    const { box, onCommit, select, user } = shown("<p>Our bread</p>");
    act(() => box.focus());
    select(5, 10);
    await user.click(button("Bold"));
    act(() => screen.getByRole("combobox", { name: "Highlight" }).focus());
    expect(onCommit).not.toHaveBeenCalled();
    act(() => button("Elsewhere").focus());
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it("links the text to a section, with the anchor it needs in the same change", async () => {
    const { session, box, changes, onCommit, select, user } = shown("<p>Our bread</p>");
    act(() => box.focus());
    select(5, 10);
    await user.click(button("Link…"));
    const dialog = await openedDialog("Link");
    const page = currentPage(session);
    await user.selectOptions(dialog.getByRole("combobox", { name: "Section" }), "Opening times");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0]).toEqual({
      text: expect.stringMatching(/^<p>Our <a href="webforge:page\/[^"]+">bread<\/a><\/p>$/),
      anchor: { pageId: page?.id, nodeId: "times", anchorId: expect.any(String) },
    });
    expect(onCommit).not.toHaveBeenCalled();
    // The next change has none to give.
    act(() => void box.editor.commands.insertContentAt(1, "All "));
    expect(changes[1]).toMatch(/^<p>All Our <a /);
  });

  it("gives no anchor for a link refused as the text would be too long", async () => {
    const { box, changes, select, user } = shown(`<p>${"a".repeat(MAX_TEXT_LENGTH - 10)}</p>`);
    act(() => box.focus());
    select(1, 5);
    await user.click(button("Link…"));
    const dialog = await openedDialog("Link");
    await user.selectOptions(dialog.getByRole("combobox", { name: "Section" }), "Opening times");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(screen.getByRole("status").textContent).toContain("Too long"));
    expect(changes).toEqual([]);
    // Nor for a later change without the link.
    act(() => void box.editor.commands.insertContentAt(1, "b"));
    expect(changes).toEqual([expect.stringMatching(/^<p>ba/)]);
  });

  it("links nothing in a text that changed meanwhile, says so and forgets the anchor (#3104)", async () => {
    const { session, changes, box, select, setValue, user } = shown("<p>Our bread</p>");
    render(<Toaster theme="light" />);
    act(() => box.focus());
    select(5, 10);
    await user.click(button("Link…"));
    const dialog = await openedDialog("Link");
    await user.selectOptions(dialog.getByRole("combobox", { name: "Section" }), "Opening times");
    setValue("<p>All of our cakes</p>");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await screen.findByText(t("link.textChanged"));
    expect(box.editor.getHTML()).toBe("<p>All of our cakes</p>");
    expect(changes).toEqual([]);
    // A later change that has the section's address, pasted say, brings no anchor of that link's.
    const href = `webforge:page/${currentPage(session)?.id}#opening-times`;
    act(() => void box.editor.commands.insertContentAt(1, `<a href="${href}">Times</a>`));
    expect(changes).toEqual([expect.stringContaining(href)]);
  });

  it("says a link wasn't saved when its field goes while it's chosen (#3104)", async () => {
    const { box, remove, select, user } = shown("<p>Our bread</p>");
    render(<Toaster theme="light" />);
    act(() => box.focus());
    select(5, 10);
    await user.click(button("Link…"));
    await openedDialog("Link");
    remove();
    await screen.findByText(t("link.textChanged"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says why Link… and Remove link are off, Remove link staying in its place", () => {
    const { select } = shown('<p>Our <a href="https://a.example">bread</a></p>');
    select(2, 2);
    expect(button("Link…").getAttribute("aria-disabled")).toBe("true");
    expect(button("Remove link").getAttribute("aria-disabled")).toBe("true");
    select(7, 7);
    expect(button("Link…").getAttribute("aria-disabled")).toBe("false");
    expect(button("Remove link").getAttribute("aria-disabled")).toBe("false");
  });

  it("names each button's key in its tooltip, as the shortcut sheet does", async () => {
    const { user } = shown("<p>Our bread</p>");
    for (const [name, keys] of [
      ["Bold", "Mod+B"],
      ["Italic", "Mod+I"],
      ["Underline", "Mod+U"],
      ["Link…", "Mod+K"],
    ] as const) {
      await user.hover(button(name));
      const tip = await screen.findByRole("tooltip");
      expect(tip.textContent).toContain(withKeys(name, keys));
      await user.unhover(button(name));
      await user.keyboard("{Escape}");
    }
  });

  it("tells its two colour menus apart by their tooltips, both on one colour", async () => {
    const { select, user } = shown("<p>Our bread</p>");
    select(5, 10);
    for (const name of ["Highlight", "Text colour"]) {
      const menu = screen.getByRole<HTMLSelectElement>("combobox", { name });
      await user.selectOptions(menu, "Brand");
      expect(menu.selectedOptions[0]?.textContent).toBe("Brand");
      // Off it and back: choosing left the pointer there.
      await user.unhover(menu);
      await user.hover(menu);
      expect((await screen.findByRole("tooltip")).textContent).toBe(name);
      await user.unhover(menu);
      await user.keyboard("{Escape}");
    }
  });

  it("puts the caret in the box as its label is clicked, but not while it's off", async () => {
    const { box, user } = shown("<p>Bread</p>");
    await user.click(screen.getByText("Description"));
    expect(document.activeElement).toBe(box);
    cleanup();
    const off = shown("<p>Bread</p>", true);
    await off.user.click(screen.getByText("Description"));
    expect(document.activeElement).not.toBe(off.box);
  });

  it("says how much of its room is used once most is, and that a longer text was refused", async () => {
    const { box, changes } = shown("<p>Bread</p>");
    const note = () => screen.getByRole("status").textContent;
    expect(note()).toBe("");
    act(() => void box.editor.commands.insertContentAt(6, "a".repeat(17_000)));
    expect(note()).toContain("85%");
    expect(box.getAttribute("aria-describedby")).toContain("field-length");
    act(() => void box.editor.commands.insertContentAt(6, "a".repeat(5000)));
    await vi.waitFor(() => expect(note()).toContain("Too long"));
    expect(changes).toHaveLength(1);
  });

  it("is off with its bar, and says why", () => {
    const { box } = shown("<p>Bread</p>", true);
    expect(box.getAttribute("contenteditable")).toBe("false");
    expect(box.getAttribute("aria-disabled")).toBe("true");
    expect(button("Bold").getAttribute("aria-disabled")).toBe("true");
  });
});
