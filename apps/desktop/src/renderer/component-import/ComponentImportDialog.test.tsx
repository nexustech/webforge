// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ComponentId, componentProblem } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { ComponentImportDialog } from "./ComponentImportDialog.js";
import type { ComponentImport, ImportState } from "./component-import.js";

afterEach(cleanup);

const card = testComponent("made000000000000", { label: "Price card", place: "section" });
const draft = { source: card.source, descriptor: card.descriptor, contract: card.contract };
const passed = { step: "passed", draft, name: "Price card", warnings: [], busy: false } as const;
const replaces = { id: card.id, name: "Price card", pages: 3, losing: [] };

function show(state: ImportState, untrusted = false) {
  const controller = {
    state: createStore<ImportState>(() => state),
    pick: vi.fn(async () => undefined),
    checkAgain: vi.fn(async () => undefined),
    keepAndAdd: vi.fn(async () => undefined),
    close: vi.fn(),
  } satisfies ComponentImport;
  const untrustedComponents = createStore<ReadonlySet<ComponentId>>(
    () => new Set(untrusted ? [card.id] : []),
  );
  const copyText = vi.fn(async (_text: string) => undefined);
  const copyFailed = vi.fn();
  const keepCode = vi.fn();
  render(
    <ComponentImportDialog
      controller={controller}
      untrustedComponents={untrustedComponents}
      keepCode={keepCode}
      copyText={copyText}
      copyFailed={copyFailed}
    />,
  );
  return { controller, copyText, copyFailed, keepCode };
}

const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

describe("ComponentImportDialog (C7, #2165)", () => {
  it("lists what's wrong, whose words each are, and copies the whole list", async () => {
    const { controller, copyText, copyFailed } = show({
      step: "refused",
      file: "card.tsx",
      problems: [
        componentProblem("import", { line: 2, name: "axios" }),
        componentProblem("threw", { details: "x is not defined" }),
      ],
    });
    const items = within(screen.getByRole("region")).getAllByRole("listitem");
    expect(items[0]?.textContent).toContain("Line 2");
    expect(items[0]?.textContent).toContain("axios");
    expect(items[1]?.textContent).toContain("The code says: x is not defined");
    copyText.mockRejectedValueOnce(new Error("no clipboard"));
    await press("Copy the List");
    expect(copyFailed).toHaveBeenCalledOnce();
    await press("Copy the List");
    const [first, second] = copyText.mock.lastCall?.[0].split("\n\n") ?? [];
    expect(first).toMatch(/^Line 2: .*axios/);
    expect(second).toContain("The code says: x is not defined");
    expect(screen.getByRole("button", { name: "Copied" })).toBeDefined();
    await press("Choose Another File…");
    expect(controller.pick).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Keep the Code and Add" })).toBeNull();
  });

  it("says what keeping the code means, with a form above the warnings that scroll", async () => {
    const { controller } = show({
      ...passed,
      warnings: [componentProblem("form", { line: 9 }), componentProblem("dead-button")],
    });
    expect(screen.getByText(/Keep the code only if you trust whoever made it/)).toBeDefined();
    // Outside the part that scrolls, so it's seen before the button is pressed.
    expect(within(screen.getByRole("region")).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("Line 9").closest("section")).toBeNull();
    // Enter as it opens adds nothing.
    expect(document.activeElement?.textContent).not.toBe("Keep the Code and Add");
    await press("Keep the Code and Add");
    expect(controller.keepAndAdd).toHaveBeenCalledOnce();
  });

  it("says which one it replaces, on how many pages, and whose contents go", async () => {
    const warnings = [componentProblem("form")];
    const losing = ["One", "Two", "Three", "Four", "Five", "Six", "Seven"];
    const { controller, copyText } = show({
      ...passed,
      warnings,
      replaces: { ...replaces, losing },
    });
    expect(screen.getByText("This replaces “Price card”, which is on 3 pages.")).toBeDefined();
    // In the part that scrolls: with the longest names it's as long as the rest of the dialog.
    const list = within(screen.getByRole("region"));
    expect(list.getByText(/some of what's in “One”, “Two”, “Three” and 4 more/)).toBeDefined();
    // Not for whoever made the file, whom the list is sent to.
    await press("Copy the List");
    expect(copyText.mock.lastCall?.[0]).toMatch(/^This has a form/);
    expect(screen.getByText("Check these before you replace it")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Keep the Code and Add" })).toBeNull();
    await press("Keep the Code and Replace");
    expect(controller.keepAndAdd).toHaveBeenCalledOnce();
    cleanup();
    // With nothing else to check, it's said by itself.
    show({ ...passed, replaces: { ...replaces, losing: ["One"] } });
    expect(screen.getByText(/has no place for some of what's in “One”/)).toBeDefined();
    expect(screen.queryByRole("region")).toBeNull();
    cleanup();
    show({ ...passed, replaces: { ...replaces, pages: 0 } });
    expect(screen.getByText("isn't on any page yet", { exact: false })).toBeDefined();
    expect(screen.queryByText(/has no place for/)).toBeNull();
  });

  it("shows the list from its top when it asks again with something else going", () => {
    const warnings = [componentProblem("dead-button")];
    const asked = (losing: string[]) => ({
      ...passed,
      warnings,
      replaces: { ...replaces, losing },
    });
    const { controller } = show(asked(["One"]));
    const region = () => screen.getByRole("region");
    region().scrollTop = 40;
    act(() => controller.state.setState({ ...asked(["One"]), busy: true }, true));
    expect(region().scrollTop).toBe(40);
    act(() => controller.state.setState(asked(["Two"]), true));
    expect(region().scrollTop).toBe(0);
    expect(within(region()).getByText(/what's in “Two”/)).toBeDefined();
  });

  it("closes from Cancel, Escape and its X alike", async () => {
    const { controller } = show(passed);
    await press("Cancel");
    await userEvent.keyboard("{Escape}");
    await press("Close");
    expect(controller.close).toHaveBeenCalledTimes(3);
    expect(controller.keepAndAdd).not.toHaveBeenCalled();
  });

  it("says it's being added once that takes a while, with Cancel still there", async () => {
    const { controller } = show({ ...passed, busy: true });
    expect(screen.queryByText("Adding “Price card”…")).toBeNull();
    expect(await screen.findByText("Adding “Price card”…")).toBeDefined();
    await press("Cancel");
    expect(controller.close).toHaveBeenCalledOnce();
  });

  it.each([
    [{}, "Keep the Code and Add", "Adding it: wait for it to finish."],
    [{ replaces }, "Keep the Code and Replace", "Replacing it: wait for it to finish."],
  ])(
    "has its button off meanwhile, saying why, with the focus on it still: %j",
    async (more, name, why) => {
      const { controller } = show({ ...passed, ...more });
      const button = screen.getByRole("button", { name });
      expect(button.getAttribute("aria-disabled")).toBe("false");
      await press(name);
      act(() => controller.state.setState({ ...passed, ...more, busy: true }, true));
      expect(document.activeElement).toBe(button);
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect((await screen.findAllByText(why)).length).toBeGreaterThan(0);
      await press(name);
      expect(controller.keepAndAdd).toHaveBeenCalledOnce();
    },
  );

  it("tries again, and offers to keep the code of one that's there already", async () => {
    const first = show({ step: "unchecked", picked: { name: "card.tsx", source: "x" } });
    await press("Try Again");
    expect(first.controller.checkAgain).toHaveBeenCalledOnce();
    cleanup();
    const already = { step: "already", id: card.id, name: "Price card", place: "section" } as const;
    show(already);
    expect(screen.getByRole("alert").textContent).toContain("already in this site");
    expect(screen.getByRole("button", { name: "Choose Another File…" })).toBeDefined();
    cleanup();
    const { keepCode, controller } = show(already, true);
    await press("Keep the Code…");
    expect(controller.close).toHaveBeenCalledOnce();
    expect(keepCode).toHaveBeenCalledExactlyOnceWith(card.id);
  });

  it.each([
    [{ step: "notPicked" }, "couldn't open a file"],
    [{ step: "unread", file: "a.png", reason: "kind" }, "“a.png” can't be added. Choose a .tsx"],
    [
      { step: "severalNamed", name: "Price card", place: "section" },
      "more than one section called “Price card”",
    ],
    [{ ...passed, failed: "trust" }, "nothing was added"],
    [{ ...passed, failed: "add" }, "couldn't add this, and your site hasn't changed"],
    [{ ...passed, replaces, failed: "trust" }, "nothing was replaced"],
    [{ ...passed, replaces, failed: "add" }, "couldn't replace this, and your site hasn't changed"],
  ] as const)("says what went wrong: %o", (state, words) => {
    show(state);
    expect(screen.getByRole("alert").textContent).toContain(words);
  });
});
