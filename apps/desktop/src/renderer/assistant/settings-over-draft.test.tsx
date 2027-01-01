// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it } from "vitest";
import { createEditorOverlays, type EditorOverlayProps } from "../editor/editor-overlays.js";
import { createSettingsRegistry } from "../editor/settings-registry.js";
import { createWindowDialogs, WindowDialogs } from "../shell/window-dialogs.js";
import { editorContextForTest } from "../testing/editor-context.js";
import { createFakeAssistant, FAKE_STATUS } from "../testing/fake-assistant.js";
import { registriesForTest, sessionWith } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { windowServicesForTest } from "../testing/window-services.js";
import { assistantOverlaysArea, assistantPanelArea } from "./area.js";

afterEach(cleanup);

/** Both of the assistant's areas, as the window and the editor register them, on one assistant. */
function bothAreas(assistant: ReturnType<typeof createFakeAssistant>) {
  const registries = registriesForTest();
  const api = fakePreloadApi({
    assistant,
    project: { takeBusinessAbout: async () => "Sourdough, baked in Leeds." },
  });
  const session = sessionWith();
  const services = windowServicesForTest({ api, session, ...registries });
  const context = editorContextForTest({ ...registries, api, session });
  const windowDialogs = createWindowDialogs();
  const overlays = createEditorOverlays();
  assistantPanelArea.register({
    ...context,
    settings: createSettingsRegistry(),
    windowDialogs,
    use: services.forArea(assistantPanelArea),
  } as unknown as Parameters<typeof assistantPanelArea.register>[0]);
  assistantOverlaysArea.register({
    ...context,
    overlays,
    use: services.forArea(assistantOverlaysArea),
  });
  const Draft = overlays.list().find(({ id }) => id === "businessDraft")?.component;
  if (Draft === undefined) throw new Error("No draft overlay");
  render(
    <>
      <Draft {...({ session } as unknown as EditorOverlayProps)} />
      <WindowDialogs registry={windowDialogs} />
    </>,
  );
}

describe("the assistant's settings, opened over Words for Your Pages (#3181)", () => {
  it("raises the limit there, and goes back to the draft, which then writes", async () => {
    let reached = true;
    const assistant = createFakeAssistant({
      delayMs: 0,
      status: { month: { ...FAKE_STATUS.month, spentUsd: 5, reached: true } },
      draft: (request) =>
        reached
          ? { status: "limit-reached" }
          : {
              status: "ok",
              texts: request.kind === "business" ? request.texts.map(() => "Fresh bread") : [],
              costUsd: 0,
            },
    });
    bothAreas(assistant);
    const user = userEvent.setup({ delay: null });
    const draft = await screen.findByRole("dialog", { name: t("assistant.business.title") });
    await user.click(await within(draft).findByRole("button", { name: "Assistant Settings…" }));

    const settings = await screen.findByRole("dialog", { name: "Assistant" });
    await user.type(await within(settings).findByRole("spinbutton"), "10{Enter}");
    reached = false;
    // The footer's Close, or the X of the same name: both do.
    await user.click(within(settings).getAllByRole("button", { name: "Close" })[0] as Element);

    const again = await screen.findByRole("dialog", { name: t("assistant.business.title") });
    expect(await within(again).findByText(t("assistant.business.settingsChanged"))).toBeDefined();
    await user.click(within(again).getByRole("button", { name: "Try Again" }));
    expect((await within(again).findAllByDisplayValue("Fresh bread")).length).toBeGreaterThan(0);
  });
});
