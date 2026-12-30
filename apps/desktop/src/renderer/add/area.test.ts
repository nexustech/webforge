import type { SiteDoc } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { EXTRA_LABEL, EXTRA_TYPE, extraLibrary } from "@webforge/site-components/testing";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../shared/starter-site.js";
import { createEditorSession } from "../editor/editor-session.js";
import { createEngineHost } from "../editor/engine-host.js";
import { NewAddItem, SectionPreviews, SiteWide, TrustedCode } from "../editor/window-services.js";
import { editorContextForTest } from "../testing/editor-context.js";
import { codeTrustForTest, registriesForTest } from "../testing/fixtures.js";
import { servicesForTest } from "../testing/services.js";
import { addPanelArea } from "./area.js";

function setUp(session = createEditorSession(() => siteLibrary, starterSite())) {
  const registries = registriesForTest();
  const newItem = createStore<{ type: string; place: "section" | "element" } | null>(() => null);
  const engine = createEngineHost();
  const ctx = editorContextForTest({
    ...registries,
    session,
    ...servicesForTest(
      [SiteWide, registries.siteWide],
      [SectionPreviews, () => null],
      [TrustedCode, codeTrustForTest(session)],
      [NewAddItem, newItem],
    ),
    engine,
  });
  const mount = () => {
    const canvas = createFakeEngine();
    const detach = engine.attach({
      engine: canvas,
      connection: { flush: vi.fn(), disconnect: vi.fn() },
    });
    return { canvas, detach };
  };
  const ids = () => registries.panels.list().map((panel) => panel.id);
  return { ctx, registries, mount, ids, newItem };
}

describe("addPanelArea (2.20, B1)", () => {
  it("adds the panel and its palette commands in Design mode only, following the mode", () => {
    const { ctx, registries, ids } = setUp();
    const remove = addPanelArea.register(ctx);
    const adds = () => registries.commands.list().filter((command) => command.palette === "add");

    expect(ids()).toEqual(["add"]);
    expect(adds().length).toBeGreaterThan(0);

    registries.preferences.changeMode("content");
    expect(ids()).toEqual([]);
    expect(adds()).toEqual([]);

    registries.preferences.changeMode("design");
    expect(ids()).toEqual(["add"]);

    remove();
    expect(ids()).toEqual([]);
    expect(adds()).toEqual([]);
  });

  it("is registered again with each canvas engine, and once only for one", () => {
    const { ctx, registries, mount } = setUp();
    const register = vi.spyOn(registries.panels, "register");
    addPanelArea.register(ctx);

    const { detach } = mount();
    expect(register).toHaveBeenCalledTimes(2);

    detach();
    mount();
    expect(register).toHaveBeenCalledTimes(3);
  });

  it("goes with its engine, and isn't registered again until the next one", () => {
    const { ctx, registries, mount, ids } = setUp();
    const { detach } = mount();
    addPanelArea.register(ctx);
    const adds = () => registries.commands.list().filter((command) => command.palette === "add");

    detach();
    expect(ids()).toEqual([]);
    expect(adds()).toEqual([]);

    mount();
    expect(ids()).toEqual(["add"]);
  });

  it("opens its Sections at the canvas's floating +", () => {
    const { ctx, registries, mount } = setUp();
    const { canvas } = mount();
    addPanelArea.register(ctx);
    const show = vi.spyOn(registries.panels, "show");

    canvas.requestAdd({ index: 0 });

    expect(show).toHaveBeenCalledWith("add");
  });

  it("shows what was just added from a file, until it's removed (#2165)", () => {
    const { ctx, registries, newItem } = setUp();
    const remove = addPanelArea.register(ctx);
    const show = vi.spyOn(registries.panels, "show");
    newItem.setState({ type: "custom:card", place: "element" });
    expect(show).toHaveBeenCalledExactlyOnceWith("add");
    remove();
    newItem.setState({ type: "custom:other", place: "element" });
    expect(show).toHaveBeenCalledOnce();
  });

  it("stops opening once the engine unmounts", () => {
    const { ctx, registries, mount } = setUp();
    const { canvas, detach } = mount();
    addPanelArea.register(ctx);
    detach();
    const show = vi.spyOn(registries.panels, "show");

    canvas.requestAdd({ index: 0 });

    expect(show).not.toHaveBeenCalled();
  });
});

describe("the site's own components (#2158)", () => {
  /** The site's list: one more component while the site is called "Own". */
  const listFor = (site: SiteDoc) =>
    site.settings.general.name === "Own" ? extraLibrary : siteLibrary;

  it("lists the site's components again when its list is another", () => {
    const session = createEditorSession(listFor, starterSite());
    const { ctx, registries } = setUp(session);
    addPanelArea.register(ctx);
    const command = () => registries.commands.get(`add.item.${EXTRA_TYPE}`);
    expect(command()).toBeUndefined();

    session.edit("props", "Renamed", (draft) => {
      draft.settings.general.name = "Own";
    });
    expect(command()?.label).toBe(`Add ${EXTRA_LABEL}`);

    session.history.undo();
    expect(command()).toBeUndefined();
  });
});
