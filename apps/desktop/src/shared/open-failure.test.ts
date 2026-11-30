import { describe, expect, it } from "vitest";
import type { ProjectFailureReason } from "./ipc-contract.js";
import { openFailureMessage } from "./open-failure.js";

describe("openFailureMessage", () => {
  it.each<[ProjectFailureReason, string]>([
    ["not-a-project", "This file isn't a Webforge site. Choose a file ending in .wforge."],
    [
      "corrupt",
      "This site file is damaged and can't be opened. Choose another file, or a copy of the site you saved.",
    ],
    [
      "unexpected-schema",
      "This site file is damaged and can't be opened. Choose another file, or a copy of the site you saved.",
    ],
    [
      "newer-format",
      "This site was saved by a newer version of Webforge. Update Webforge to open it.",
    ],
    [
      "not-found",
      "The site file is no longer there. It may have been moved or deleted: find it, then open it with Open a Site….",
    ],
    ["unknown", "Webforge couldn't open the site. Try again, or restart Webforge first."],
  ])("explains %s", (reason, message) => {
    expect(openFailureMessage(reason)).toBe(message);
  });
});
