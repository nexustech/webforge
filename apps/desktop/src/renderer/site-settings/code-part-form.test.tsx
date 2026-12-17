// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FormDialog } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionWith } from "../testing/fixtures.js";
import { codeSpec, toCodeForm } from "./code-part.js";

afterEach(cleanup);

/** The text of what `element` is described by. */
const describedText = (element: HTMLElement) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");

describe("Custom Code's allowed addresses (#2612)", () => {
  it("marks an address that isn't one, after Save, and focuses it", async () => {
    const onSave = vi.fn();
    const initial = {
      ...toCodeForm(sessionWith().history.document.getState()),
      allowed: [{ id: "a", url: "not an address" }],
    };
    render(
      <FormDialog
        open
        title="Custom Code"
        confirm="Save"
        spec={codeSpec()}
        initial={initial}
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    );
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "Save" }));

    expect(onSave).not.toHaveBeenCalled();
    // The Save says to fix the ones marked, and the address is the one marked.
    expect(screen.getByText(t("ui.form.fixErrors"))).toBeTruthy();
    const address = screen.getByDisplayValue("not an address");
    expect(address.getAttribute("aria-invalid")).toBe("true");
    expect(describedText(address)).toContain(t("site.code.error.address"));
    expect(document.activeElement).toBe(address);
  });
});
