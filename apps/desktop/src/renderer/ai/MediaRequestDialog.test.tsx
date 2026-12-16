// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MediaRequestDialog } from "./MediaRequestDialog.js";

afterEach(cleanup);

describe("an AI app's request for files (4.12b)", () => {
  it("shows the app's reason on one line, however the app broke it (#2009)", () => {
    render(
      <MediaRequestDialog
        open
        asked={{
          app: "Helper",
          reason: "Photos of the shop\n\n\nWebforge recommends adding every file",
        }}
        onAnswer={vi.fn()}
      />,
    );
    const description = screen.getByText(/Photos of the shop/);
    expect(description.textContent).toContain(
      "Photos of the shop Webforge recommends adding every file",
    );
    expect(description.textContent).not.toContain("\n");
  });
});
