// @vitest-environment happy-dom

import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MenuPoint } from "@webforge/editor-ui";
import { menusFadeOut } from "@webforge/editor-ui/testing";
import { reason } from "@webforge/i18n";
import { describedText } from "@webforge/test-utils";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { currentPage } from "../editor/editor-session.js";
import type { Layer } from "../editor/layers.js";
import { CommandRegistryProvider } from "../shell/command-context.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { createCommandRegistry } from "../shell/commands.js";
import { sessionWith } from "../testing/fixtures.js";
import { CanvasElementMenu, type CanvasElementMenuProps } from "./CanvasElementMenu.js";
import { ElementMenu } from "./ElementMenu.js";

afterEach(cleanup);

/** The registry with the menu's commands, Save as shared section and Detach as given. */
function registry(shared: { save: boolean; detach: boolean }) {
  const commands = createCommandRegistry();
  const run = vi.fn();
  commands.register({
    id: COMMAND_IDS.duplicate,
    label: "Duplicate",
    run: () => run("duplicate"),
  });
  commands.register({
    id: COMMAND_IDS.saveSharedSection,
    label: "Save as Shared Section…",
    ...(shared.save
      ? {}
      : { enabled: false, disabledReason: reason("canvas.saveSharedSection.none") }),
    run: () => run("save"),
  });
  commands.register({
    id: COMMAND_IDS.detachSharedSection,
    label: "Detach from Shared Section",
    ...(shared.detach
      ? {}
      : { enabled: false, disabledReason: reason("canvas.sharedSection.selectCopy") }),
    run: () => run("detach"),
  });
  commands.register({
    id: COMMAND_IDS.selectSimilar,
    label: "Select Similar",
    run: () => run("similar"),
  });
  commands.register({
    id: COMMAND_IDS.selectParent,
    label: "Select Parent",
    run: () => run("parent"),
  });
  commands.register({
    id: COMMAND_IDS.delete,
    label: "Delete",
    enabled: false,
    disabledReason: reason("shell.disabled.noSelection"),
    run: () => run("delete"),
  });
  return { commands, run };
}

const menu = () => within(screen.getByRole("menu", { name: "Element actions" }));
const items = () =>
  menu()
    .getAllByRole("menuitem")
    .map((item) => [item.textContent, item.getAttribute("aria-disabled") === "true"]);

describe("ElementMenu (1.35)", () => {
  it("lists Rename, Duplicate, Save as shared section and Delete, as their commands allow", async () => {
    const { commands, run } = registry({ save: true, detach: false });
    const onRename = vi.fn();
    render(
      <CommandRegistryProvider registry={commands}>
        <ElementMenu at={{ x: 10, y: 20 }} onClose={vi.fn()} onRename={onRename} />
      </CommandRegistryProvider>,
    );

    expect(items()).toEqual([
      ["Rename", false],
      ["DuplicateCtrl+D", false],
      ["Save as Shared Section…", false],
      ["Select Similar", false],
      ["Select ParentCtrl+↑", false],
      ["DeleteNothing selected: select an element first.Delete", true],
    ]);
    await userEvent.click(menu().getByRole("menuitem", { name: /Duplicate/ }));
    expect(run).toHaveBeenCalledWith("duplicate");
  });

  it("selects the element's parent, on the canvas and in Layers alike (SP-9)", async () => {
    const { commands, run } = registry({ save: true, detach: false });
    render(
      <CommandRegistryProvider registry={commands}>
        <ElementMenu at={{ x: 10, y: 20 }} onClose={vi.fn()} onRename={vi.fn()} />
      </CommandRegistryProvider>,
    );

    await userEvent.click(menu().getByRole("menuitem", { name: /Select Parent/ }));
    expect(run).toHaveBeenCalledWith("parent");
  });

  it("renames once it has closed, as the menu was when Rename was chosen (R10)", async () => {
    const { commands } = registry({ save: true, detach: false });
    const rename = vi.fn();
    const onCloseFocus = vi.fn();
    // As on the canvas: closed, the menu has no layer, so no Rename, to offer any more.
    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <ElementMenu
          at={open ? { x: 0, y: 0 } : null}
          onClose={() => setOpen(false)}
          onRename={open ? rename : undefined}
          onCloseFocus={onCloseFocus}
        />
      );
    }
    render(
      <CommandRegistryProvider registry={commands}>
        <Host />
      </CommandRegistryProvider>,
    );

    await userEvent.click(menu().getByRole("menuitem", { name: "Rename" }));
    await waitFor(() => expect(rename).toHaveBeenCalledOnce());
    // The dialog has the focus: the menu doesn't give it back to where it was opened from.
    expect(onCloseFocus).not.toHaveBeenCalled();
  });

  it("offers Detach for a linked copy, and no Rename where there is no layer to name", () => {
    const { commands } = registry({ save: false, detach: true });
    render(
      <CommandRegistryProvider registry={commands}>
        <ElementMenu at={{ x: 0, y: 0 }} onClose={vi.fn()} onRename={undefined} />
      </CommandRegistryProvider>,
    );

    expect(items()).toEqual([
      // Off, saying why: with no layer, the element isn't on the page (#2251).
      ["RenameNot on this page: select an element on the page first.", true],
      ["DuplicateCtrl+D", false],
      ["Detach from Shared Section", false],
      ["Select Similar", false],
      ["Select ParentCtrl+↑", false],
      ["DeleteNothing selected: select an element first.Delete", true],
    ]);
  });

  it("says why Rename and a command are off, under each and to a screen reader (#1677)", () => {
    const { commands } = registry({ save: false, detach: false });
    commands.update(COMMAND_IDS.delete, {
      enabled: false,
      disabledReason: reason("shell.disabled.noSelection"),
    });
    render(
      <CommandRegistryProvider registry={commands}>
        <ElementMenu
          at={{ x: 0, y: 0 }}
          onClose={vi.fn()}
          onRename={undefined}
          renameReason={reason("canvas.rename.inLayers", { region: "Header" })}
        />
      </CommandRegistryProvider>,
    );
    const rename = menu().getByRole("menuitem", { name: "Rename" });
    const remove = menu().getByRole("menuitem", { name: /^Delete/ });

    expect(describedText(rename)).toBe("Part of the shared Header: rename it in Layers.");
    expect(rename.textContent).toBe("RenamePart of the shared Header: rename it in Layers.");
    expect(describedText(remove)).toBe("Nothing selected: select an element first.");
    expect(remove.textContent).toContain("Nothing selected: select an element first.");
    // One that's on says nothing more.
    expect(describedText(menu().getByRole("menuitem", { name: /^Duplicate/ }))).toBe("");
  });

  it("is closed while it has no point", () => {
    const { commands } = registry({ save: false, detach: false });
    render(
      <CommandRegistryProvider registry={commands}>
        <ElementMenu at={null} onClose={vi.fn()} onRename={vi.fn()} />
      </CommandRegistryProvider>,
    );

    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("offers Cut, Copy, Paste and Paste as Linked Copy with their keys (F-ED-23, F-ED-27)", async () => {
    const { commands } = registry({ save: true, detach: false });
    const pasteLinked = vi.fn();
    commands.register({ id: COMMAND_IDS.cut, label: "Cut", run: vi.fn() });
    commands.register({ id: COMMAND_IDS.copy, label: "Copy", run: vi.fn() });
    commands.register({ id: COMMAND_IDS.paste, label: "Paste", run: vi.fn() });
    commands.register({
      id: COMMAND_IDS.pasteLinked,
      label: "Paste as Linked Copy",
      run: pasteLinked,
    });
    render(
      <CommandRegistryProvider registry={commands}>
        <ElementMenu at={{ x: 0, y: 0 }} onClose={vi.fn()} onRename={vi.fn()} />
      </CommandRegistryProvider>,
    );

    expect(items().slice(5, 9)).toEqual([
      ["CutCtrl+X", false],
      ["CopyCtrl+C", false],
      ["PasteCtrl+V", false],
      ["Paste as Linked CopyCtrl+Shift+V", false],
    ]);
    await userEvent.click(menu().getByRole("menuitem", { name: /Paste as Linked Copy/ }));
    expect(pasteLinked).toHaveBeenCalledOnce();
  });

  it("shows a reason shared by items in a row once, under the last, as Content mode's lock (UR-13, #2251)", () => {
    const { commands } = registry({ save: true, detach: false });
    const locked = reason("shell.disabled.layoutLocked");
    commands.register({ id: COMMAND_IDS.copy, label: "Copy", run: vi.fn() });
    for (const [id, label] of [
      [COMMAND_IDS.paste, "Paste"],
      [COMMAND_IDS.pasteLinked, "Paste as Linked Copy"],
    ] as const) {
      commands.register({ id, label, enabled: false, disabledReason: locked, run: vi.fn() });
    }
    render(
      <CommandRegistryProvider registry={commands}>
        <ElementMenu at={{ x: 0, y: 0 }} onClose={vi.fn()} onRename={vi.fn()} />
      </CommandRegistryProvider>,
    );

    const paste = menu().getByRole("menuitem", { name: /^Paste(?! as)/ });
    const linked = menu().getByRole("menuitem", { name: /^Paste as Linked Copy/ });
    // Both off, each described by the reason; it's on screen under Paste as Linked Copy only.
    expect([describedText(paste), describedText(linked)]).toEqual([locked, locked]);
    expect(paste.textContent).not.toContain(locked);
    expect(linked.textContent).toContain(locked);
  });

  it("offers Copy Style and Paste Style once they are registered (1.37)", () => {
    const { commands } = registry({ save: true, detach: false });
    commands.register({ id: COMMAND_IDS.copyStyle, label: "Copy Style", run: vi.fn() });
    commands.register({
      id: COMMAND_IDS.pasteStyle,
      label: "Paste Style (onto Another Heading)",
      enabled: false,
      disabledReason: reason("shell.disabled.noSelection"),
      run: vi.fn(),
    });
    render(
      <CommandRegistryProvider registry={commands}>
        <ElementMenu at={{ x: 0, y: 0 }} onClose={vi.fn()} onRename={vi.fn()} />
      </CommandRegistryProvider>,
    );

    expect(items().slice(5, 7)).toEqual([
      ["Copy StyleCtrl+Alt+C", false],
      [
        "Paste Style (onto Another Heading)Nothing selected: select an element first.Ctrl+Alt+V",
        true,
      ],
    ]);
  });

  it("offers Help for This Element just before Delete, and runs it (5.4b, UX-24)", async () => {
    const { commands } = registry({ save: true, detach: false });
    const help = vi.fn();
    commands.register({
      id: COMMAND_IDS.helpForElement,
      label: "Help for This Element",
      run: help,
    });
    render(
      <CommandRegistryProvider registry={commands}>
        <ElementMenu at={{ x: 0, y: 0 }} onClose={vi.fn()} onRename={vi.fn()} />
      </CommandRegistryProvider>,
    );

    expect(
      items()
        .slice(-2)
        .map(([label]) => label),
    ).toEqual(["Help for This Element", expect.stringMatching(/^Delete/)]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Help for This Element" }));
    expect(help).toHaveBeenCalledOnce();
  });
  it("offers Style this ‹kind›… first among the style items, opened once it has closed (3.13a)", async () => {
    const { commands } = registry({ save: true, detach: false });
    const style = vi.fn();
    commands.register({
      id: COMMAND_IDS.styleThis,
      label: "Style This Button…",
      run: style,
    });
    commands.register({ id: COMMAND_IDS.copyStyle, label: "Copy Style", run: vi.fn() });
    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <ElementMenu
          at={open ? { x: 0, y: 0 } : null}
          onClose={() => setOpen(false)}
          onRename={vi.fn()}
        />
      );
    }
    render(
      <CommandRegistryProvider registry={commands}>
        <Host />
      </CommandRegistryProvider>,
    );

    expect(items().slice(5, 7)).toEqual([
      ["Style This Button…", false],
      ["Copy StyleCtrl+Alt+C", false],
    ]);
    await userEvent.click(menu().getByRole("menuitem", { name: "Style This Button…" }));
    await waitFor(() => expect(style).toHaveBeenCalledOnce());
  });

  it("offers Add Note… opened once it has closed, and Resolve Note only for a note (UX-17)", async () => {
    const { commands } = registry({ save: true, detach: false });
    const note = vi.fn();
    const resolve = vi.fn();
    commands.register({ id: COMMAND_IDS.note, label: "Edit Note…", run: note });
    commands.register({
      id: COMMAND_IDS.resolveNote,
      label: "Resolve Note",
      enabled: false,
      disabledReason: reason("shell.disabled.noSelection"),
      run: resolve,
    });
    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <ElementMenu
          at={open ? { x: 0, y: 0 } : null}
          onClose={() => setOpen(false)}
          onRename={vi.fn()}
        />
      );
    }
    render(
      <CommandRegistryProvider registry={commands}>
        <Host />
      </CommandRegistryProvider>,
    );

    expect(items().map(([label]) => label)).toContain("Edit Note…");
    expect(menu().queryByRole("menuitem", { name: "Resolve Note" })).toBeNull();
    act(() => commands.update(COMMAND_IDS.resolveNote, { enabled: true }));
    expect(menu().getByRole("menuitem", { name: "Resolve Note" })).toBeTruthy();
    await userEvent.click(menu().getByRole("menuitem", { name: "Edit Note…" }));
    await waitFor(() => expect(note).toHaveBeenCalledOnce());
    expect(resolve).not.toHaveBeenCalled();
  });

  it("offers Apply Look to Every… after them, on this page and on the site (2.27)", async () => {
    const { commands } = registry({ save: true, detach: false });
    const onSite = vi.fn();
    commands.register({ id: COMMAND_IDS.copyStyle, label: "Copy Style", run: vi.fn() });
    commands.register({
      id: COMMAND_IDS.applyLookOnPage,
      label: "Apply Look to Every Button on This Page",
      run: vi.fn(),
    });
    commands.register({
      id: COMMAND_IDS.applyLookOnSite,
      label: "Apply Look to Every Button on the Site",
      run: onSite,
    });
    render(
      <CommandRegistryProvider registry={commands}>
        <ElementMenu at={{ x: 0, y: 0 }} onClose={vi.fn()} onRename={vi.fn()} />
      </CommandRegistryProvider>,
    );

    expect(items().slice(5, 8)).toEqual([
      ["Copy StyleCtrl+Alt+C", false],
      ["Apply Look to Every Button on This Page", false],
      ["Apply Look to Every Button on the Site", false],
    ]);
    await userEvent.click(menu().getByRole("menuitem", { name: /on the Site/ }));
    expect(onSite).toHaveBeenCalledOnce();
  });
});

/** The menu with its rename dialog's state, as the editor keeps it. */
function RenamingMenu(props: Omit<CanvasElementMenuProps, "renaming" | "onRenamingChange">) {
  const [renaming, setRenaming] = useState<Layer | null>(null);
  return <CanvasElementMenu {...props} renaming={renaming} onRenamingChange={setRenaming} />;
}

describe("ElementMenu while it fades out after closing (#2397, #689)", () => {
  const { fadeIn } = menusFadeOut("dropdown-menu-content");

  it("opens Rename at once when it opens again at a new point during the fade", async () => {
    const { commands, run } = registry({ save: true, detach: false });
    const rename = vi.fn();
    let rightClick: (at: MenuPoint) => void = () => undefined;
    function Host() {
      const [at, setAt] = useState<MenuPoint | null>({ x: 0, y: 0 });
      rightClick = setAt;
      return <ElementMenu at={at} onClose={() => setAt(null)} onRename={rename} />;
    }
    render(
      <CommandRegistryProvider registry={commands}>
        <Host />
      </CommandRegistryProvider>,
    );
    await fadeIn();
    await userEvent.click(menu().getByRole("menuitem", { name: "Rename" }));
    expect(rename).not.toHaveBeenCalled();

    // Each right-click is a new point.
    await act(async () => rightClick({ x: 40, y: 60 }));

    expect(rename).toHaveBeenCalledOnce();
    // The menu opened again still runs what is chosen in it.
    await fadeIn();
    await userEvent.click(menu().getByRole("menuitem", { name: /Duplicate/ }));
    expect(run).toHaveBeenCalledExactlyOnceWith("duplicate");
  });
});

describe("CanvasElementMenu (1.35)", () => {
  function setUp() {
    const session = sessionWith();
    const engine = createFakeEngine();
    const { commands } = registry({ save: true, detach: false });
    render(
      <CommandRegistryProvider registry={commands}>
        <RenamingMenu engine={engine} session={session} />
      </CommandRegistryProvider>,
    );
    return { session, engine };
  }

  it("selects a right-clicked element and opens the menu there; Rename names its layer", async () => {
    const { session, engine } = setUp();

    act(() => engine.rightClick({ nodeId: "heading-1", x: 40, y: 50 }));

    expect(session.ui.getState().nodeId).toBe("heading-1");
    await userEvent.click(menu().getByRole("menuitem", { name: "Rename" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Rename Heading" }));
    await userEvent.type(dialog.getByRole("textbox", { name: "Name for this Heading" }), "Intro");
    await userEvent.click(dialog.getByRole("button", { name: "Rename" }));

    const section = currentPage(session)?.doc.content[0];
    const content = section?.props.content as { props: { layerName?: string } }[] | undefined;
    const heading = content?.[0];
    expect(heading?.props.layerName).toBe("Intro");
    expect(session.history.entries().at(-1)?.label).toBe("Renamed Heading to “Intro”");
  });

  it("gives the focus back to the canvas when the menu closes (#223 review)", async () => {
    const { engine } = setUp();
    const canvas = document.createElement("button");
    document.body.append(canvas);
    canvas.focus();

    act(() => engine.rightClick({ nodeId: "heading-1", x: 0, y: 0 }));
    await userEvent.keyboard("{Escape}");

    await waitFor(() => expect(document.activeElement).toBe(canvas));
    canvas.remove();
  });

  it("has no Rename for an element of the shared Header, and says Layers renames it (#1677)", () => {
    const { engine } = setUp();

    act(() => engine.rightClick({ nodeId: "header", x: 0, y: 0 }));

    expect(items()[0]).toEqual(["RenamePart of the shared Header: rename it in Layers.", true]);
    expect(describedText(menu().getByRole("menuitem", { name: "Rename" }))).toBe(
      "Part of the shared Header: rename it in Layers.",
    );
  });
});
