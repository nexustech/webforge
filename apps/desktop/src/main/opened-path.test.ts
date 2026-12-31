import { expect, it, vi } from "vitest";
import { openedPath } from "./opened-path.js";

it("says whether a path opened, as Electron answers why it didn't (#3138)", async () => {
  const openPath = vi.fn(async (_path: string) => "");
  expect(await openedPath(openPath, "C:/Reports")).toBe(true);
  expect(openPath).toHaveBeenCalledWith("C:/Reports");
  openPath.mockResolvedValueOnce("Failed to open path");
  expect(await openedPath(openPath, "C:/Reports")).toBe(false);
  openPath.mockRejectedValueOnce(new Error("gone"));
  expect(await openedPath(openPath, "C:/Reports")).toBe(false);
});
