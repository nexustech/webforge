import { createFakeEngine } from "@webforge/test-utils/renderer";
import { describe, expect, it, vi } from "vitest";
import type { EditorContext } from "../editor/areas.js";
import { createPreviewStore } from "../editor/edit-previews.js";
import { createEditorOverlays } from "../editor/editor-overlays.js";
import { createEngineHost } from "../editor/engine-host.js";
import { createImagePickRequests } from "../editor/image-picks.js";
import { COMMAND_IDS, type CommandId } from "../shell/command-ids.js";
import { registriesForTest, sessionWith } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { servicesForTest } from "../testing/services.js";
import { undoHistoryArea } from "./area.js";

function setUp() {
  const registries = registriesForTest();
  const engine = createEngineHost();
  const session = sessionWith();
  const flush = vi.fn();
  engine.attach({ engine: createFakeEngine(), connection: { flush, disconnect: vi.fn() } });
  const ctx: EditorContext = {
    ...registries,
    ...servicesForTest(),
    api: fakePreloadApi(),
    session,
    engine,
    compileCss: async () => ({ status: "failed" }),
    editPreviews: createPreviewStore(),
    dialogs: { pickImage: vi.fn() },
    overlays: createEditorOverlays(),
    imagePicks: createImagePickRequests(),
  };
  const enabled = (id: CommandId) => registries.commands.get(id)?.enabled !== false;
  const edit = () =>
    session.history.run("Removed a section", (draft) => {
      draft.pages[draft.homePageId]?.doc.content.pop();
    });
  return { ctx, registries, session, flush, enabled, edit };
}

describe("undoHistoryArea (#668)", () => {
  it("opens Undo History from View › Undo History and the command box (#1165)", () => {
    const { ctx, registries } = setUp();
    undoHistoryArea.register(ctx);
    const shown = vi.fn();
    registries.panels.onShow(shown);

    expect(registries.commands.get(COMMAND_IDS.undoHistory)).toMatchObject({
      label: "Undo History",
      menu: "view",
    });
    registries.commands.run(COMMAND_IDS.undoHistory);

    expect(shown).toHaveBeenCalledWith("undoHistory");
  });

  it("registers Undo and Redo on as the history allows, following it as steps are made and undone", () => {
    const { ctx, enabled, edit, session, registries } = setUp();
    undoHistoryArea.register(ctx);

    expect(enabled(COMMAND_IDS.undo)).toBe(false);
    expect(enabled(COMMAND_IDS.redo)).toBe(false);
    // Each says why it's off (#1010).
    const reason = (id: CommandId) => registries.commands.get(id)?.disabledReason;
    expect([reason(COMMAND_IDS.undo), reason(COMMAND_IDS.redo)]).toEqual([
      "Nothing to undo.",
      "Nothing to redo.",
    ]);

    edit();
    expect(enabled(COMMAND_IDS.undo)).toBe(true);
    expect(enabled(COMMAND_IDS.redo)).toBe(false);
    expect(reason(COMMAND_IDS.undo)).toBeUndefined();

    session.history.undo();
    expect(enabled(COMMAND_IDS.undo)).toBe(false);
    expect(enabled(COMMAND_IDS.redo)).toBe(true);
  });

  it("names the step Undo and Redo would take in their full labels, the button keeping its name (#1011, #1739)", () => {
    const { ctx, edit, session, registries } = setUp();
    undoHistoryArea.register(ctx);
    const command = (id: CommandId) => registries.commands.get(id);

    expect(command(COMMAND_IDS.undo)?.fullLabel).toBeUndefined();
    edit();
    expect(command(COMMAND_IDS.undo)?.fullLabel).toBe("Undo Removed a section");
    expect(command(COMMAND_IDS.undo)?.label).toBe("Undo");

    session.history.undo();
    expect(command(COMMAND_IDS.undo)?.fullLabel).toBeUndefined();
    expect(command(COMMAND_IDS.redo)?.fullLabel).toBe("Redo Removed a section");
  });

  it("registers them on when the history already has a step", () => {
    const { ctx, enabled, edit } = setUp();
    edit();

    undoHistoryArea.register(ctx);

    expect(enabled(COMMAND_IDS.undo)).toBe(true);
  });

  it("flushes the canvas's pending edit before it undoes or redoes", async () => {
    const { ctx, registries, session, flush, edit } = setUp();
    edit();
    undoHistoryArea.register(ctx);
    const undo = vi.spyOn(session.history, "undo");
    const redo = vi.spyOn(session.history, "redo");

    await registries.commands.run(COMMAND_IDS.undo);
    expect(flush).toHaveBeenCalledOnce();
    expect(flush.mock.invocationCallOrder[0]).toBeLessThan(
      undo.mock.invocationCallOrder[0] ?? Number.NaN,
    );

    await registries.commands.run(COMMAND_IDS.redo);
    expect(flush).toHaveBeenCalledTimes(2);
    expect(flush.mock.invocationCallOrder[1]).toBeLessThan(
      redo.mock.invocationCallOrder[0] ?? Number.NaN,
    );
  });

  it("registers the Undo History panel in the left column's bottom", () => {
    const { ctx, registries } = setUp();
    undoHistoryArea.register(ctx);

    expect(registries.panels.list()).toEqual([
      expect.objectContaining({ id: "undoHistory", slot: "left.bottom" }),
    ]);
  });

  it("removes its commands and panel, and stops following the history", () => {
    const { ctx, registries, edit } = setUp();
    const remove = undoHistoryArea.register(ctx);
    const update = vi.spyOn(registries.commands, "update");

    remove();
    edit();

    expect(registries.commands.get(COMMAND_IDS.undo)).toBeUndefined();
    expect(registries.commands.get(COMMAND_IDS.redo)).toBeUndefined();
    expect(registries.panels.list()).toEqual([]);
    expect(update).not.toHaveBeenCalled();
  });
});
