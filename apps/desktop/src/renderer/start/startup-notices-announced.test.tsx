// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Toaster, toast } from "@webforge/editor-ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { showCrashNotice, startupNoticeText } from "./startup-notices.js";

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

describe("the notice after a crash (#1733)", () => {
  it("is read as it appears, with the folder's button and a Close button", async () => {
    render(<Toaster theme="dark" />);
    const app = {
      openCrashReports: vi.fn(async () => true),
      markCrashNoticeSeen: vi.fn(async () => null),
    };

    act(() => showCrashNotice(app));

    const shown = await screen.findByText(
      "Webforge closed unexpectedly. Check that your latest changes are in your site.",
    );
    expect(shown.closest("[aria-live]")?.getAttribute("aria-live")).toBe("polite");
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open Crash Reports Folder" }));
    expect(app.openCrashReports).toHaveBeenCalledOnce();
  });
});
