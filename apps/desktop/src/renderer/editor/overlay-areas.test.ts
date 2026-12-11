import { describe, expect, it, vi } from "vitest";
import { assistantOverlaysArea } from "../assistant/area.js";
import { elementMenuArea } from "../element-menu/area.js";
import { linksArea } from "../links/area.js";
import { sharedSectionCommandsArea } from "../shared-sections/area.js";
import { registriesForTest, sessionWith } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { windowServicesForTest } from "../testing/window-services.js";
import type { Area, EditorContext } from "./areas.js";
import { createPreviewStore } from "./edit-previews.js";
import { createEditorOverlays } from "./editor-overlays.js";
import { createEngineHost } from "./engine-host.js";
import { createImagePickRequests } from "./image-picks.js";

/** Registers `area` alone, as the editor would, with the window's real services; its overlays' ids. */
function overlaysOf(area: Area<EditorContext>) {
  const registries = registriesForTest();
  const api = fakePreloadApi();
  const session = sessionWith();
  const services = windowServicesForTest({ api, session, ...registries });
  const overlays = createEditorOverlays();
  const remove = area.register({
    ...registries,
    api,
    session,
    engine: createEngineHost(),
    compileCss: async () => ({ status: "failed" }),
    editPreviews: createPreviewStore(),
    dialogs: { pickImage: vi.fn() },
    overlays,
    imagePicks: createImagePickRequests(),
    use: services.forArea(area),
  });
  const ids = () => overlays.list().map((overlay) => overlay.id);
  return { ids, remove };
}

describe("the areas that draw over the canvas (#2006)", () => {
  it.each([
    ["the element menu", elementMenuArea, ["elementMenu"]],
    ["links", linksArea, ["richTextLink"]],
    ["the assistant", assistantOverlaysArea, ["rewrite", "businessDraft"]],
    ["shared sections", sharedSectionCommandsArea, ["sharedSectionName"]],
  ] as const)("registers %s's overlays, and removes them", (_name, area, expected) => {
    const { ids, remove } = overlaysOf(area);

    expect(ids()).toEqual(expected);
    remove();
    expect(ids()).toEqual([]);
  });
});
