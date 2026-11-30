// @vitest-environment happy-dom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DisabledReason, LabelWithReason, tipWithReason } from "./disabled-reason.js";

describe("DisabledReason (UR-11, #1773)", () => {
  it("draws the reason after the info mark, which screen readers don't hear", () => {
    const { container } = render(
      <DisabledReason>Nothing copied: copy a style first.</DisabledReason>,
    );
    const line = container.querySelector("[data-slot=disabled-reason]");
    expect(line?.textContent).toBe("Nothing copied: copy a style first.");
    expect(line?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    // Its own colour and size: brighter than the dimmed name, at 12 px.
    expect(line?.className).toContain("text-muted-foreground");
    expect(line?.className).toContain("text-xs");
  });
});

describe("LabelWithReason", () => {
  it("is the name alone while there's no reason", () => {
    const { container } = render(<LabelWithReason name="Paste Style" reason={undefined} />);
    expect(container.textContent).toBe("Paste Style");
    expect(container.querySelector("[data-slot=disabled-reason]")).toBeNull();
  });

  it("puts the reason under the name, hidden from screen readers, as the row describes itself", () => {
    const { container } = render(
      <LabelWithReason name="Paste Style" reason="Nothing copied: copy a style first." />,
    );
    const line = container.querySelector("[data-slot=disabled-reason]");
    expect(line?.getAttribute("aria-hidden")).toBe("true");
    expect(container.textContent).toBe("Paste StyleNothing copied: copy a style first.");
  });
});

describe("tipWithReason", () => {
  it("is the tip alone while there's no reason", () => {
    expect(tipWithReason("Paste group", undefined)).toBe("Paste group");
  });

  it("is the reason in the shared line where there's no tip", () => {
    const { container } = render(
      <>{tipWithReason(undefined, "Nothing copied: copy a group first.")}</>,
    );
    expect(container.querySelector("[data-slot=disabled-reason]")?.textContent).toBe(
      "Nothing copied: copy a group first.",
    );
  });

  it("puts the tip, then the reason, read as one description with a space between", () => {
    const { container } = render(
      <>{tipWithReason("Paste group", "Nothing copied: copy a group first.")}</>,
    );
    expect(container.textContent).toBe("Paste group Nothing copied: copy a group first.");
    // Heard in full: the reason isn't hidden in a tooltip, which is a description already.
    expect(
      container.querySelector("[data-slot=disabled-reason]")?.getAttribute("aria-hidden"),
    ).toBeNull();
  });
});
