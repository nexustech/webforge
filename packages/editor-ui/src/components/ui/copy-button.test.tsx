// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CopyButton } from "./copy-button.js";

afterEach(cleanup);

/** The cell that keeps room for the other label. */
const roomOf = (button: HTMLElement) => button.querySelector("[data-room]");

describe("CopyButton (#2692)", () => {
  it("shows and is named by its label, keeping room for Copied", () => {
    render(<CopyButton copied={false} label="Copy the address" copiedLabel="Copied" />);
    const button = screen.getByRole("button", { name: "Copy the address" });
    expect(button.textContent).toBe("Copy the address");
    expect(roomOf(button)?.getAttribute("data-room")).toBe("Copied");
  });

  it("once copied, shows and is named Copied, keeping room for its label", () => {
    render(<CopyButton copied label="Copy the address" copiedLabel="Copied" />);
    const button = screen.getByRole("button", { name: "Copied" });
    expect(button.textContent).toBe("Copied");
    expect(roomOf(button)?.getAttribute("data-room")).toBe("Copy the address");
  });

  it("takes its name from aria-label where one is given", () => {
    render(
      <CopyButton
        aria-label="Copy this app's address: Cursor"
        copied={false}
        label="Copy this app's address"
        copiedLabel="Copied"
      />,
    );
    expect(screen.getByRole("button", { name: "Copy this app's address: Cursor" })).toBeTruthy();
  });

  it("once copied, is named Copied, its aria-label aside, as it shows (WCAG 2.5.3)", () => {
    render(
      <CopyButton
        aria-label="Copy this app's address: Cursor"
        copied
        label="Copy this app's address"
        copiedLabel="Copied"
      />,
    );
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("shows an icon only when asked, a tick once copied", () => {
    const { rerender } = render(<CopyButton copied={false} label="Copy" copiedLabel="Copied" />);
    expect(screen.getByRole("button").querySelector("svg")).toBeNull();
    rerender(<CopyButton icon copied={false} label="Copy" copiedLabel="Copied" />);
    expect(screen.getByRole("button").querySelector("svg.lucide-clipboard-copy")).not.toBeNull();
    rerender(<CopyButton icon copied label="Copy" copiedLabel="Copied" />);
    expect(screen.getByRole("button").querySelector("svg.lucide-check")).not.toBeNull();
  });
});
