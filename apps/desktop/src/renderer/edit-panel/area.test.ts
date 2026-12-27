import { t } from "@webforge/i18n";
import { describe, expect, it, vi } from "vitest";
import { createOwnDrawings } from "../editor/own-drawings.js";
import { OwnDrawings, OwnThemes, SiteWide } from "../editor/window-services.js";
import { editorContextForTest } from "../testing/editor-context.js";
import { registriesForTest, sessionWith } from "../testing/fixtures.js";
import { servicesForTest } from "../testing/services.js";
import { ownThemesForTest } from "../testing/theme-fixtures.js";
import { editPanelArea } from "./area.js";

describe("editPanelArea (#668)", () => {
  it("registers the Edit panel in the right column's top, and removes it", () => {
    const registries = registriesForTest();
    const ctx = editorContextForTest({
      ...registries,
      ...servicesForTest(
        [SiteWide, registries.siteWide],
        [OwnThemes, ownThemesForTest()],
        [
          OwnDrawings,
          createOwnDrawings({
            draw: vi.fn(),
            session: sessionWith(),
            sessionId: () => "",
            onTrusted: () => () => undefined,
            onSpoiled: () => () => undefined,
          }),
        ],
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
