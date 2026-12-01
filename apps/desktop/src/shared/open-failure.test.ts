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
      "The site file is no longer there, perhaps moved or deleted. Find it, then choose Open a Site… to open it.",
    ],
    [
      "too-large",
      "This ZIP file is too large for Webforge to open. Open the site's own .wforge file instead, or ask whoever sent the ZIP for it.",
    ],
    ["unknown", "Webforge couldn't open the site. Try again, or restart Webforge first."],
  ])("explains %s", (reason, message) => {
    expect(openFailureMessage(reason)).toBe(message);
  });
});
