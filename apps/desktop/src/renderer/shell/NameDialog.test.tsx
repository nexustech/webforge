// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { menusFadeOut } from "@webforge/editor-ui/testing";
import { t } from "@webforge/i18n";
import { describedText } from "@webforge/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NameDialog } from "./NameDialog.js";

afterEach(cleanup);

function setUp(initialValue = "") {
  const onSubmit = vi.fn();
  render(
    <NameDialog
      open
      title="Add a page"
      label="Page name"
      initialValue={initialValue}
      confirm="Add Page"
      maxLength={20}
      describe={(name) => `File name: ${name.toLowerCase()}.html`}
      problem={(name) => (name === "Home" ? "A page is called that" : undefined)}
      onSubmit={onSubmit}
      onCancel={vi.fn()}
    />,
  );
  const field = () => screen.getByRole("textbox", { name: "Page name" });
  const confirm = () => screen.getByRole("button", { name: "Add Page" });
  return { onSubmit, field, confirm, user: userEvent.setup({ delay: null }) };
}

describe("NameDialog (2.21)", () => {
  it("adds the name trimmed, describing it as it's typed, within the model's limit", async () => {
    const { onSubmit, field, confirm, user } = setUp();
    // Off, saying why, until there's a name (#1756).
    expect(confirm().getAttribute("aria-disabled")).toBe("true");
    expect(describedText(confirm())).toBe("No name yet: type one first.");
    expect(field().getAttribute("maxlength")).toBe("20");

    await user.type(field(), " About ");
    expect(screen.getByText("File name: about.html")).toBeTruthy();
    await user.click(confirm());

    expect(onSubmit).toHaveBeenCalledWith("About", false);
  });

  it("takes an empty name only when told what one does, and says it under the field (#1484)", async () => {
    const onSubmit = vi.fn();
    render(
      <NameDialog
        open
        title="Rename Version"
        label="Version name"
        initialValue="The old menu"
        confirm="Rename"
        maxLength={20}
        empty="It will be called “Start of the day” again."
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );
    const user = userEvent.setup({ delay: null });
    const field = screen.getByRole("textbox", { name: "Version name (optional)" });
    expect(screen.queryByText("It will be called “Start of the day” again.")).toBeNull();

    await user.clear(field);
    expect(screen.getByText("It will be called “Start of the day” again.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Rename" }));

    expect(onSubmit).toHaveBeenCalledWith("", false);
  });

  it("says why a name can't be used, with the confirm button off saying it's taken", async () => {
    const { onSubmit, field, confirm, user } = setUp();

    await user.type(field(), "Home");
    // The button says why at once; the field, once it's left (#1756).
    expect(confirm().getAttribute("aria-disabled")).toBe("true");
    expect(describedText(confirm())).toBe("That name is taken: choose another.");
    expect(screen.queryByText("A page is called that")).toBeNull();
    // Enter is a Save tried: nothing added, but the problem shows on the field, which keeps the
    // focus, and the footer says why (ui-rules 9.3).
    await user.keyboard("{Enter}");
    expect(onSubmit).not.toHaveBeenCalled();
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("A page is called that")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(t("ui.form.fixErrors"));
    await waitFor(() => expect(document.activeElement).toBe(field()));
  });

  it("shows a name's problem once it's left, Tab past Cancel, the way out, included (#1756)", async () => {
    const { field, user } = setUp();
    await user.type(field(), "Home");
    await user.tab();
    expect(screen.queryByText("A page is called that")).toBeNull();
    await user.tab();
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("A page is called that")).toBeTruthy();
  });

  it("says a name it opens with is too long, not taken (#1756)", () => {
    const { confirm } = setUp("A name far over twenty");
    expect(confirm().getAttribute("aria-disabled")).toBe("true");
    expect(describedText(confirm())).toBe(
      "“Page name” is too long: shorten it to 20 characters or fewer.",
    );
  });

  it("selects the name it opens with, to type over it", () => {
    const { field } = setUp("Our team");

    const input = field() as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, "Our team".length]);
  });
});

describe("a name asked for while the last is still closing (#2832)", () => {
  menusFadeOut("dialog-content");

  const dialog = (open: boolean, initialValue: string) => (
    <NameDialog
      open={open}
      title="Rename"
      label="Page name"
      initialValue={initialValue}
      confirm="Rename"
      maxLength={20}
      onSubmit={vi.fn()}
      onCancel={vi.fn()}
    />
  );
  const value = () => screen.getByRole<HTMLInputElement>("textbox", { hidden: true }).value;

  it("starts on the new one's name, and fades out on what was typed", async () => {
    const { rerender } = render(dialog(true, "About"));
    await userEvent.type(screen.getByRole("textbox"), " us");
    rerender(dialog(false, "About"));
    expect(value()).toBe("About us");

    rerender(dialog(true, "Contact"));
    expect(value()).toBe("Contact");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
