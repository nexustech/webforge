import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Checkbox } from "./checkbox.js";
import { Input } from "./input.js";
import { Textarea } from "./textarea.js";

afterEach(cleanup);

describe("Input and Textarea (#2000)", () => {
  it("draw the control's look, a caller's class last, and pass the rest through", () => {
    render(
      <>
        <Input aria-label="Width" aria-invalid className="w-24" defaultValue="12" />
        <Textarea aria-label="Address" aria-describedby="hint" defaultValue="1 High St" />
        <p id="hint">Where the shop is.</p>
      </>,
    );
    const input = screen.getByRole("textbox", { name: "Width" });
    expect(input.classList).toContain("w-24");
    expect(input.classList).not.toContain("w-full");
    expect(input.classList).toContain("aria-invalid:border-destructive");
    expect(input.getAttribute("aria-invalid")).toBe("true");

    const address = screen.getByRole("textbox", { name: "Address" });
    expect(address.tagName).toBe("TEXTAREA");
    expect(address.classList).toContain("resize-none");
    expect(address.getAttribute("aria-describedby")).toBe("hint");
  });
});

describe("Checkbox (#2000)", () => {
  it("is named by its label, which checks it too (LF-18)", async () => {
    const onChange = vi.fn();
    render(<Checkbox label="Include a sitemap" onChange={(e) => onChange(e.target.checked)} />);
    const box = screen.getByRole("checkbox", { name: "Include a sitemap" });

    await userEvent.setup().click(screen.getByText("Include a sitemap"));
    expect(onChange).toHaveBeenCalledWith(true);
    expect(box).toHaveProperty("checked", true);
  });

  it("points its label at an id it's given, and is disabled with its label muted", () => {
    render(<Checkbox id="sitemap" label="Include a sitemap" disabled />);
    const box = screen.getByRole("checkbox", { name: "Include a sitemap" });
    expect(box).toHaveProperty("disabled", true);
    const label = box.closest("label");
    expect(label?.htmlFor).toBe("sitemap");
    expect(label?.className).toContain("has-[:disabled]:text-disabled");
  });
});
