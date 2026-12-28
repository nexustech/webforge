import { ReadOnlyProjectError } from "@webforge/storage";
import { afterEach, describe, expect, it, vi } from "vitest";
import { saveFailure, storeFailure } from "./site-store.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("storeFailure (A13)", () => {
  it("says a site from a newer Webforge is read-only, without logging it", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(storeFailure(new ReadOnlyProjectError(), "Webforge could not save the site")).toEqual({
      status: "failed",
      reason: "read-only",
    });
    expect(error).not.toHaveBeenCalled();
  });

  it("logs anything else by its code only", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const full = Object.assign(new Error("SQLITE_FULL: C:\\Sites\\Bakery.wforge"), {
      code: "SQLITE_FULL",
    });

    expect(storeFailure(full, "Webforge could not save the site")).toEqual({
      status: "failed",
      reason: "unknown",
    });
    expect(error).toHaveBeenCalledWith("Webforge could not save the site (code=Error SQLITE_FULL)");
  });
});

describe("saveFailure (#2468)", () => {
  const failing = (code: string) =>
    Object.assign(new Error(`${code}: C:\\Sites\\Bakery.wforge`), { code });

  it("says a write-protected file is read-only, logging its code only", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(saveFailure(failing("SQLITE_READONLY"), "Webforge could not save the site")).toEqual({
      status: "failed",
      reason: "read-only",
    });
    expect(error).toHaveBeenCalledWith(
      "Webforge could not save the site (code=Error SQLITE_READONLY)",
    );
  });

  it.each(["SQLITE_FULL", "SQLITE_CANTOPEN"])(
    "leaves %s unknown, as a later save can work",
    (code) => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      expect(saveFailure(failing(code), "Webforge could not save the site")).toEqual({
        status: "failed",
        reason: "unknown",
      });
    },
  );
});
