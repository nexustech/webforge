import { t } from "@webforge/i18n";
import { describe, expect, it, vi } from "vitest";
import { preferencesForTest } from "../testing/fixtures.js";
import { ASK_FIRST_OFF_DURATION_MS, askFirstFor } from "./ask-first.js";
import { UNASKED_TOAST_DURATION_MS } from "./undo-toasts.js";

describe("askFirstFor (#2543)", () => {
  it("turns asking off on Don't ask me again, saying where, for longer than the notice in front", () => {
    const preferences = preferencesForTest({ preferences: { askFirst: true } });
    const notify = vi.fn();
    const askFirst = askFirstFor(preferences, { announceNext: () => undefined }, notify);

    askFirst.dontAskAgain.onConfirmed();

    expect(askFirst.asks()).toBe(false);
    expect(notify).toHaveBeenCalledWith(t("confirm.askFirstOff"), ASK_FIRST_OFF_DURATION_MS);
    // Shown first, it stacks behind the change's notice: it's read once that one has gone.
    expect(ASK_FIRST_OFF_DURATION_MS).toBeGreaterThan(UNASKED_TOAST_DURATION_MS);
  });
});
