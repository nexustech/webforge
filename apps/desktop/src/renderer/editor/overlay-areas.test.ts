import { describe, expect, it } from "vitest";
import { EDITOR_AREAS } from "../areas.js";
import { editorContextForTest } from "../testing/editor-context.js";
import { registriesForTest, sessionWith } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { windowServicesForTest } from "../testing/window-services.js";
import type { Area, EditorContext } from "./areas.js";
import { createEditorOverlays } from "./editor-overlays.js";
import { LayerRenaming, SharedSectionNamingRequest } from "./window-services.js";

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
  const remove = registered.register(
    editorContextForTest({
      ...registries,
      api,
      session,
      overlays,
      use: services.forArea(registered),
    }),
  );
  const ids = () => overlays.list().map((overlay) => overlay.id);
  return { ids, remove, use: services.forArea(registered) };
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

  it("forgets the layer it was renaming as the element menu goes, so a new editor asks nothing", () => {
    const { remove, use } = overlaysOf(area("elementMenu"));
    const renaming = use(LayerRenaming);
    renaming.open({
      id: "heading-1",
      kind: "Heading",
      icon: "letter-h",
      name: undefined,
      hidden: false,
      children: [],
    });

    remove();

    expect(renaming.current()).toBeNull();
  });

  it("forgets the shared section it was naming as its commands go, so a new editor asks nothing", () => {
    const { remove, use } = overlaysOf(area("sharedSectionCommands"));
    const naming = use(SharedSectionNamingRequest);
    naming.open({ kind: "save", suggested: "Hero" });

    remove();

    expect(naming.current()).toBeNull();
  });
});
