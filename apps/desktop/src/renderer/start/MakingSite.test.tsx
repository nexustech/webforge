// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { t } from "@webforge/i18n";
import { describedText } from "@webforge/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MakingProps } from "./MakingSite.js";
import { NewSiteDialog } from "./NewSiteDialog.js";
import { QuickStartDialog } from "./QuickStartDialog.js";

afterEach(cleanup);

// Each guard by itself: the commands ask main once whatever a form sends, so
// register-site-commands.test.tsx can't tell one that's gone (#3162).
describe("a form held while main makes its site (#3162)", () => {
  const onCreate = vi.fn();
  const others = { open: true, templates: [], onCreate, onCancel: vi.fn() };
  const newSite = (making: MakingProps) => <NewSiteDialog {...others} {...making} />;
  const quickStart = (making: MakingProps) => (
    <QuickStartDialog
      {...others}
      initialStep="look"
      onTryExample={vi.fn()}
      onChooseTemplate={vi.fn()}
      {...making}
    />
  );
  const button = (name: string) => screen.getByRole("button", { name });

  it.each([
    ["New Site", newSite, [t("newSite.create")]],
    [
      "Start a Site",
      quickStart,
      [
        t("quickStart.create"),
        t("quickStart.next"),
        t("quickStart.back"),
        t("quickStart.chooseTemplate"),
      ],
    ],
  ])("%s: its fields and buttons are off, saying why, and Enter does nothing", (_, form, names) => {
    onCreate.mockClear();
    render(form({ making: "file" }));

    expect(screen.getAllByRole("radio", { hidden: true })[0]?.closest("[inert]")).not.toBeNull();
    for (const name of names) {
      expect(button(name).getAttribute("aria-disabled")).toBe("true");
      expect(describedText(button(name))).toContain(t("newSite.making.save"));
    }
    fireEvent.submit(document.querySelector("form") as HTMLFormElement);
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("Start a Site stays on its step", () => {
    render(quickStart({ making: "file" }));
    const themes = () => screen.queryByRole("group", { name: t("newSite.theme"), hidden: true });
    expect(themes()).not.toBeNull();
    fireEvent.submit(document.querySelector("form") as HTMLFormElement);
    expect(themes()).not.toBeNull();
  });

  it("New Site's Create takes the focus from the name, and has it back after", () => {
    const { rerender } = render(newSite({}));
    act(() => screen.getByRole("textbox", { name: t("newSite.name") }).focus());

    rerender(newSite({ making: "file" }));
    expect(document.activeElement).toBe(button(t("newSite.create")));

    act(() => button(t("newSite.create")).blur());
    rerender(newSite({}));
    expect(document.activeElement).toBe(button(t("newSite.create")));
  });
});
