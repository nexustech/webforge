import type { PublishDestination } from "@webforge/model";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SettledPublish } from "../../shared/ipc/publish.js";
import { closeMayHaveChanged, saySettled } from "./publish-notices.js";

const notices = vi.hoisted(() => ({ count: 0 }));
const toast = vi.hoisted(() => ({
  success: vi.fn((..._args: unknown[]) => `good-${++notices.count}`),
  error: vi.fn((..._args: unknown[]) => `bad-${++notices.count}`),
  dismiss: vi.fn(),
}));
vi.mock("@webforge/editor-ui", () => ({
  toast,
  UNTIL_CLOSED: { duration: Number.POSITIVE_INFINITY, closeButton: true },
}));

const destination: PublishDestination = {
  id: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
  name: "Live",
  kind: "netlify",
  siteId: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
};
const settled = (of: Partial<SettledPublish>): SettledPublish => ({
  outcome: "live",
  destination,
  sentAt: "2027-01-02T10:04:00.000Z",
  ...of,
});

beforeEach(() => {
  closeMayHaveChanged(destination);
  vi.clearAllMocks();
});

describe("what became of a publish nobody heard the end of (#3178, #3233)", () => {
  it.each([
    [{ outcome: "live" }, "“Live” went live with what you sent on DATE."],
    [
      { outcome: "live", republished: true },
      "“Live” went live with the version you republished on DATE.",
    ],
    [
      { outcome: "replaced" },
      "What you sent to “Live” on DATE went live, but that website has been published again since.",
    ],
    [
      { outcome: "not-live" },
      "What you sent to “Live” on DATE didn't go live. Publish again to send it.",
    ],
    [
      { outcome: "cut-off", earlier: true },
      "Publishing to “Live” on DATE was cut off, so that website may be a mix of old and new. Publish again to finish.",
    ],
    [
      { outcome: "cut-off" },
      "Publishing to “Live” on DATE was cut off, so that website may be unfinished. Publish again to finish.",
    ],
    [
      { outcome: "cut-off", republished: true, earlier: true },
      "Republishing to “Live” on DATE was cut off, so that website may be a mix of two versions. Open Version History and republish the version you want.",
    ],
  ] as const)("is said, with when it was sent, until closed: %o", (of, said) => {
    saySettled(settled(of), "en-GB");
    const [shown, other] =
      of.outcome === "live" ? [toast.success, toast.error] : [toast.error, toast.success];
    expect(other).not.toHaveBeenCalled();
    const [message, options] = shown.mock.lastCall ?? [];
    // The time is this computer's.
    expect(String(message).replace(/2 Jan 2027, \d\d:\d\d/, "DATE")).toBe(said);
    expect(options).toMatchObject({ duration: Number.POSITIVE_INFINITY, closeButton: true });
  });

  it("is one notice for each website: the next takes its place", () => {
    saySettled(settled({ outcome: "not-live" }));
    const first = toast.error.mock.results[0]?.value;
    saySettled(settled({ destination: { ...destination, id: "another" } }));
    expect(toast.dismiss).not.toHaveBeenCalled();
    saySettled(settled({}));
    expect(toast.dismiss).toHaveBeenCalledExactlyOnceWith(first);
  });
});
