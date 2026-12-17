import { vi } from "vitest";
import type { EditorContext } from "../editor/areas.js";
import { createPreviewStore } from "../editor/edit-previews.js";
import { createEditorOverlays } from "../editor/editor-overlays.js";
import { createEngineHost } from "../editor/engine-host.js";
import { createImagePickRequests } from "../editor/image-picks.js";
import { registriesForTest, sessionWith } from "./fixtures.js";
import { fakePreloadApi } from "./preload.js";
import { servicesForTest } from "./services.js";

/**
 * The editor's context for a test that registers one editor area alone (#2006): new registries,
 * the starter site, an engine host with no engine, CSS that never compiles, no services, and the
 * image picker a spy. `given` replaces any of them: the area's services (`servicesForTest`), the
 * registries the test reads, its session or engine.
 */
export function editorContextForTest(given: Partial<EditorContext> = {}): EditorContext {
  return {
    ...registriesForTest(),
    ...servicesForTest(),
    api: fakePreloadApi(),
    session: sessionWith(),
    engine: createEngineHost(),
    compileCss: async () => ({ status: "failed", retry: false }),
    editPreviews: createPreviewStore(),
    dialogs: { pickImage: vi.fn() },
    overlays: createEditorOverlays(),
    imagePicks: createImagePickRequests(),
    ...given,
  };
}
