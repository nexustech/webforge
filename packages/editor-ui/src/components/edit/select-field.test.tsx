import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui/tooltip.js";
import { SelectField } from "./select-field.js";

afterEach(cleanup);

function drawn(value: unknown, onChange = vi.fn(), onCommit = vi.fn()) {
  render(
    <TooltipProvider>
      <span id="colours-label">Colours</span>
      <SelectField
        id="colours"
        labelId="colours-label"
        errorId="colours-error"
        field={{
          kind: "select",
          label: "Colours",
          options: [
            { label: "Page colours", value: "page" },
            { label: "Reversed", value: "inverse" },
          ],
        }}
        value={value}
        onChange={onChange}
        onCommit={onCommit}
      />
    </TooltipProvider>,
  );
  const select = document.getElementById("colours");
  if (!(select instanceof HTMLSelectElement)) throw new Error("No select drawn");
  return select;
}

describe("SelectField (#2000)", () => {
  it("changes and ends the change at once when a choice is made", async () => {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    const select = drawn("page", onChange, onCommit);
    await userEvent.setup().selectOptions(select, "inverse");
    expect(onChange).toHaveBeenCalledWith("inverse");
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("shows the first choice for a value that isn't one, and is invalid with an error", () => {
    const select = drawn(3);
    expect(select.value).toBe("page");
    expect(select.getAttribute("aria-invalid")).toBe("true");
    expect(select.getAttribute("aria-describedby")).toBe("colours-error");
    expect(screen.getByRole("combobox")).toBe(select);
  });
});
