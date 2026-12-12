import { describe, expect, it } from "vitest";
import { describeChannels } from "./contract-kit.test-helper.js";
import {
  COMMIT_FAILURES,
  projectChannels,
  projectInternalChannels,
  STALE_REASONS,
  siteFailure,
} from "./project.js";

describeChannels("project", projectChannels);
// The window's answers to `app`'s events: checked as closely as the API's own calls.
describeChannels("project internal", projectInternalChannels);

describe("a call's failure about the open site (#1988)", () => {
  const failure = siteFailure("read-only", "unknown");

  it("takes each stale reason, then the call's own, and no other", () => {
    for (const reason of [...STALE_REASONS, "read-only", "unknown"]) {
      expect(failure.parse({ status: "failed", reason })).toEqual({ status: "failed", reason });
    }
    expect(failure.safeParse({ status: "failed", reason: "no-copy" }).success).toBe(false);
    expect(failure.safeParse({ status: "failed", reason: "no-site", more: 1 }).success).toBe(false);
    expect(failure.safeParse({ status: "canceled", reason: "no-site" }).success).toBe(false);
  });

  it("lists the stale reasons first, in the order they're declared", () => {
    // The declared order, pinned on purpose: the contract kit samples a list's first reason.
    expect(STALE_REASONS).toEqual(["no-site", "stale-session"]);
    expect(failure.shape.reason.options).toEqual([
      "no-site",
      "stale-session",
      "read-only",
      "unknown",
    ]);
    expect(COMMIT_FAILURES.slice(0, STALE_REASONS.length)).toEqual([...STALE_REASONS]);
  });
});
