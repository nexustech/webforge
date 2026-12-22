import { ProjectFileError, type ProjectFileErrorCode } from "@webforge/storage";
import { describe, expect, it } from "vitest";
import { loggedLines, MARKER } from "./log-capture.test-helper.js";
import { failure } from "./project-results.js";

describe("failure", () => {
  it("gives each reason a site file can't be opened for as its own", () => {
    loggedLines();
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
    const lines = loggedLines();
    const path = `/Users/ann/Sites/${MARKER}.wforge`;

    expect(failure(new Error(`EISDIR: illegal operation on a directory, open '${path}'`))).toEqual({
      status: "failed",
      reason: "unknown",
    });
    expect(lines).not.toEqual([]);
    expect(lines.join("\n")).not.toContain(MARKER);
  });
});
