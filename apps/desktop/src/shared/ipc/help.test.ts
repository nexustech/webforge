import { describe, expect, it } from "vitest";
import { describeChannels } from "./contract-kit.test-helper.js";
import { helpChannels, helpWindowChannels } from "./help.js";

describeChannels("help", helpChannels);
// The Help window's one call, from the less trusted window: its arguments are checked as closely.
describeChannels("help window", helpWindowChannels);

describe("the Help window's link to the web (5.6)", () => {
  const request = helpWindowChannels.openExternal.request;
  /** An `https` address of exactly `length` characters. */
  const addressOf = (length: number) => {
    const start = "https://www.example.org/";
    return start + "a".repeat(length - start.length);
  };

  it("takes an https address up to 2,048 characters, and refuses a longer one", () => {
    expect(request.safeParse([addressOf(2048)]).success).toBe(true);
    // A real address, so only the length refuses it: the contract kit's long sample isn't one.
    expect(request.safeParse([addressOf(2049)]).success).toBe(false);
  });
});
