import { EventEmitter } from "node:events";
import { expect, it, vi } from "vitest";
import type { AppElectron } from "./app-parts.js";
import { leavingParts } from "./leaving.js";

it("lets macOS shut down during a publish, asking nothing (#3178)", async () => {
  const powerMonitor = new EventEmitter();
  const ready = Promise.withResolvers<void>();
  const showMessageBox = vi.fn(async () => ({ response: 0, checkboxChecked: false }));
  const electron = {
    app: { whenReady: () => ready.promise },
    dialog: { showMessageBox },
    powerMonitor,
  } as unknown as Pick<AppElectron, "app" | "dialog" | "powerMonitor">;
  const lifecycle = { focusMainWindow: () => undefined } as Parameters<typeof leavingParts>[1];
  const { question, publishStage } = leavingParts(electron, lifecycle, () => "Rosa's Bakery");
  // It can't be used before the app is ready.
  expect(powerMonitor.listenerCount("shutdown")).toBe(0);
  ready.resolve();
  await vi.waitFor(() => expect(powerMonitor.listenerCount("shutdown")).toBe(1));

  publishStage.begin("netlify");
  expect(await question.ask({ unsaved: false, dialog: false })).toBe("stay");
  expect(showMessageBox).toHaveBeenCalledOnce();
  powerMonitor.emit("shutdown");
  expect(await question.ask({ unsaved: false, dialog: false })).toEqual(new Set());
  expect(showMessageBox).toHaveBeenCalledOnce();
});
