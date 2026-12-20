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
    expect(address.classList).toContain("h-16");
    expect(address.classList).not.toContain("field-sizing-content");
  });

  it("grows with its text from its rows, where the caller says it stops (#2648)", () => {
    render(
      <>
        <Textarea aria-label="Message" grow className="max-h-40" />
        <Textarea aria-label="Note" grow rows={5} />
      </>,
    );
    const box = screen.getByRole("textbox", { name: "Message" });
    expect(box.classList).toContain("field-sizing-content");
    expect(box.classList).toContain("overflow-y-auto");
    // Its height comes from its text: no fixed height left from the control's look.
    expect(box.classList).toContain("h-auto");
    expect(box.classList).not.toContain("h-7");
    expect(box.classList).not.toContain("h-16");
    expect(box.classList).toContain("max-h-40");
    // At least its rows, three when left out, with its padding and border.
    expect(box.style.minHeight).toBe("calc(3lh + var(--spacing) * 2 + 2px)");
    expect(screen.getByRole("textbox", { name: "Note" }).style.minHeight).toBe(
      "calc(5lh + var(--spacing) * 2 + 2px)",
    );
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

  it("is disabled with its label muted", () => {
    render(<Checkbox id="sitemap" label="Include a sitemap" disabled />);
    const box = screen.getByRole("checkbox", { name: "Include a sitemap" });
    expect(box).toHaveProperty("disabled", true);
    expect(box.closest("label")?.className).toContain("has-[:disabled]:text-disabled");
  });
});
