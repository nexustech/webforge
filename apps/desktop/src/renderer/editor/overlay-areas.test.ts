import { describe, expect, it, vi } from "vitest";
import { EDITOR_AREAS } from "../areas.js";
import { registriesForTest, sessionWith } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { windowServicesForTest } from "../testing/window-services.js";
import type { Area, EditorContext } from "./areas.js";
import { createPreviewStore } from "./edit-previews.js";
import { createEditorOverlays } from "./editor-overlays.js";
import { createEngineHost } from "./engine-host.js";
import { createImagePickRequests } from "./image-picks.js";

/** The editor's area `id`, from the composition root's list. */
function area(id: string): Area<EditorContext> {
  const found = EDITOR_AREAS.find((each) => each.id === id);
  if (found === undefined) throw new Error(`No editor area "${id}"`);
  return found;
}

/** Registers `area` alone, as the editor would, with the window's real services; its overlays' ids. */
function overlaysOf(registered: Area<EditorContext>) {
  const registries = registriesForTest();
  const api = fakePreloadApi();
  const session = sessionWith();
  const services = windowServicesForTest({ api, session, ...registries });
  const overlays = createEditorOverlays();
  const remove = registered.register({
    ...registries,
    api,
    session,
    engine: createEngineHost(),
    compileCss: async () => ({ status: "failed" }),
    editPreviews: createPreviewStore(),
    dialogs: { pickImage: vi.fn() },
    overlays,
    imagePicks: createImagePickRequests(),
    use: services.forArea(registered),
  });
  const ids = () => overlays.list().map((overlay) => overlay.id);
  return { ids, remove };
}

describe("the areas that draw over the canvas (#2006)", () => {
  it.each([
    ["elementMenu", ["elementMenu"]],
    ["links", ["richTextLink"]],
    ["assistantOverlays", ["rewrite", "businessDraft"]],
    ["sharedSectionCommands", ["sharedSectionName"]],
  ] as const)("registers %s's overlays, and removes them", (id, expected) => {
    const { ids, remove } = overlaysOf(area(id));

    expect(ids()).toEqual(expected);
    remove();
    expect(ids()).toEqual([]);
  });
});
