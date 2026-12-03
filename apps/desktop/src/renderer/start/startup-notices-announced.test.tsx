// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { Toaster, toast } from "@webforge/editor-ui";
import { afterEach, describe, expect, it } from "vitest";
import { startupNoticeText } from "./startup-notices.js";

// A screen reader reads each notice as it appears (#1740, UI rules §9.2): the notices are in the
// Toaster's live region, which says what's added to it, title and next step both.

afterEach(cleanup);

describe("the notices that say what to do next (#1740)", () => {
  it("are inside the polite live region, title and next step", async () => {
    render(<Toaster theme="dark" />);
    const { title, description } = startupNoticeText("siteCreated", {
      name: "Rosa's Bakery",
      fileName: "Rosa's Bakery.wforge",
      folder: "Documents",
    });

    act(() => {
      toast.success(title, { description });
    });

    const shown = await screen.findByText(title);
    const region = shown.closest("[aria-live]");
    expect(region?.getAttribute("aria-live")).toBe("polite");
    expect(region?.getAttribute("aria-relevant")).toContain("additions");
    expect(region?.textContent).toContain(description);
  });
});
