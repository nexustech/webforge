// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster, toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it } from "vitest";
import type { McpStatus } from "../../shared/ipc/mcp.js";
import { WINDOW_AREAS } from "../areas.js";
import { drawArea } from "../testing/calls/area.test-helper.js";
import { sessionWith } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { aiAppsArea } from "./area.js";
import { fakeMcp } from "./fake-mcp.test-helper.js";

afterEach(() => {
  toast.dismiss();
  cleanup();
});

/** The window as it starts, with AI apps as `status` has them. */
function started(status: Partial<McpStatus>) {
  const { mcp } = fakeMcp(status);
  render(<Toaster theme="light" />);
  drawArea({ area: aiAppsArea, api: fakePreloadApi({ mcp }), session: sessionWith() });
  return mcp;
}

describe("the Ai apps area", () => {
  it("is listed in the composition root", () => {
    expect(WINDOW_AREAS).toContain(aiAppsArea);
  });

  it("says as the window starts that the list was lost, until AI Apps has been opened (#3165)", async () => {
    const mcp = started({ enabled: false, address: null, lost: true, apps: [] });
    expect(await screen.findByText(t("aiApps.lostToast"))).toBeTruthy();
    // Not yet seen: a notice can go unread.
    expect(mcp.seen).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: t("aiApps.command") }));

    expect((await screen.findByRole("alert")).textContent).toBe(t("aiApps.lost"));
    await waitFor(() => expect(mcp.seen).toHaveBeenCalledExactlyOnceWith("lost"));
  });

  it("says that the address moved in its own words, and nothing of neither", async () => {
    started({ moved: true });
    expect(await screen.findByText(t("aiApps.movedToast"))).toBeTruthy();
    expect(screen.queryByText(t("aiApps.lostToast"))).toBeNull();
    toast.dismiss();
    cleanup();

    const mcp = started({});
    await waitFor(() => expect(mcp.status).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve));
    expect(screen.queryByText(t("aiApps.movedToast"))).toBeNull();
    expect(screen.queryByText(t("aiApps.lostToast"))).toBeNull();
  });
});
