import { t } from "@webforge/i18n";
import { describe, expect, it } from "vitest";
import { createOwnThemes } from "../editor/own-themes.js";
import { OwnThemes, SiteWide } from "../editor/window-services.js";
import { createSiteWideConfirm } from "../shell/confirm-site-wide.js";
import { editorContextForTest } from "../testing/editor-context.js";
import { registriesForTest } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { servicesForTest } from "../testing/services.js";
import { editPanelArea } from "./area.js";

describe("editPanelArea (#668)", () => {
  it("registers the Edit panel in the right column's top, and removes it", () => {
    const registries = registriesForTest();
    const ctx = editorContextForTest({
      ...registries,
      ...servicesForTest(
        [SiteWide, createSiteWideConfirm()],
        [OwnThemes, createOwnThemes(() => fakePreloadApi().themes)],
      ),
    });

    const remove = editPanelArea.register(ctx);

    expect(registries.panels.list()).toEqual([
      expect.objectContaining({ id: "edit", slot: "right.top", title: t("editPanel.title") }),
    ]);

    remove();
    expect(registries.panels.list()).toEqual([]);
  });
});
