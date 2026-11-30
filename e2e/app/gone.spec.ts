import { expect, test } from "@playwright/test";
import { describeKept, type Kept } from "./gone.js";

// What a wait for a dialog to leave says when it's still there (#1671, #1463).

const kept = (extra: Partial<Kept>): Kept => ({
  state: "closed",
  animations: [],
  visibility: "visible",
  frameGapMs: 16,
  opacity: "1",
  pointerEvents: "auto",
  ...extra,
});

test("says a closed dialog's exit animation was still running", () => {
  expect(describeKept(kept({ animations: ["exit running at 120 ms"] }))).toBe(
    "closed, on its way out; animations: exit running at 120 ms; frames 16 ms apart; the window visible; opacity 1, pointer-events auto",
  );
});

test("says a dialog never closed", () => {
  expect(describeKept(kept({ state: "open" }))).toContain("not closed (data-state open)");
});

test("says the window had stopped drawing", () => {
  const words = describeKept(kept({ frameGapMs: -1, visibility: "hidden" }));
  expect(words).toContain("no frame drawn within a second: the window isn't drawing");
  expect(words).toContain("the window hidden");
});

test("says when it had gone by the time it was looked at", () => {
  expect(describeKept(undefined)).toBe(
    "it had gone by the time it was looked at, just after the wait",
  );
});
