import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { fileLogSink } from "./log-file.js";

const tempDir = tempDirFactory("webforge-logs-");

describe("the log file (standards §4, #655)", () => {
  it("writes main.log in the folder it's given, each line with its time and level", () => {
    const dir = tempDir();

    fileLogSink(true, dir)("warn", "export.failed code=EACCES");

    expect(readFileSync(join(dir, "main.log"), "utf8")).toMatch(
      /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}\] \[warn\] +export\.failed code=EACCES\r?\n$/,
    );
  });
});
