import { ProjectFileError, type ProjectFileErrorCode } from "@webforge/storage";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { failure } from "./project-results.js";

beforeEach(() => {
  // Failures are logged by design; keep test output clean.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("failure", () => {
  it("gives each reason a site file can't be opened for as its own", () => {
    const codes: readonly ProjectFileErrorCode[] = [
      "not-found",
      "not-a-project",
      "corrupt",
      "unexpected-schema",
      "newer-format",
      "older-format",
    ];

    for (const code of codes) {
      expect(failure(new ProjectFileError(code, "A site file"))).toEqual({
        status: "failed",
        reason: code,
      });
    }
  });

  it("gives any other error as unknown, logging neither its message nor the path in it", () => {
    const path = "/Users/ann/Sites/Bakery.wforge";

    expect(failure(new Error(`EISDIR: illegal operation on a directory, open '${path}'`))).toEqual({
      status: "failed",
      reason: "unknown",
    });
    expect(console.error).toHaveBeenCalled();
    for (const call of vi.mocked(console.error).mock.calls) {
      expect(call.map(String).join(" ")).not.toContain(path);
    }
  });
});
