import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { fakeRuntime } from "./fake-runtime.test-helper.js";
import {
  NOTES_FILE,
  PLAN_FILE,
  planReader,
  writePlan,
} from "./fake-runtime-process.test-helper.js";

// The files the tests of Copilot's runtime share with the stand-in they start (#3189): each side
// can read one while the other writes it. Here nothing is started, and each is left part-written.

const tempDir = tempDirFactory("webforge-fake-runtime-");

describe("the files shared with the stand-in for Copilot's runtime", () => {
  it("has the notes written so far, and none that's still being written", () => {
    const dir = tempDir();
    const fake = fakeRuntime(dir);
    const file = join(dir, NOTES_FILE);
    const line = (params: string) => `${JSON.stringify({ method: "ping", params })}\n`;
    expect(fake.asked("ping")).toEqual([]);
    writeFileSync(file, "");
    expect(fake.asked("ping")).toEqual([]);
    const [first, second] = [line("one"), line("two")];
    appendFileSync(file, `${first}${second.slice(0, 9)}`);
    expect(fake.asked("ping")).toEqual(["one"]);
    appendFileSync(file, second.slice(9));
    expect(fake.asked("ping")).toEqual(["one", "two"]);
  });

  it.each([
    ["empty", ""],
    ["half-written", '{"dea'],
  ])("keeps the plan it had while the next is %s", (_how, text) => {
    const dir = tempDir();
    writePlan(dir, { session: "refused" });
    const plan = planReader(dir);
    expect(plan()).toEqual({ session: "refused" });
    writeFileSync(join(dir, PLAN_FILE), text);
    expect(plan()).toEqual({ session: "refused" });
    writePlan(dir, { deaf: true });
    expect(plan()).toEqual({ deaf: true });
  });
});
